import { NextRequest, NextResponse } from "next/server";
import { ZodError, type ZodType } from "zod";
import { isIP } from "node:net";
import { sql, lt } from "drizzle-orm";
import { db, systemDb } from "@/db";
import { withRequestDbContext } from "@/lib/request-context";
import { apiRateLimits } from "@/db/schema";
import { hmacSha256 } from "@/lib/crypto";


export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string, public details?: unknown) {
    super(message);
  }
}

export const errors = {
  unauthorized: () => new ApiError(401, "unauthorized", "You need to sign in."),
  forbidden: (m = "You don't have permission to do that.") => new ApiError(403, "forbidden", m),
  notFound: (what = "That") => new ApiError(404, "not_found", `${what} could not be found.`),
  badRequest: (m: string, details?: unknown) => new ApiError(400, "bad_request", m, details),
  conflict: (m: string) => new ApiError(409, "conflict", m),
  tooMany: (retryAfterSeconds = 60) => new ApiError(429, "rate_limited", "Too many attempts. Please wait a moment.", { retryAfterSeconds }),
};

export function ok<T>(data: T, init?: ResponseInit) {
  return NextResponse.json({ ok: true, data }, init);
}

export function fail(err: unknown) {
  if (err instanceof ApiError) {
    return NextResponse.json(
      { ok: false, error: { code: err.code, message: err.message, details: err.details } },
      {
        status: err.status,
        headers: err.status === 429
          ? { "Retry-After": String(
              typeof err.details === "object" && err.details && "retryAfterSeconds" in err.details &&
              typeof err.details.retryAfterSeconds === "number"
                ? err.details.retryAfterSeconds
                : 60,
            ) }
          : undefined,
      },
    );
  }
  if (err instanceof ZodError) {
    return NextResponse.json(
      { ok: false, error: { code: "validation", message: "Some fields need attention.", details: err.flatten().fieldErrors } },
      { status: 400 },
    );
  }
  console.error("[api] unhandled", err);
  return NextResponse.json(
    { ok: false, error: { code: "internal", message: "Something went wrong on our side." } },
    { status: 500 },
  );
}

/** Wrap a route handler: consistent errors, origin check for mutations. */
export function handler<Ctx = unknown>(
  fn: (req: NextRequest, ctx: Ctx) => Promise<Response>,
) {
  return async (req: NextRequest, ctx: Ctx) => {
    try {
      if (req.method !== "GET" && req.method !== "HEAD") assertSameOrigin(req);
      // This counter commits independently and runs before session resolution or route work.
      await rateLimit(`http:${clientIp(req)}`, 1200, 5 * 60 * 1000);
      return await withRequestDbContext(new URL(req.url).pathname, () => fn(req, ctx));
    } catch (e) {
      return fail(e);
    }
  };
}

/** Reject cross-site mutations even when browsers omit the Origin header. */
export function assertSameOrigin(req: NextRequest) {
  const expectedHost = (req.headers.get("x-forwarded-host") ?? req.headers.get("host") ?? "").toLowerCase();
  const origin = req.headers.get("origin");
  const referer = req.headers.get("referer");

  if (origin) {
    try {
      if (new URL(origin).host.toLowerCase() !== expectedHost) {
        throw errors.forbidden("Cross-origin request blocked.");
      }
      return;
    } catch (e) {
      if (e instanceof ApiError) throw e;
      throw errors.forbidden("Cross-origin request blocked.");
    }
  }

  if (referer) {
    try {
      if (new URL(referer).host.toLowerCase() !== expectedHost) {
        throw errors.forbidden("Cross-origin request blocked.");
      }
      return;
    } catch (e) {
      if (e instanceof ApiError) throw e;
      throw errors.forbidden("Cross-origin request blocked.");
    }
  }

  const fetchSite = req.headers.get("sec-fetch-site");
  if (fetchSite === "same-origin" || fetchSite === "none") return;
  throw errors.forbidden("This request needs a same-origin browser context.");
}

export async function parseBody<T>(req: NextRequest, schema: ZodType<T>): Promise<T> {
  let json: unknown;
  try {
    json = await req.json();
  } catch {
    throw errors.badRequest("Request body must be JSON.");
  }
  return schema.parse(json);
}

/** Vercel overwrites x-real-ip/x-forwarded-for at its edge to prevent spoofing. */
export function clientIp(req: NextRequest) {
  const trusted = req.headers.get("x-real-ip")?.trim();
  if (trusted && isIP(trusted)) return trusted;

  // Local development and non-Vercel test runners only.
  if (!process.env.VERCEL) {
    const forwarded = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
    if (forwarded && isIP(forwarded)) return forwarded;
  }
  return "unknown";
}

/** Fixed-window rate limiter shared by all serverless instances through Postgres. */
export async function rateLimit(key: string, limit: number, windowMs: number) {
  if (!Number.isSafeInteger(limit) || limit < 1 || !Number.isSafeInteger(windowMs) || windowMs < 1) {
    throw new Error("Invalid rate-limit configuration.");
  }

  const keyHash = hmacSha256(key);
  const [row] = await systemDb
    .insert(apiRateLimits)
    .values({
      keyHash,
      hitCount: 1,
      windowStartedAt: sql`now()`,
      expiresAt: sql`now() + ${windowMs} * interval '1 millisecond'`,
    })
    .onConflictDoUpdate({
      target: apiRateLimits.keyHash,
      set: {
        hitCount: sql`CASE WHEN ${apiRateLimits.expiresAt} <= now() THEN 1 ELSE LEAST(${apiRateLimits.hitCount} + 1, ${limit + 1}) END`,
        windowStartedAt: sql`CASE WHEN ${apiRateLimits.expiresAt} <= now() THEN now() ELSE ${apiRateLimits.windowStartedAt} END`,
        expiresAt: sql`CASE WHEN ${apiRateLimits.expiresAt} <= now() THEN now() + ${windowMs} * interval '1 millisecond' ELSE ${apiRateLimits.expiresAt} END`,
      },
    })
    .returning({ hitCount: apiRateLimits.hitCount, expiresAt: apiRateLimits.expiresAt });

  if (!row) throw new Error("Rate limiter did not return its updated counter.");
  if (row.hitCount > limit) {
    const retryAfterSeconds = Math.max(1, Math.ceil((row.expiresAt.getTime() - Date.now()) / 1000));
    throw errors.tooMany(retryAfterSeconds);
  }

  // Opportunistic cleanup keeps the table bounded without scheduling a separate job.
  if (Math.random() < 0.002) {
    await systemDb.delete(apiRateLimits).where(lt(apiRateLimits.expiresAt, new Date())).catch(() => undefined);
  }
}

export function idempotencyKeyFrom(req: NextRequest, fallback?: string) {
  const k = req.headers.get("idempotency-key");
  if (k && k.length >= 8 && k.length <= 128) return k;
  if (fallback) return fallback;
  throw errors.badRequest("An Idempotency-Key header is required for this action.");
}
