import { describe, expect, it } from "vitest";
import { formatAnswerEvidence } from "@/lib/answer-evidence";
import { buildHouseChains } from "@/lib/house-chains";
import { linkTransitToNatal } from "@/lib/transit-to-natal";

const natalPlanets = [
  { planet: "อาทิตย์", siderealSign: "มีน" },
  { planet: "จันทร์", siderealSign: "พฤษภ" },
  { planet: "อังคาร", siderealSign: "กุมภ์" },
  { planet: "พุธ", siderealSign: "กุมภ" },
  { planet: "พฤหัสบดี", siderealSign: "กรกฎ" },
  { planet: "ศุกร์", siderealSign: "มกร" },
  { planet: "เสาร์", siderealSign: "ธนู" },
  { planet: "ราหู", siderealSign: "พิจิก" },
];

describe("formatAnswerEvidence", () => {
  const chains = buildHouseChains({ lagna: "เมษ", planets: natalPlanets as never });
  it("reads a period in the team's order: transit, birth chart, ทักษาจร", () => {
    const links = linkTransitToNatal({
      natalLagna: "เมษ",
      natalPlanets: natalPlanets as never,
      transitPlanets: [{ planet: "เสาร์", siderealSign: "ตุลย์" }, { planet: "พฤหัสบดี", siderealSign: "มกร" }] as never,
    });
    const text = formatAnswerEvidence({ focusHouses: [7, 11], chains, lagna: "เมษ", natalPlanets, transitLinks: links, taksaTag: (p) => (p === "เสาร์" ? "ปีนี้เป็นศรีจร" : null) }).join("\n");
    // The planet passing through the asked house leads.
    expect(text).toMatch(/ข้อ 1: ดาวจร = เสาร์จร อยู่ราศีตุลย์ → พื้นดวงเดิม = เข้าภพ 7 ปัตนิ[^\n]*ภพของเรื่องที่ถาม[^\n]*→ ทักษา = ปีนี้เป็นศรีจร/);
    expect(text).toContain("กุมศุกร์เดิม (เจ้าเรือนปัตนิ เรื่องที่ถาม)");
    // The birth chart's own lords come after, as support.
    expect(text.indexOf("ใช้ประกอบเท่านั้น")).toBeGreaterThan(text.indexOf("ข้อ 2"));
  });
  it("covers a period question that names no topic", () => {
    const links = linkTransitToNatal({ natalLagna: "เมษ", natalPlanets: natalPlanets as never, transitPlanets: [{ planet: "เสาร์", siderealSign: "ตุลย์" }] as never });
    expect(formatAnswerEvidence({ focusHouses: [], chains, lagna: "เมษ", natalPlanets, transitLinks: links }).join("\n")).toContain("ดาวจร = เสาร์จร");
  });
  it("sets out the asked houses with lord and occupants for a birth-chart question", () => {
    const text = formatAnswerEvidence({ focusHouses: [7, 11], chains, lagna: "เมษ", natalPlanets }).join("\n");
    expect(text).toContain("ภพ 7 ปัตนิ");
    expect(text).toContain("เจ้าเรือนคือศุกร์");
    // Planets in กุมภ์ (table spelling) count as inside ภพ 11.
    expect(text).toMatch(/ภพ 11[^\n]*ดาวเดิมในภพนี้: อังคาร พุธ/);
  });
  it("is empty with no focus or no lagna", () => {
    expect(formatAnswerEvidence({ focusHouses: [], chains, lagna: "เมษ", natalPlanets })).toEqual([]);
    expect(formatAnswerEvidence({ focusHouses: [7], chains, lagna: null, natalPlanets })).toEqual([]);
  });
});
