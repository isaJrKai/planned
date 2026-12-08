import { z } from "zod";
import { and, asc, eq, isNull, sql } from "drizzle-orm";
import { db, updateDbClaims } from "@/db";
import { users, familyMembers } from "@/db/schema";
import { handler, ok, parseBody, errors, clientIp, rateLimit, fail } from "@/lib/api";
import { verifyPassword } from "@/lib/crypto";
import { createSession } from "@/lib/auth";
import { audit } from "@/lib/audit";

const schema = z.object({ identifier: z.string().trim().min(1, "Enter your email or username."), password: z.string().min(1, "Enter your password.") });

export const POST = handler(async (req) => {
  const ip = clientIp(req);
  await rateLimit(`login:ip:${ip}`, 20, 15 * 60 * 1000);
  const { identifier, password } = await parseBody(req, schema);
  const ident = identifier.toLowerCase();
  const loginResult = await db.execute(sql`SELECT * FROM public.resolve_planned_login_user(${ident})`);
  const loginRow = (loginResult as any).rows?.[0];
  if (!loginRow) { await audit({ action: "auth.login_failed", details: { reason: "unmatched_identifier" } }, req); return failLogin(); }
  const user = {
    id: loginRow.user_id as string,
    passwordHash: loginRow.password_hash as string,
    failedLoginCount: loginRow.failed_login_count as number,
    displayName: loginRow.display_name as string,
  };
  await updateDbClaims({ userId: user.id });
  if (!verifyPassword(password, user.passwordHash)) {
    const count = user.failedLoginCount + 1;
    // Record failures for security monitoring without locking the account itself.
    // Per-IP and global throttles prevent automated guessing without allowing
    // an attacker to lock a victim out by targeting their email address.
    await db.update(users).set({ failedLoginCount: count, lockedUntil: null }).where(eq(users.id, user.id));
    await audit({ actorUserId: user.id, action: "auth.login_failed", details: { count } }, req);
    return failLogin();
  }
  const [member] = await db.select().from(familyMembers).where(and(eq(familyMembers.userId, user.id), isNull(familyMembers.deletedAt))).orderBy(asc(familyMembers.createdAt)).limit(1);
  if (!member) return failLogin();
  await updateDbClaims({ familyId: member.familyId, memberId: member.id, memberRole: member.role });
  await db.update(users).set({ failedLoginCount: 0, lockedUntil: null, lastLoginAt: new Date() }).where(eq(users.id, user.id));
  await createSession(user.id, { ip, userAgent: req.headers.get("user-agent") });
  await audit({ familyId: member.familyId, actorUserId: user.id, action: "auth.login", targetType: "user", targetId: user.id }, req);
  return ok({ redirect: member.role === "parent" ? "/app" : "/me", name: user.displayName });
});

function failLogin(): Response {
  const e = errors.unauthorized();
  e.message = "We couldn't sign you in with those details.";
  return fail(e);
}
