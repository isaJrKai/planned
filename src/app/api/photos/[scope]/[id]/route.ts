import { randomUUID } from "node:crypto";
import { del, get, put } from "@vercel/blob";
import { and, eq, isNull } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/db";
import { families, familyMembers, users } from "@/db/schema";
import { audit } from "@/lib/audit";
import { errors, handler } from "@/lib/api";
import { requireFamilyMember, requireParent, requireViewer } from "@/lib/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ scope: string; id: string }> };
type Scope = "family" | "member";

function scopeOf(value: string): Scope {
  if (value === "family" || value === "member") return value;
  throw errors.notFound("Photo");
}

function hasExpectedSignature(bytes: Uint8Array, mime: string) {
  if (mime === "image/jpeg") {
    return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  }
  if (mime === "image/png") {
    return bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 && bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a;
  }
  if (mime === "image/webp") {
    return bytes.length >= 12 &&
      String.fromCharCode(...bytes.slice(0, 4)) === "RIFF" &&
      String.fromCharCode(...bytes.slice(8, 12)) === "WEBP";
  }
  return false;
}

function safePath(path: string | null, familyId: string): path is string {
  return typeof path === "string" && path.startsWith(`families/${familyId}/`);
}

async function loadPhotoPath(scope: Scope, id: string, viewer: Awaited<ReturnType<typeof requireViewer>>) {
  if (scope === "family") {
    if (id !== viewer.family.id) throw errors.notFound("Photo");
    const [family] = await db.select({ photoPath: families.photoPath }).from(families)
      .where(and(eq(families.id, viewer.family.id), isNull(families.deletedAt))).limit(1);
    return family?.photoPath ?? null;
  }

  const member = await requireFamilyMember(viewer, id);
  if (viewer.member.role === "child" && member.id !== viewer.member.id) throw errors.forbidden();
  const [profile] = await db.select({ photoPath: users.photoPath }).from(users)
    .where(and(eq(users.id, member.userId), isNull(users.deletedAt))).limit(1);
  return profile?.photoPath ?? null;
}

async function updatePhotoPath(scope: Scope, id: string, familyId: string, photoPath: string | null) {
  if (scope === "family") {
    await db.update(families).set({ photoPath }).where(eq(families.id, familyId));
    return;
  }
  const [member] = await db.select({ userId: familyMembers.userId }).from(familyMembers)
    .where(and(eq(familyMembers.id, id), eq(familyMembers.familyId, familyId), isNull(familyMembers.deletedAt))).limit(1);
  if (!member) throw errors.notFound("Family member");
  await db.update(users).set({ photoPath }).where(eq(users.id, member.userId));
}

export const GET = handler<Context>(async (_request, { params }) => {
  const viewer = await requireViewer();
  const { scope: rawScope, id } = await params;
  const scope = scopeOf(rawScope);
  const path = await loadPhotoPath(scope, id, viewer);
  if (!safePath(path, viewer.family.id)) return new NextResponse("Not found", { status: 404 });

  const blob = await get(path, { access: "private" });
  if (!blob || blob.statusCode !== 200 || !blob.stream) return new NextResponse("Not found", { status: 404 });

  return new Response(blob.stream, {
    status: 200,
    headers: {
      "Content-Type": blob.blob.contentType,
      "Content-Length": String(blob.blob.size),
      "X-Content-Type-Options": "nosniff",
      "Cross-Origin-Resource-Policy": "same-origin",
      "Referrer-Policy": "no-referrer",
      "Cache-Control": "private, no-store",
      "Content-Disposition": "inline",
    },
  });
});

export const POST = handler<Context>(async (request, { params }) => {
  const viewer = await requireParent();
  const { scope: rawScope, id } = await params;
  const scope = scopeOf(rawScope);

  if (scope === "family") {
    if (id !== viewer.family.id) throw errors.notFound("Family");
  } else {
    await requireFamilyMember(viewer, id);
  }

  const form = await request.formData();
  const file = form.get("file");
  if (!file || typeof file === "string") throw errors.badRequest("Choose a photo to upload.");
  if (file.size < 1 || file.size > 4 * 1024 * 1024) throw errors.badRequest("The photo must be between 1 byte and 4 MB.");

  const extensions: Record<string, string> = {
    "image/jpeg": "jpg",
    "image/png": "png",
    "image/webp": "webp",
  };
  const extension = extensions[file.type];
  if (!extension) throw errors.badRequest("Only JPEG, PNG and WebP photos are supported.");

  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!hasExpectedSignature(bytes, file.type)) throw errors.badRequest("The image file does not match its declared type.");

  const oldPath = await loadPhotoPath(scope, id, viewer);
  const pathname = `families/${viewer.family.id}/${scope === "family" ? "family" : `members/${id}`}/${randomUUID()}.${extension}`;
  const uploaded = await put(pathname, file, {
    access: "private",
    contentType: file.type,
    addRandomSuffix: false,
  });

  try {
    await updatePhotoPath(scope, id, viewer.family.id, uploaded.pathname);
  } catch (error) {
    await del(uploaded.pathname).catch(() => undefined);
    throw error;
  }

  if (oldPath && safePath(oldPath, viewer.family.id)) await del(oldPath).catch(() => undefined);
  await audit({
    familyId: viewer.family.id,
    actorUserId: viewer.user.id,
    action: scope === "family" ? "family.photo_updated" : "member.photo_updated",
    targetType: scope,
    targetId: id,
  }, request);

  return NextResponse.json({ ok: true, data: { saved: true } });
});

export const DELETE = handler<Context>(async (request, { params }) => {
  const viewer = await requireParent();
  const { scope: rawScope, id } = await params;
  const scope = scopeOf(rawScope);

  if (scope === "family") {
    if (id !== viewer.family.id) throw errors.notFound("Family");
  } else {
    await requireFamilyMember(viewer, id);
  }

  const oldPath = await loadPhotoPath(scope, id, viewer);
  await updatePhotoPath(scope, id, viewer.family.id, null);
  if (oldPath && safePath(oldPath, viewer.family.id)) await del(oldPath).catch(() => undefined);

  await audit({
    familyId: viewer.family.id,
    actorUserId: viewer.user.id,
    action: scope === "family" ? "family.photo_removed" : "member.photo_removed",
    targetType: scope,
    targetId: id,
  }, request);

  return NextResponse.json({ ok: true, data: { removed: true } });
});
