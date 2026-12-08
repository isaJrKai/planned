import { AsyncLocalStorage } from "node:async_hooks";
import { sql } from "drizzle-orm";
import { Pool, neonConfig } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-serverless";
import WebSocket from "ws";

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) throw new Error("DATABASE_URL is required");

neonConfig.webSocketConstructor = WebSocket as any;

export type DbClaims = {
  userId?: string | null;
  familyId?: string | null;
  memberId?: string | null;
  memberRole?: string | null;
  sessionId?: string | null;
  authFlow?: string | null;
  signupFamilyId?: string | null;
};

type DbContextStore = { tx: any; claims: DbClaims };
const context = new AsyncLocalStorage<DbContextStore>();

const globalForDb = globalThis as typeof globalThis & {
  __plannedNeonPool?: Pool;
  __plannedNeonDb?: ReturnType<typeof drizzle>;
};

const pool = globalForDb.__plannedNeonPool ?? new Pool({ connectionString: databaseUrl });
const baseDb = globalForDb.__plannedNeonDb ?? drizzle(pool);

if (process.env.NODE_ENV !== "production") {
  globalForDb.__plannedNeonPool = pool;
  globalForDb.__plannedNeonDb = baseDb;
}

async function setConfig(tx: any, claims: DbClaims) {
  await tx.execute(sql`
    SELECT
      set_config('app.user_id', ${claims.userId ?? ""}, true),
      set_config('app.family_id', ${claims.familyId ?? ""}, true),
      set_config('app.member_id', ${claims.memberId ?? ""}, true),
      set_config('app.member_role', ${claims.memberRole ?? ""}, true),
      set_config('app.session_id', ${claims.sessionId ?? ""}, true),
      set_config('app.auth_flow', ${claims.authFlow ?? ""}, true),
      set_config('app.signup_family_id', ${claims.signupFamilyId ?? ""}, true)
  `);
}

export function getDbClaims(): DbClaims {
  return context.getStore()?.claims ?? {};
}

/** Update only verified transaction-local claims; never pass raw request-body identity here. */
export async function updateDbClaims(patch: DbClaims, executor?: { execute: (query: any) => Promise<unknown> }) {
  const store = context.getStore();
  const next = { ...(store?.claims ?? {}), ...patch };
  const tx = executor ?? store?.tx;
  if (!tx) throw new Error("Database claims can only be updated inside an RLS transaction.");
  await setConfig(tx, next);
  if (store) store.claims = next;
  return next;
}

/** Run all database work for a request inside a transaction with verified RLS claims. */
export async function withDbClaims<T>(claims: DbClaims, work: () => Promise<T>): Promise<T> {
  if (context.getStore()) {
    await updateDbClaims(claims);
    return work();
  }

  return (baseDb as any).transaction(async (tx: any) => {
    await setConfig(tx, claims);
    return context.run({ tx, claims }, work);
  });
}

/** System operations (rate limits, session resolution) commit outside tenant transactions. */
export const systemDb = baseDb;

/** Queries inside a request use its transaction; background/system work uses the base pool. */
export const db = new Proxy(baseDb as any, {
  get(target, property) {
    const source = context.getStore()?.tx ?? target;
    const value = Reflect.get(source, property, source);
    return typeof value === "function" ? value.bind(source) : value;
  },
}) as typeof baseDb;
