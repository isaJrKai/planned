import { z } from "zod";
import { sql } from "drizzle-orm";
import { db, updateDbClaims } from "@/db";
import { passwordResetTokens } from "@/db/schema";
import { handler, ok, parseBody, rateLimit, clientIp } from "@/lib/api";
import { randomToken, sha256 } from "@/lib/crypto";
import { audit } from "@/lib/audit";
import { sendEmail } from "@/lib/email";

export const POST = handler(async (req) => {
  await rateLimit(`forgot:ip:${clientIp(req)}`, 5, 15 * 60 * 1000);
  const { email } = await parseBody(req, z.object({ email: z.string().trim().email() }));
  const lookup = await db.execute(sql`SELECT * FROM public.resolve_planned_forgot_user(${email.toLowerCase()})`);
  const found = (lookup as any).rows?.[0];
  const user = found ? { id: found.user_id as string, email: found.email as string, displayName: found.display_name as string } : null;
  let devLink: string | undefined;
  if (user) {
    await updateDbClaims({ userId: user.id });
    const token = randomToken(32);
    await db.insert(passwordResetTokens).values({ userId: user.id, tokenHash: sha256(token), expiresAt: new Date(Date.now() + 30 * 60 * 1000) });
    await audit({ actorUserId: user.id, action: "auth.reset_requested" }, req);
    const link = `${new URL(req.url).origin}/reset-password?token=${token}`;

    // Send the reset email (falls back to console.log if no API key)
    try {
      await sendEmail(
        email,
        "Reset your Planned password",
        `<p>Hi ${user.displayName},</p><p>Someone requested a password reset for your Planned account.</p><p><a href="${link}">Click here to reset your password</a></p><p>This link expires in 30 minutes. If you didn't request this, you can safely ignore this email.</p><p>— The Planned team</p>`
      );
    } catch (e) {
      console.error("[email] Failed to send reset email:", e);
    }

    // In dev mode, surface the link directly
    if (process.env.NODE_ENV !== "production" || process.env.SHOW_RESET_LINKS === "1") devLink = link;
  }
  return ok({ message: "If an account exists for that email, we've sent a reset link. It expires in 30 minutes.", devLink });
});
