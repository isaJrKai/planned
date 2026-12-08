import { cookies } from "next/headers";
import { cache } from "react";
import { and, eq, isNull, gt } from "drizzle-orm";
import { db, getDbClaims } from "@/db";
import { sessions, users, familyMembers, families, type User, type FamilyMember, type Family } from "@/db/schema";
import { randomToken, sha256 } from "./crypto";
import { errors } from "./api";

export const LEGACY_SESSION_COOKIE = "planned_session";
export const SESSION_COOKIE = process.env.NODE_ENV === "production" ? "__Host-planned_session" : LEGACY_SESSION_COOKIE;
const PARENT_SESSION_TTL_MS = 1000 * 60 * 60 * 8; // 8 hours
const CHILD_SESSION_TTL_MS = 1000 * 60 * 60 * 12; // 12 hours
const PARENT_IDLE_TTL_MS = 1000 * 60 * 60; // 1 hour
const CHILD_IDLE_TTL_MS = 1000 * 60 * 60 * 4; // 4 hours

export type Viewer = {
  user: User;
  member: FamilyMember;
  family: Family;
  sessionId: string;
};

export async function createSession(userId: string, meta: { ip?: string | null; userAgent?: string | null }) {
  const token = randomToken(32);
  const role = getDbClaims().memberRole;
  const ttl = role === "parent" ? PARENT_SESSION_TTL_MS : CHILD_SESSION_TTL_MS;
  const expiresAt = new Date(Date.now() + ttl);
  const [row] = await db
    .insert(sessions)
    .values({ userId, tokenHash: sha256(token), expiresAt, ip: meta.ip ?? null, userAgent: meta.userAgent?.slice(0, 300) ?? null })
    .returning({ id: sessions.id });
  const jar = await cookies();
  jar.set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "strict",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    expires: expiresAt,
  });
  if (SESSION_COOKIE !== LEGACY_SESSION_COOKIE) jar.delete(LEGACY_SESSION_COOKIE);
  return row.id;
}

export async function destroySession() {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value ?? jar.get(LEGACY_SESSION_COOKIE)?.value;
  if (token) {
    await db.update(sessions).set({ revokedAt: new Date() }).where(eq(sessions.tokenHash, sha256(token)));
  }
  jar.delete(SESSION_COOKIE);
  jar.delete(LEGACY_SESSION_COOKIE);
}

export async function revokeAllSessions(userId: string, exceptSessionId?: string) {
  const rows = await db.select({ id: sessions.id }).from(sessions).where(and(eq(sessions.userId, userId), isNull(sessions.revokedAt)));
  for (const r of rows) {
    if (r.id === exceptSessionId) continue;
    await db.update(sessions).set({ revokedAt: new Date() }).where(eq(sessions.id, r.id));
  }
}

/** Load only the verified identity already resolved into this request's transaction context. */
export const getViewer = cache(async (): Promise<Viewer | null> => {
  const claims = getDbClaims();
  if (!claims.userId || !claims.familyId || !claims.memberId || !claims.sessionId) return null;

  const now = new Date();
  const rows = await db
    .select({ session: sessions, user: users, member: familyMembers, family: families })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .innerJoin(familyMembers, and(eq(familyMembers.id, claims.memberId), eq(familyMembers.userId, users.id), eq(familyMembers.familyId, claims.familyId), isNull(familyMembers.deletedAt)))
    .innerJoin(families, and(eq(families.id, familyMembers.familyId), isNull(families.deletedAt)))
    .where(and(
      eq(sessions.id, claims.sessionId),
      eq(sessions.userId, claims.userId),
      isNull(sessions.revokedAt),
      gt(sessions.expiresAt, now),
      gt(sessions.lastSeenAt, new Date(now.getTime() - (claims.memberRole === "parent" ? PARENT_IDLE_TTL_MS : CHILD_IDLE_TTL_MS))),
      isNull(users.deletedAt),
    ))
    .limit(1);
  const row = rows[0];
  if (!row) return null;

  if (now.getTime() - row.session.lastSeenAt.getTime() > 5 * 60 * 1000) {
    await db.update(sessions).set({ lastSeenAt: now }).where(eq(sessions.id, row.session.id));
  }
  return { user: row.user, member: row.member, family: row.family, sessionId: row.session.id };
});

export async function requireViewer(): Promise<Viewer> {
  const v = await getViewer();
  if (!v) throw errors.unauthorized();
  return v;
}

export async function requireParent(): Promise<Viewer> {
  const v = await requireViewer();
  if (v.member.role !== "parent") throw errors.forbidden("Only parents can do that.");
  return v;
}

/** Load a member that must belong to the viewer's family. Never trust client-provided family ids. */
export async function requireFamilyMember(viewer: Viewer, memberId: string) {
  const [m] = await db
    .select()
    .from(familyMembers)
    .where(and(eq(familyMembers.id, memberId), eq(familyMembers.familyId, viewer.family.id), isNull(familyMembers.deletedAt)))
    .limit(1);
  if (!m) throw errors.notFound("That family member");
  return m;
}

/** Children can only act on themselves; parents can act on anyone in the family. */
export function assertCanActOn(viewer: Viewer, memberId: string) {
  if (viewer.member.role === "parent") return;
  if (viewer.member.id !== memberId) throw errors.forbidden();
}

export async function loadUserById(id: string) {
  const [u] = await db.select().from(users).where(eq(users.id, id)).limit(1);
  return u ?? null;
}
