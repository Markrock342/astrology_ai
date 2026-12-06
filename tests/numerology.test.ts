import { describe, expect, it } from "vitest";
import { slotsForWeekday } from "@/lib/taksa";
import { analyzeName, analyzeNumber, buildNumerologyPrompt, extractNames, extractNumbers, pairInfo } from "@/lib/numerology";

const sunday = slotsForWeekday("อาทิตย์").map((s) => ({ taksa: s.taksa, planetNum: s.planetNum }));

describe("numbers", () => {
  it("sums digits and reads every adjacent pair", () => {
    const a = analyzeNumber("081-456-7890", 6);
    expect(a.digits).toBe("0814567890");
    expect(a.sum).toBe(48);
    expect(a.sumPair?.label).toContain("ไหวพริบ");
    expect(a.pairs.map((p) => p.pair)).toEqual(["08", "81", "14", "45", "56", "67", "78", "89", "90"]);
    expect(a.kalakiniDigits).toEqual(["6"]);
  });
  it("treats a pair the same either way round", () => {
    expect(pairInfo("5", "1")).toEqual(pairInfo("1", "5"));
    expect(pairInfo("0", "6")).toEqual(pairInfo("6", "0"));
  });
  it("finds numbers only when the question is about one, never a year", () => {
    expect(extractNumbers("เบอร์ 089-123-4567 ดีไหม ปี 2570")).toEqual(["0891234567"]);
    expect(extractNumbers("ทะเบียนรถ ๑กข ๔๕๖๙")).toEqual(["4569"]);
    expect(extractNumbers("ปี 2570 งานจะดีไหม")).toEqual([]);
  });
});

describe("names", () => {
  it("groups letters by ทักษา for the birth day", () => {
    // Sunday: บริวาร อาทิตย์ … กาลกิณี ศุกร์ (ศ ษ ส ห ฬ ฮ).
    const a = analyzeName("สมชาย", sunday);
    expect(a.kalakiniLetters).toEqual(["ส"]);
    expect(a.firstLetter).toMatchObject({ char: "ส", role: "กาลกิณี" });
    expect(a.sum).toBe(7 + 5 + 2 + 1 + 8);
  });
  it("pulls the name and surname out of the question", () => {
    expect(extractNames("ดูดวงชื่อสมชาย นามสกุลใจดี หน่อยครับ")).toEqual([
      { kind: "ชื่อ", name: "สมชาย" },
      { kind: "นามสกุล", name: "ใจดี" },
    ]);
    expect(extractNames("ชื่อผมคือกมลดีไหม")).toEqual([{ kind: "ชื่อ", name: "กมล" }]);
    expect(extractNames("ปีนี้ชื่อเสียงจะดีไหม")).toEqual([]);
  });
  it("builds a block only when there is something to compute", () => {
    expect(buildNumerologyPrompt("งานปีหน้าเป็นยังไง", sunday, "อาทิตย์")).toBeNull();
    const text = buildNumerologyPrompt("ชื่อสมชายดีไหม เบอร์ 0891234567 ด้วย", sunday, "อาทิตย์")!;
    expect(text).toContain("[numerology]");
    expect(text).toContain("ดาวกาลกิณี = ศุกร์");
    expect(text).toContain('ชื่อ "สมชาย"');
    expect(text).toContain("เลข 0891234567: ผลรวม 45 (คู่ปราชญ์");
  });
});
