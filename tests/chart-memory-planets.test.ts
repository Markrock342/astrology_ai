import { describe, expect, it } from "vitest";
import { planetsAgree } from "@/server/horoscope/chart-memory-service";

const occ = [
  { house: 1, sign: "สิงห์", planets: ["อังคาร"] },
  { house: 2, sign: "กันย์", planets: ["พุธ"] },
];

describe("chart memory agrees with the chart's planets", () => {
  it("passes when every planet is in the remembered sign", () => {
    expect(planetsAgree(occ, [{ planet: "อังคาร", siderealSign: "สิงห์" }, { planet: "พุธ", siderealSign: "กันย์" }] as never)).toBe(true);
  });
  it("fails when the chart moved a planet (Mars, Dec 2026)", () => {
    expect(planetsAgree(occ, [{ planet: "อังคาร", siderealSign: "กรกฎ" }] as never)).toBe(false);
  });
  it("ignores houses with no sign (no lagna) and old memories without houses", () => {
    expect(planetsAgree([{ house: 1, sign: "—", planets: ["อังคาร"] }], [{ planet: "อังคาร", siderealSign: "กรกฎ" }] as never)).toBe(true);
    expect(planetsAgree(undefined, [{ planet: "อังคาร", siderealSign: "กรกฎ" }] as never)).toBe(true);
  });
  it("treats กุมภ์ and กุมภ as the same sign", () => {
    expect(planetsAgree([{ house: 1, sign: "กุมภ์", planets: ["เสาร์"] }], [{ planet: "เสาร์", siderealSign: "กุมภ" }] as never)).toBe(true);
  });
});
