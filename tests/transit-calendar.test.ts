import { describe, expect, it } from "vitest";
import type { PlanetSignRow } from "@/types/chart";
import { findTransitIngresses, formatTransitCalendarForPrompt } from "@/lib/transit-calendar";

const row = (planet: string, siderealSign: string): PlanetSignRow => ({ planet, siderealSign });
const start = new Date("2026-12-07T02:00:00Z");
const end = new Date("2026-12-31T02:00:00Z");
const natal = [row("พุธ", "กันย์"), row("ศุกร์", "มีน")];

// Venus leaves ตุลย์ on day 12; the Moon moves every 2 days.
const positionsAt = (at: Date) => {
  const k = Math.round((at.getTime() - start.getTime()) / 86_400_000);
  return [
    row("ศุกร์", k < 12 ? "ตุลย์" : "พิจิก"),
    row("จันทร์", ["เมษ", "พฤษภ"][Math.floor(k / 2) % 2]!),
    row("เสาร์", "มีน"),
  ];
};

describe("transit calendar", () => {
  it("finds the day a planet changes sign and where it lands", () => {
    const found = findTransitIngresses({ start, end, natalLagna: "กันย์", natalPlanets: natal, positionsAt });
    expect(found.days).toBe(24);
    // A month leaves the Moon out.
    expect(found.events.map((e) => e.planet)).toEqual(["ศุกร์"]);
    const lines = formatTransitCalendarForPrompt(found, { label: "เดือนนี้", focusHouses: [3] });
    expect(lines[0]).toContain("[transit_calendar]");
    expect(lines[1]).toContain("19 ธ.ค. 2569: ศุกร์จร ย้าย ตุลย์ → พิจิก เข้าภพสหัชชะ");
    expect(lines[1]).toContain("(ภพของเรื่องที่ถาม)");
  });

  it("keeps the Moon in a short window and says so when nothing moves", () => {
    const week = findTransitIngresses({
      start,
      end: new Date(start.getTime() + 6 * 86_400_000),
      natalLagna: "กันย์",
      natalPlanets: natal,
      positionsAt,
    });
    expect(week.events.every((e) => e.planet === "จันทร์")).toBe(true);
    expect(week.events.length).toBeGreaterThan(0);
    const still = formatTransitCalendarForPrompt({ events: [], days: 24 }, { label: "เดือนนี้" });
    expect(still[1]).toContain("ไม่มีดาวจรดวงใดย้ายราศี");
  });
});
