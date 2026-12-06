import { timingSafeEqual } from "node:crypto";
import { handle, ok } from "@/lib/http";
import { AppError } from "@/lib/errors";
import { pingRateLimitRedis } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

/** Bearer OPS_PING_SECRET; the route does not exist (404) when it is unset. */
function assertOpsPingAuth(req: Request): void {
  const secret = process.env.OPS_PING_SECRET?.trim();
  if (!secret) throw new AppError("NOT_FOUND", "Not found");
  const a = Buffer.from(req.headers.get("authorization") ?? "");
  const b = Buffer.from(`Bearer ${secret}`);
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    throw new AppError("UNAUTHENTICATED", "Invalid authorization");
  }
}

/**
 * GET /api/ops/redis-ping — Authorization: Bearer OPS_PING_SECRET.
 * Checks the rate-limit Redis from inside the running app, so a new Redis can
 * be proven reachable (with RATE_LIMIT_BACKEND=memory) before auth relies on it.
 * Returns host, latency and an error code; never the token.
 */
export async function GET(req: Request) {
  return handle(async () => {
    assertOpsPingAuth(req);
    return ok(await pingRateLimitRedis());
  });
}
