import { z } from "zod";
import { eq, sql } from "drizzle-orm";
import { db, updateDbClaims } from "@/db";
import { users, passwordResetTokens } from "@/db/schema";
import { handler, ok, parseBody, rateLimit, clientIp, errors } from "@/lib/api";
import { hashPassword, sha256 } from "@/lib/crypto";
import { revokeAllSessions } from "@/lib/auth";
import { audit } from "@/lib/audit";

export const POST = handler(async (req) => {
  await rateLimit(`reset:ip:${clientIp(req)}`, 10, 15 * 60 * 1000);
  const { token, password } = await parseBody(req, z.object({ token: z.string().min(10), password: z.string().min(10, "Use at least 10 characters.").max(200) }));
  const resolved = await db.execute(sql`SELECT * FROM public.resolve_planned_reset_token(${sha256(token)})`);
  const rawRow = (resolved as any).rows?.[0];
  if (!rawRow) throw errors.badRequest("That reset link is invalid or has expired. Request a new one.");
  const row = { id: rawRow.token_id as string, userId: rawRow.user_id as string };
  await updateDbClaims({ userId: row.userId });
  await db.transaction(async (tx) => {
    await tx.update(users).set({ passwordHash: hashPassword(password), failedLoginCount: 0, lockedUntil: null }).where(eq(users.id, row.userId));
    await tx.update(passwordResetTokens).set({ usedAt: new Date() }).where(eq(passwordResetTokens.id, row.id));
  });
  await revokeAllSessions(row.userId);
  await audit({ actorUserId: row.userId, action: "auth.password_reset" }, req);
  return ok({ message: "Your password has been updated. Sign in with your new password." });
});
