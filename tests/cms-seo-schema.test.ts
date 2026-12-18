import { describe, expect, it } from "vitest";
import { cmsSeoSchema } from "@/lib/admin-schemas";

const base = { title: "ดูดวง", description: "เว็บดูดวง" };
const ok = (ogImageUrl?: string) => cmsSeoSchema.safeParse({ ...base, ogImageUrl }).success;

describe("cmsSeoSchema ogImageUrl", () => {
  it("accepts an uploaded media path, a full URL, empty or missing", () => {
    expect(ok("/api/media/cmxshwdrw05mknz1r27rizhrj")).toBe(true);
    expect(ok("https://horasard.com/og.png")).toBe(true);
    expect(ok("")).toBe(true);
    expect(ok(undefined)).toBe(true);
  });

  it("rejects protocol-relative, script and bare links", () => {
    expect(ok("//evil.example/x.png")).toBe(false);
    expect(ok("javascript:alert(1)")).toBe(false);
    expect(ok("api/media/x")).toBe(false);
  });
});
