import { describe, expect, it } from "vitest";
import type { PlanetSignRow } from "@/types/chart";
import { findTransitIngresses, formatTransitCalendarForPrompt } from "@/lib/transit-calendar";
import { computeNatalChartFormula } from "@/server/horoscope/engine/compute-chart";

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
    // The fixture rounds to whole days, so the sign flips at 21:00 Bangkok
    // (half a day before the 09:00 sample) — found by halving, not the sample.
    expect(lines[1]).toContain("18 ธ.ค. 2569 ราว 21:00 น.: ศุกร์จร ย้าย ตุลย์ → พิจิก เข้าภพสหัชชะ");
    expect(lines[1]).toContain("(ภพของเรื่องที่ถาม)");
  });

  it("keeps the Moon's days in the asked houses over a month, with how long it stays", () => {
    // กันย์ lagna: เมษ is ภพ 8 (มรณะ), พฤษภ ภพ 9 (ศุภะ). Ask about ภพ 9 only.
    const found = findTransitIngresses({ start, end, natalLagna: "กันย์", natalPlanets: natal, positionsAt, focusHouses: [9] });
    const moon = found.events.filter((e) => e.planet === "จันทร์");
    expect(moon.length).toBeGreaterThan(0);
    expect(moon.every((e) => e.to === "พฤษภ" && e.natalHouse === 9)).toBe(true);
    // In พฤษภ for days 2–3 of each 4-day cycle, crossing at 21:00 Bangkok.
    expect(moon[0]!.day.toISOString().slice(0, 10)).toBe("2026-12-09");
    const lines = formatTransitCalendarForPrompt(found, { label: "เดือนนี้", focusHouses: [9] });
    expect(lines[0]).toContain("จันทร์จรย้ายทุก 2–3 วัน");
    expect(lines.join("\n")).toContain(
      "8 ธ.ค. 2569 ราว 21:00 น.: จันทร์จร ย้าย เมษ → พฤษภ (อยู่ถึง 10 ธ.ค. 2569 ราว 21:00 น.) เข้าภพศุภะ",
    );
    // Nothing after the end of the period, though the walk samples past it.
    expect(found.events.every((e) => e.at.getTime() <= end.getTime())).toBe(true);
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
    const still = formatTransitCalendarForPrompt({ events: [], motions: [], retroAtStart: [], days: 24 }, { label: "เดือนนี้" });
    expect(still[1]).toContain("ไม่มีดาวจรดวงใดย้ายราศี");
    expect(still.join("\n")).not.toContain("หลักตีความทิศเดิน");
  });

  it("dates a turn backward and forward, and the flipping days before it as มนท์", () => {
    // Mars: forward 1°/day to day 10, flips day to day 11–14, back from 15, forward again after day 24.
    const marsAt = (k: number) => {
      if (k <= 10) return 10 + k;
      if (k <= 14) return 20 + (k % 2 ? 0.01 : 0);
      if (k <= 24) return 20 - (k - 14) * 0.5;
      return 15 + (k - 24) * 0.5;
    };
    const rows = (at: Date) => {
      const k = Math.round((at.getTime() - start.getTime()) / 86_400_000);
      return [{ planet: "อังคาร", siderealSign: "เมษ", degreeInSign: marsAt(k) }];
    };
    const found = findTransitIngresses({ start, end, natalLagna: "กันย์", natalPlanets: natal, positionsAt: rows });
    expect(found.retroAtStart).toEqual([]);
    // The turn is dated at the extreme: day 13, the last at 20.01°; days 10–12
    // sit within 3′ of it (มนท์). The low on day 24 is the forward turn.
    expect(found.motions.map((m) => [m.kind, m.day.toISOString().slice(0, 10), m.stillFrom?.toISOString().slice(0, 10)])).toEqual([
      ["พักร์", "2026-12-20", "2026-12-17"],
      ["เดินหน้า", "2026-12-31", undefined],
    ]);
    const text = formatTransitCalendarForPrompt(found, { label: "เดือนนี้" }).join("\n");
    expect(text).toContain("20 ธ.ค. 2569: อังคารจร มนท์ตั้งแต่ 17 ธ.ค. 2569 แล้วเริ่มพักร์ (ถอยหลัง) ในราศีเมษ");
  });

  it("says when a planet is already retrograde on the first day", () => {
    const rows = (at: Date) => {
      const k = Math.round((at.getTime() - start.getTime()) / 86_400_000);
      return [{ planet: "เสาร์", siderealSign: "มีน", degreeInSign: 20 - k * 0.05 }];
    };
    const found = findTransitIngresses({ start, end, natalLagna: "กันย์", natalPlanets: natal, positionsAt: rows });
    expect(found.retroAtStart).toEqual([{ planet: "เสาร์", sign: "มีน", since: null }]);
    const text = formatTransitCalendarForPrompt(found, { label: "เดือนนี้" }).join("\n");
    expect(text).toContain("ต้นช่วง: เสาร์จร กำลังพักร์อยู่ในราศีมีน");
    // The reading of พักร์ comes with it, and never as "always bad".
    expect(text).toContain("ตำราถือว่าดาวพักร์มีกำลังมาก");
  });
});

describe("turns of a slow planet against the Thai almanac", () => {
  it("dates มฤตยู turning back where the almanac does, not a month late", () => {
    // Real engine positions: Uranus steps 0 or 1′ a day around its station.
    // astro.meemodel.com marks พ from 29 Sep 2025; it peaks at 14°12′ that week.
    const found = findTransitIngresses({
      start: new Date(Date.UTC(2025, 8, 1, 2)),
      end: new Date(Date.UTC(2025, 10, 30, 2)),
      natalLagna: "เมษ",
      natalPlanets: [],
      positionsAt: (at) => {
        const b = new Date(at.getTime() + 7 * 3_600_000);
        return computeNatalChartFormula({ country: "TH", province: "กรุงเทพมหานคร", district: "", day: b.getUTCDate(), month: b.getUTCMonth() + 1, year: b.getUTCFullYear(), time: "09:00" }).planets;
      },
    });
    const uranus = found.motions.find((m) => m.planet === "มฤตยู" && m.kind === "พักร์");
    expect(uranus).toBeDefined();
    const gapDays = Math.abs(uranus!.day.getTime() - Date.UTC(2025, 8, 29, 2)) / 86_400_000;
    expect(gapDays).toBeLessThanOrEqual(2);
  });
});
