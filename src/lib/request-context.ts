import { cookies } from "next/headers";
import { sql } from "drizzle-orm";
import { db, withDbClaims, type DbClaims } from "@/db";
import { sha256 } from "@/lib/crypto";

const AUTH_FLOWS: Record<string, string> = {
  "/api/auth/login": "login",
  "/api/auth/signup": "signup",
  "/api/auth/forgot": "forgot",
  "/api/auth/reset": "reset",
};

async function resolveSessionClaims(): Promise<DbClaims> {
  const jar = await cookies();
  const token = jar.get(process.env.NODE_ENV === "production" ? "__Host-planned_session" : "planned_session")?.value
    ?? jar.get("planned_session")?.value;
  if (!token) return {};

  const result = await db.execute(sql`
    SELECT * FROM public.resolve_planned_session(${sha256(token)})
  `);
  const row = (result as any).rows?.[0];
  if (!row) return {};

  return {
    userId: row.user_id,
    familyId: row.family_id,
    memberId: row.member_id,
    memberRole: row.member_role,
    sessionId: row.session_id,
  };
}

export async function withRequestDbContext<T>(
  pathname: string | undefined,
  work: () => Promise<T>,
): Promise<T> {
  const authFlow = pathname ? AUTH_FLOWS[pathname] : undefined;
  const claims = authFlow ? { authFlow } : await resolveSessionClaims();
  return withDbClaims(claims, work);
}

export function withPageDbContext<P>(
  page: (props: P) => Promise<React.ReactNode>,
): (props: P) => Promise<React.ReactNode> {
  return async (props: P) => withRequestDbContext(undefined, () => page(props));
}
