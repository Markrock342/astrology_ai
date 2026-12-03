import { describe, expect, it } from "vitest";
import { computeNatalChartFormula } from "@/server/horoscope/engine/compute-chart";
import { deriveSamrapColumns } from "@/lib/samrap-derive";
import { SIGNS, normalizeSignName } from "@/lib/chart-theme";

// A, Dec 2026: myhora's ตารางสมผุสดวงจร for 9 Dec 2569 10:09 (Bangkok) —
// only Mars's navamsa disagreed: ours 5:1:สิงห์, myhora 4:2:กฎ.
const MYHORA: Record<string, { sign: string; deg: number; navamsa: string }> = {
  อังคาร: { sign: "สิงห์", deg: 10 + 38 / 60, navamsa: "4 : 2 : กฎ" },
  พุธ: { sign: "พิจิก", deg: 14 + 40 / 60, navamsa: "5 : 3 : พจ" },
  พฤหัสบดี: { sign: "สิงห์", deg: 4 + 59 / 60, navamsa: "2 : 6 : พภ" },
  ศุกร์: { sign: "ตุลย์", deg: 12 + 33 / 60, navamsa: "4 : 7 : มก" },
  เสาร์: { sign: "มีน", deg: 7 + 25 / 60, navamsa: "3 : 4 : กน" },
};

describe("planets vs myhora, 9 Dec 2569 10:09", () => {
  const chart = computeNatalChartFormula({
    day: 9, month: 12, year: 2026, time: "10:09",
    country: "ไทย", province: "กรุงเทพมหานคร", district: "เขตพระนคร",
  } as never);

  for (const [planet, want] of Object.entries(MYHORA)) {
    it(`${planet} within 30′ and in myhora's navamsa`, () => {
      const row = chart.planets.find((p) => p.planet === planet)!;
      expect(normalizeSignName(row.siderealSign)).toBe(normalizeSignName(want.sign));
      expect(Math.abs(row.degreeInSign! - want.deg) * 60).toBeLessThan(30);
      const lon = (SIGNS as readonly string[]).indexOf(normalizeSignName(row.siderealSign)) * 30 + row.degreeInSign!;
      expect(deriveSamrapColumns(planet, lon, null).nawamang?.replace(/\s/g, "")).toBe(want.navamsa.replace(/\s/g, ""));
    });
  }
});
