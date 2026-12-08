import { z } from "zod";
import { and, eq, isNull, or } from "drizzle-orm";
import { db } from "@/db";
import { users, familyMembers } from "@/db/schema";
import { handler, ok, parseBody, errors, clientIp, rateLimit } from "@/lib/api";
import { verifyPassword } from "@/lib/crypto";
import { createSession } from "@/lib/auth";
import { audit } from "@/lib/audit";

const schema = z.object({ identifier: z.string().trim().min(1, "Enter your email or username."), password: z.string().min(1, "Enter your password.") });

export const POST = handler(async (req) => {
  const ip = clientIp(req);
  await rateLimit(`login:ip:${ip}`, 20, 15 * 60 * 1000);
  const { identifier, password } = await parseBody(req, schema);
  const ident = identifier.toLowerCase();
  await rateLimit(`login:identifier:${ident}`, 10, 15 * 60 * 1000);
  const [user] = await db.select().from(users).where(and(or(eq(users.email, ident), eq(users.username, ident)), isNull(users.deletedAt))).limit(1);
  if (!user) { await audit({ action: "auth.login_failed", details: { reason: "unmatched_identifier" } }, req); return failLogin(); }
  if (user.lockedUntil && user.lockedUntil > new Date()) {
    await audit({ actorUserId: user.id, action: "auth.login_locked" }, req);
    throw errors.tooMany();
  }
  if (!verifyPassword(password, user.passwordHash)) {
    const count = user.failedLoginCount + 1;
    await db.update(users).set({ failedLoginCount: count, lockedUntil: count >= 8 ? new Date(Date.now() + 15 * 60 * 1000) : null }).where(eq(users.id, user.id));
    await audit({ actorUserId: user.id, action: "auth.login_failed", details: { count } }, req);
    return failLogin();
  }
  const [member] = await db.select().from(familyMembers).where(and(eq(familyMembers.userId, user.id), isNull(familyMembers.deletedAt))).limit(1);
  if (!member) return failLogin();
  await db.update(users).set({ failedLoginCount: 0, lockedUntil: null, lastLoginAt: new Date() }).where(eq(users.id, user.id));
  await createSession(user.id, { ip, userAgent: req.headers.get("user-agent") });
  await audit({ familyId: member.familyId, actorUserId: user.id, action: "auth.login", targetType: "user", targetId: user.id }, req);
  return ok({ redirect: member.role === "parent" ? "/app" : "/me", name: user.displayName });
});

function failLogin(): never {
  const e = errors.unauthorized();
  e.message = "We couldn't sign you in with those details.";
  throw e;
}
