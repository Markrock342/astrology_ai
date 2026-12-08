import { describe, expect, it } from "vitest";
import { looksLikeUnmarkedBackup } from "@/lib/ai-config-roles";

describe("admin AI config roles", () => {
  it("flags a row named as a backup whose role is still อัตโนมัติ", () => {
    // Without a role, routing picks 3.7 Flash by name, whatever the row says.
    expect(looksLikeUnmarkedBackup({ displayName: "Pro — Gemini 3.7 Flash (fallback)", role: null })).toBe(true);
    expect(looksLikeUnmarkedBackup({ displayName: "สำรอง GPT", role: null })).toBe(true);
    expect(looksLikeUnmarkedBackup({ displayName: "Pro — Gemini 3.7 Flash (fallback)", role: "BACKUP" })).toBe(false);
    expect(looksLikeUnmarkedBackup({ displayName: "Pro — Gemini 3.5 Flash", role: null })).toBe(false);
  });
});
