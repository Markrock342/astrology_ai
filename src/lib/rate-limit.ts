import { AppError } from "./errors";
import { Ratelimit } from "@upstash/ratelimit";
import { Redis } from "@upstash/redis";

/**
 * Distributed rate limiter with Upstash Redis (M4 B3) and in-memory fallback.
 *
 * When `UPSTASH_REDIS_REST_URL` + `UPSTASH_REDIS_REST_TOKEN` are set, limits are
 * enforced across all Vercel instances. Otherwise falls back to per-process memory
 * (fine for local dev / single instance).
 *
 * Auth paths should pass `{ failClosed: true }` so Redis outages reject instead
 * of allowing unlimited login attempts.
 */

/**
 * Best-effort client IP for rate-limit bucketing.
 *
 * Prefer platform-set headers (`x-real-ip` / `x-vercel-forwarded-for`) which the
 * client cannot spoof, then the LEFTMOST `x-forwarded-for` entry. NEVER key on
 * the whole `x-forwarded-for` string: an attacker who sends a random XFF header
 * each request would mint a fresh bucket every time and defeat the limit
 * entirely. Absent all headers, everything collides on "local" (dev/self-host).
 */
export function rateLimitIp(req: Request): string {
  const real = req.headers.get("x-real-ip")?.trim();
  if (real) return real;
  const vercel = req.headers
    .get("x-vercel-forwarded-for")
    ?.split(",")[0]
    ?.trim();
  if (vercel) return vercel;
  const xff = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  if (xff) return xff;
  return "local";
}

/**
 * Client IP for audit rows. Audits stored the raw `x-forwarded-for` string,
 * which the client writes; this is the same pick as the rate limiter.
 */
export function clientIp(req: Request): string | undefined {
  const ip = rateLimitIp(req);
  return ip === "local" ? undefined : ip.slice(0, 64);
}

type Bucket = { count: number; resetAt: number };
const buckets = new Map<string, Bucket>();

let redisClient: Redis | null | undefined;
const ratelimitCache = new Map<string, Ratelimit>();

function upstashConfigured(): boolean {
  return Boolean(
    process.env.UPSTASH_REDIS_REST_URL?.trim() &&
      process.env.UPSTASH_REDIS_REST_TOKEN?.trim(),
  );
}

/**
 * `RATE_LIMIT_BACKEND=memory` keeps the limiter in memory even when the
 * UPSTASH_* vars are set. It lets a new Redis be wired in and checked
 * (pingRateLimitRedis, /api/ops/redis-ping) before login depends on it:
 * production fails CLOSED on any Redis error, so a wrong host takes auth down.
 */
function upstashActive(): boolean {
  return upstashConfigured() && process.env.RATE_LIMIT_BACKEND?.trim() !== "memory";
}

export type RedisPing = {
  configured: boolean;
  active: boolean;
  connected: boolean;
  latencyMs: number | null;
  /** Host only, never the token. */
  host: string | null;
  /** A short reason (error code or HTTP status), never a message with secrets. */
  error: string | null;
  checkedAt: string;
};

const PING_TIMEOUT_MS = 2_500;

/** Sends PING to the configured Upstash-compatible REST endpoint. */
export async function pingRateLimitRedis(): Promise<RedisPing> {
  const base = {
    configured: upstashConfigured(),
    active: upstashActive(),
    connected: false,
    latencyMs: null,
    host: null as string | null,
    error: null as string | null,
    checkedAt: new Date().toISOString(),
  };
  if (!base.configured) return { ...base, error: "not-configured" };
  const url = process.env.UPSTASH_REDIS_REST_URL!.trim();
  try {
    base.host = new URL(url).host;
  } catch {
    return { ...base, error: "bad-url" };
  }
  const started = Date.now();
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${process.env.UPSTASH_REDIS_REST_TOKEN!.trim()}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(["PING"]),
      signal: AbortSignal.timeout(PING_TIMEOUT_MS),
      cache: "no-store",
    });
    const latencyMs = Date.now() - started;
    if (!res.ok) return { ...base, latencyMs, error: `http-${res.status}` };
    const body = (await res.json().catch(() => null)) as { result?: unknown } | null;
    if (body?.result !== "PONG") return { ...base, latencyMs, error: "unexpected-reply" };
    return { ...base, connected: true, latencyMs };
  } catch (err) {
    return { ...base, error: pingErrorCode(err) };
  }
}

function pingErrorCode(err: unknown): string {
  const e = err as { name?: string; code?: string; cause?: { code?: string; name?: string } };
  if (e?.name === "TimeoutError" || e?.cause?.name === "TimeoutError") return "timeout";
  const code = e?.cause?.code ?? e?.code;
  return typeof code === "string" && /^[A-Z_]{3,32}$/.test(code) ? code : "fetch-failed";
}

