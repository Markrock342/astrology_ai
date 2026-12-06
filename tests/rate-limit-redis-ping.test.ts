import { afterEach, describe, expect, it, vi } from "vitest";
import { getRateLimitBackend, pingRateLimitRedis, rateLimit, resetMemoryRateLimitForTests } from "@/lib/rate-limit";

/**
 * 2026-12-06: pointing production at a new Redis that the app could not reach
 * took login down (rateLimit fails closed). These cover the safe way in:
 * wire it with RATE_LIMIT_BACKEND=memory, ping it, then switch.
 */
describe("rate-limit Redis rollout", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    resetMemoryRateLimitForTests();
  });

  function wire() {
    vi.stubEnv("UPSTASH_REDIS_REST_URL", "http://srh-test:80");
    vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "secret-token-value");
  }

  it("RATE_LIMIT_BACKEND=memory keeps limits in memory even with Redis configured", async () => {
    wire();
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("RATE_LIMIT_BACKEND", "memory");
    const fetchSpy = vi.fn(() => Promise.reject(new Error("must not be called")));
    vi.stubGlobal("fetch", fetchSpy);
    expect(getRateLimitBackend()).toBe("memory");
    await expect(rateLimit("login:x", 5, 60_000, { failClosed: true })).resolves.toBeUndefined();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("ping reports PONG with latency", async () => {
    wire();
    const fetchSpy = vi.fn(async () => new Response(JSON.stringify({ result: "PONG" }), { status: 200 }));
    vi.stubGlobal("fetch", fetchSpy);
    const ping = await pingRateLimitRedis();
    expect(ping).toMatchObject({ configured: true, active: true, connected: true, host: "srh-test", error: null });
    const [, init] = fetchSpy.mock.calls[0] as unknown as [string, RequestInit];
    expect(init.body).toBe('["PING"]');
  });

  it("ping names the failure without leaking the token", async () => {
    wire();
    vi.stubGlobal("fetch", vi.fn(() =>
      Promise.reject(Object.assign(new TypeError("fetch failed secret-token-value"), { cause: { code: "ENOTFOUND" } })),
    ));
    const ping = await pingRateLimitRedis();
    expect(ping).toMatchObject({ connected: false, error: "ENOTFOUND" });
    expect(JSON.stringify(ping)).not.toContain("secret-token-value");

    vi.stubGlobal("fetch", vi.fn(async () => new Response("no", { status: 401 })));
    expect((await pingRateLimitRedis()).error).toBe("http-401");
  });

  it("unconfigured is reported, not pinged", async () => {
    vi.stubEnv("UPSTASH_REDIS_REST_URL", "https://redis-disabled.invalid");
    vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "");
    const ping = await pingRateLimitRedis();
    expect(ping).toMatchObject({ configured: false, connected: false, error: "not-configured" });
  });
});
