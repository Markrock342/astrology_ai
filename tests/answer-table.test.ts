import { describe, expect, it } from "vitest";
import { dropRepeatedProLine, findDeniedAspects, fixPlanetTable } from "@/lib/answer-table";
import { standardsText } from "@/lib/thai-dignity";

// The chart from the Dec 2026 chat: กันย์ lagna.
const natal = [
  { planet: "จันทร์", siderealSign: "ธนู" },
  { planet: "พุธ", siderealSign: "ตุลย์" },
  { planet: "ศุกร์", siderealSign: "ตุลย์" },
  { planet: "ราหู", siderealSign: "มิถุน" },
  { planet: "เกตุ", siderealSign: "มีน" },
  { planet: "เสาร์", siderealSign: "พฤษภ" },
];
const transit = [{ planet: "เสาร์", siderealSign: "มีน" }];

describe("planet table", () => {
  const answer = [
    "ข้อความ",
    "",
    "### ดาวที่เกี่ยวข้องกับเรื่องนี้",
    "| ดาว | ราศี · ภพ | มาตรฐาน | ทักษา | บทบาทในเรื่องนี้ |",
    "| :--- | :--- | :--- | :--- | :--- |",
    "| พุธ | ตุลย์ · ภพกดุมภะ | ปกติ | มนตรี | ตัวตนคิดเร็ว |",
    "| **เสาร์จร** | กุมภ์ · ภพอริ | ปกติ | ศรีจร | ทับเกตุเดิม |",
    "| ลัคนา | กันย์ | — | — | ตัวตน |",
    "",
    "**สรุป:** จบ",
  ].join("\n");

  it("writes sign, house, standards and ทักษา from the chart; keeps the role", () => {
    const { text, changed } = fixPlanetTable(answer, {
      lagna: "กันย์",
      natal: { rows: natal, taksa: [{ planet: "พุธ", taksa: "กาลกิณี" }] },
      transit: { rows: transit, taksa: [{ planet: "เสาร์", taksa: "เดชจร" }] },
    });
    expect(text).toContain(`| พุธ | ตุลย์ · ภพกดุมภะ | ${standardsText("พุธ", "ตุลย์")} | กาลกิณี | ตัวตนคิดเร็ว |`);
    expect(text).toContain(`| **เสาร์จร** | มีน · ภพปัตนิ | ${standardsText("เสาร์", "มีน")} | เดชจร | ทับเกตุเดิม |`);
    expect(text).toContain("| ลัคนา | กันย์ | — | — | ตัวตน |");
    expect(text).toContain("**สรุป:** จบ");
    expect(changed.length).toBeGreaterThan(0);
  });

  it("leaves an answer with no table alone", () => {
    expect(fixPlanetTable("ไม่มีตาราง", { lagna: "กันย์", natal: { rows: natal, taksa: [] } }).text).toBe("ไม่มีตาราง");
  });
});

describe("denied aspects", () => {
  it("catches a denial of an aspect the birth chart has", () => {
    const issues = findDeniedAspects("ดาวจันทร์ไม่ได้ทำมุมเล็งกับราหูแบบที่เข้าใจ", natal, "กันย์");
    expect(issues).toHaveLength(1);
    expect(issues[0]!.truth).toContain("จันทร์เดิมเล็งราหูเดิมจริง");
    expect(findDeniedAspects("พื้นดวงไม่มีดาวเกตุเล็งลัคนา", natal, "กันย์")).toHaveLength(1);
  });
  it("lets a true denial and a transit denial through", () => {
    expect(findDeniedAspects("พื้นดวงไม่มีดาวเสาร์เล็งลัคนา", natal, "กันย์")).toEqual([]);
    expect(findDeniedAspects("เสาร์จรไม่ได้เล็งลัคนา", natal, "กันย์")).toEqual([]);
  });
});

describe("Pro line", () => {
  const answer = "คำตอบ\n\nสำหรับจังหวะรายเดือนจะมีรายละเอียดในระดับ Pro\n\n**สรุป:** จบ";
  it("keeps it the first time and drops it after", () => {
    expect(dropRepeatedProLine(answer, ["ก่อนหน้าไม่มี"])).toBe(answer);
    expect(dropRepeatedProLine(answer, ["…จะอ่านให้เต็มในระดับ Pro"])).toBe("คำตอบ\n\n**สรุป:** จบ");
  });
});
