import { z } from "zod";
import { eq } from "drizzle-orm";
import { db, systemDb } from "@/db";
import { sql } from "drizzle-orm";
import { families, users, familyMembers } from "@/db/schema";
import { handler, ok, parseBody, errors } from "@/lib/api";
import { requireParent, destroySession, revokeAllSessions } from "@/lib/auth";
import { verifyPassword } from "@/lib/crypto";
import { audit } from "@/lib/audit";

/** Deletes the whole family: all members, accounts, ledger, goals, lessons. Audit rows are kept without personal data. */
export const POST = handler(async (req) => {
  const v = await requireParent();
  const { password, confirm } = await parseBody(req, z.object({ password: z.string().min(1), confirm: z.literal("DELETE") }));
  if (!verifyPassword(password, v.user.passwordHash)) throw errors.badRequest("That password isn't right.");
  const members = await db.select().from(familyMembers).where(eq(familyMembers.familyId, v.family.id));
  const orphanUserIds: string[] = [];
  for (const member of members) {
    // RLS intentionally hides other households. Use a boolean-only definer function
    // that verifies this parent can manage the current family and the member.
    const result = await db.execute(sql`SELECT public.app_user_has_other_active_family(${member.userId}, ${v.family.id}) AS has_other_family`);
    const hasOtherFamily = (result as any).rows?.[0]?.has_other_family === true;
    if (!hasOtherFamily) orphanUserIds.push(member.userId);
  }
  await audit({ familyId: v.family.id, actorUserId: v.user.id, action: "family.deleted", details: { members: members.length } }, req);
  for (const userId of orphanUserIds) await revokeAllSessions(userId);
  await db.transaction(async (tx) => {
    // Delete only user accounts that are not members of another active family.
    // Do this before deleting the family so RLS can still verify their membership.
    for (const userId of orphanUserIds) await tx.delete(users).where(eq(users.id, userId));
    await tx.delete(families).where(eq(families.id, v.family.id));
  });
  await destroySession();
  return ok({ redirect: "/" });
});
