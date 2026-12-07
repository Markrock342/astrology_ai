import { describe, expect, it } from "vitest";
import { computeNatalChartFormula } from "@/server/horoscope/engine/compute-chart";
import { classicalSuriyayatAt } from "@/server/horoscope/engine/newhora/formulas/classicalSuriyayat";

const BANGKOK = { country: "TH", province: "กรุงเทพมหานคร", district: "" } as const;
const moonAt = (day: number, month: number, year: number, time: string) =>
  computeNatalChartFormula({ ...BANGKOK, day, month, year, time } as never).planets.find((p) => p.planet === "จันทร์")!;

describe("classical Suriyayat against the Thai almanac", () => {
  // astro.meemodel.com ปฏิทินโหราศาสตร์ไทย สุริยยาตร์ (สุริยยาตร์ศิวาคม),
  // Moon at 24:00 Bangkok LMT (UTC+06:42) of the day, read Dec 2026.
  it.each([
    [2026, 12, 3, 166.62],
    [2026, 12, 17, 341.5],
    [2026, 12, 25, 91.85],
    [2027, 1, 10, 300],
    [2027, 1, 20, 72.73],
  ])("Moon at 24:00 LMT on %i-%i-%i is the almanac's %f°", (y, m, d, want) => {
    const at = new Date(Date.UTC(y, m - 1, d + 1) - (6 * 60 + 42) * 60_000);
    // The almanac prints 0.01°; ours is whole arcminutes.
    expect(Math.abs(classicalSuriyayatAt(at).จันทร์ / 60 - want) * 60).toBeLessThan(1.25);
  });

  it("reads 00:00–00:17 Thai time on the previous UTC+06:42 day", () => {
    // The almanac has the Moon at exactly 300.00° (กุมภ์ 0°) at 00:18 on 11 Jan 2027.
    const before = moonAt(11, 1, 2027, "00:05");
    expect(before.siderealSign).toBe("มกร");
    expect(Number(before.degreeInSign)).toBeGreaterThan(29.8);
    const after = moonAt(11, 1, 2027, "00:20");
    expect(after.siderealSign.replace(/์/g, "")).toBe("กุมภ");
    expect(Number(after.degreeInSign)).toBeLessThan(0.1);
  });

  it("does not jump at the เถลิงศก", () => {
    // Mars sat in กุมภ์ ~16° all evening on 15 Apr 1960; for 23:32–23:40 LMT
    // the epoch was a revolution off and it read มิถุน 10°.
    for (let min = 22 * 60; min <= 24 * 60; min += 2) {
      const at = new Date(Date.UTC(1960, 3, 15, 0, min) - (6 * 60 + 42) * 60_000);
      expect(classicalSuriyayatAt(at).อังคาร / 60).toBeCloseTo(316.5, 0);
    }
  });
});
