import { describe, expect, it } from "vitest";
import type { BirthInputSnapshot } from "@/types/chart";
import {
  ageYearRange,
  computeTaksaTwoLayers,
  formatTaksaTwoStepForPrompt,
  taksaLayerTag,
  taksaLayersByPlanetName,
  transitRoleSlots,
} from "@/lib/taksa-two-step";
import { formatTransitToNatalForPrompt, linkTransitToNatal } from "@/lib/transit-to-natal";

const base: BirthInputSnapshot = {
  day: 18,
  month: 11,
  year: 1958,
  time: "12:00",
  country: "ไทย",
  province: "กรุงเทพมหานคร",
  district: "วัฒนา",
};

describe("ทักษา 2 ชั้น (A, Dec 2026)", () => {
  it("the transit year runs birthday to the day before the next birthday", () => {
    const before = ageYearRange(base, new Date(2026, 10, 10, 12));
    expect(before.start).toEqual(new Date(2025, 10, 18));
    expect(before.end).toEqual(new Date(2026, 10, 17));
    const on = ageYearRange(base, new Date(2026, 10, 18, 9));
    expect(on.start).toEqual(new Date(2026, 10, 18));
    expect(on.end).toEqual(new Date(2027, 10, 17));
  });

  it("puts each planet's birth and this-year ทักษา side by side", () => {
    // Tuesday-born, ย่าง 68: บริวารจร on ราหู (the case in tests/taksa.test.ts).
    const layers = computeTaksaTwoLayers(base, new Date(2026, 10, 10, 12));
    expect(layers.yangKao).toBe(68);
    const mars = layers.rows.find((r) => r.planet === "อังคาร")!;
    expect(mars.natal).toBe("บริวาร");
    const rahu = layers.rows.find((r) => r.planet === "ราหู")!;
    expect(rahu.transit).toBe("บริวารจร");
    // Birth names never carry จร; this year's always do.
    for (const r of layers.rows) {
      if (r.natal) expect(r.natal.endsWith("จร")).toBe(false);
      if (r.transit) expect(r.transit.endsWith("จร")).toBe(true);
    }
    const text = formatTaksaTwoStepForPrompt(layers);
    expect(text).toContain("[taksa_two_step]");
    expect(text).toContain("ปีอายุย่างเข้า 68 คือ 18 พ.ย. 2568 ถึง 17 พ.ย. 2569");
    expect(text).toContain("- อังคาร: กำเนิด บริวาร");
    expect(text).toContain("ห้ามเรียกทักษากำเนิดว่าจร");
  });

  it("a year on ตากลาง gives เกตุ บริวารจร instead of a blank role", () => {
    // Sunday-born: year 2 lands on the centre.
    const sunday = { ...base, day: 26, month: 8, year: 1979 };
    const layers = computeTaksaTwoLayers(sunday, new Date(1980, 7, 27, 12));
    expect(layers.centerIsBorivanTransit).toBe(true);
    expect(layers.rows.find((r) => r.planet === "เกตุ")!.transit).toBe("บริวารจร");
    const slots = transitRoleSlots(layers);
    expect(slots.every((s) => s.taksa)).toBe(true);
    expect(slots.filter((s) => s.taksa === "บริวารจร")).toHaveLength(1);
  });

  it("tags every transit line with both layers", () => {
    const layers = computeTaksaTwoLayers(base, new Date(2026, 10, 10, 12));
    const byName = taksaLayersByPlanetName(layers);
    const lines = formatTransitToNatalForPrompt(
      linkTransitToNatal({
        natalLagna: "เมษ",
        natalPlanets: [{ planet: "ศุกร์", siderealSign: "มีน" }] as never,
        transitPlanets: [{ planet: "เสาร์", siderealSign: "มีน" }] as never,
      }),
      { taksaTag: (p) => taksaLayerTag(byName.get(p)) },
    );
    const saturn = lines.find((l) => l.startsWith("- เสาร์จร"))!;
    const sat = byName.get("เสาร์")!;
    expect(saturn).toContain(`เสาร์จร (กำเนิดเป็น${sat.natal} · ปีนี้เป็น${sat.transit})`);
    const venus = byName.get("ศุกร์")!;
    expect(saturn).toContain(`กุมศุกร์เดิม (กำเนิดเป็น${venus.natal} · ปีนี้เป็น${venus.transit})`);
  });
});