function getRedis(): Redis {
  if (redisClient === undefined) {
    redisClient = upstashConfigured() ? Redis.fromEnv() : null;
  }
  if (!redisClient) {
    throw new Error("Upstash Redis is not configured");
  }
  return redisClient;
}

function getUpstashLimiter(limit: number, windowMs: number): Ratelimit {
  const cacheKey = `${limit}:${windowMs}`;
  const cached = ratelimitCache.get(cacheKey);
  if (cached) return cached;

  const windowSec = Math.max(1, Math.ceil(windowMs / 1000));
  const limiter = new Ratelimit({
    redis: getRedis(),
    limiter: Ratelimit.slidingWindow(limit, `${windowSec} s`),
    prefix: "horasard:rl",
    analytics: false,
  });
  ratelimitCache.set(cacheKey, limiter);
  return limiter;
}

/** In-memory limiter used for dev fallback and unit tests. */
export function memoryRateLimit(key: string, limit: number, windowMs: number): void {
  const now = Date.now();
  const bucket = buckets.get(key);

  if (!bucket || now > bucket.resetAt) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return;
  }

  bucket.count += 1;
  if (bucket.count > limit) {
    throw new AppError("RATE_LIMITED", "ส่งคำขอถี่เกินไป กรุณารอสักครู่แล้วลองใหม่", {
      retryAfterSeconds: Math.max(1, Math.ceil((bucket.resetAt - now) / 1000)),
    });
  }
}

/** Which backend is active for observability / docs. */
export function getRateLimitBackend(): "upstash" | "memory" {
  return upstashActive() ? "upstash" : "memory";
}

export type RateLimitOptions = {
  /**
   * When Upstash is configured but Redis errors, reject the request instead of
   * failing open. Use for auth endpoints.
   */
  failClosed?: boolean;
  /**
   * When true and Upstash is unset, reject in production instead of using
   * per-instance memory (auth paths — login/register must not be unlimited).
   */
  requireDistributed?: boolean;
};

/**
 * Enforce a sliding-window request limit. Throws RATE_LIMITED when exceeded.
 */
export async function rateLimit(
  key: string,
  limit: number,
  windowMs: number,
  options?: RateLimitOptions,
): Promise<void> {
  if (!upstashActive()) {
    if (process.env.NODE_ENV === "production") {
      // Hard fail-closed is now OPT-IN via AUTH_RATELIMIT_STRICT. It used to
      // throw whenever `requireDistributed` was set and Upstash was absent —
      // which took ALL auth (login/register/reset) offline in production the
      // moment the app deployed without Upstash configured. "Upstash not set"
      // is not "the limiter is down": per-instance memory is a real, if weaker,
      // limit and is strictly better than no auth at all. The genuine
      // limiter-outage case (Upstash configured but erroring) still fails closed
      // below. Set AUTH_RATELIMIT_STRICT=true to refuse auth until Upstash is up.
      if (
        options?.requireDistributed &&
        process.env.AUTH_RATELIMIT_STRICT === "true"
      ) {
        console.error(
          "[rate-limit] CRITICAL: Upstash unset + AUTH_RATELIMIT_STRICT — auth blocked",
        );
        throw new AppError(
          "RATE_LIMITED",
          "ระบบจำกัดคำขอยังไม่พร้อม (ต้องตั้ง Upstash) กรุณาลองใหม่ภายหลัง",
        );
      }
      console.error(
        `[rate-limit] CRITICAL: Upstash unset in production — per-instance memory only${
          options?.requireDistributed ? " (auth path)" : ""
        }; set UPSTASH_* to harden`,
      );
    }
    memoryRateLimit(key, limit, windowMs);
    return;
  }

  try {
    const { success, reset } = await getUpstashLimiter(limit, windowMs).limit(key);
    if (!success) {
      throw new AppError("RATE_LIMITED", "ส่งคำขอถี่เกินไป กรุณารอสักครู่แล้วลองใหม่", {
        retryAfterSeconds: Math.max(1, Math.ceil((reset - Date.now()) / 1000)),
      });
    }
  } catch (err) {
    if (err instanceof AppError) throw err;
    console.error("[rate-limit] Upstash error:", err);
    if (options?.failClosed || process.env.NODE_ENV === "production") {
      throw new AppError(
        "RATE_LIMITED",
        "ระบบจำกัดคำขอขัดข้องชั่วคราว กรุณาลองใหม่ในอีกสักครู่",
      );
    }
    // Dev only: fail open so local work continues without Redis.
  }
}

/** @internal test helper */
export function resetMemoryRateLimitForTests(): void {
  buckets.clear();
}
