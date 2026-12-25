import { describe, expect, it } from "vitest";
import { bangkokDateKey, detectReadingIntent, resolveTransitWindow } from "@/lib/reading-intent";
import { findWrongTaksaClaims } from "@/lib/answer-facts";
import { computeTaksaForPeriod, computeTaksaTwoLayers, formatTaksaTwoStepForPrompt, transitRoleSlots } from "@/lib/taksa-two-step";
import { planReading } from "@/lib/reading-plan";

const DEC = new Date("2026-12-23T11:00:00+07:00");
const JUN = new Date("2026-06-10T11:00:00+07:00");
const span = (q: string, now = DEC) => {
  const w = resolveTransitWindow(q, now);
  return [w.intent, bangkokDateKey(w.start), bangkokDateKey(w.end)];
};

describe("a period with its end named", () => {
  it.each([
    ["ดูดวงสุขภาพจากวันนี้ถึงสิ้นปี 2569", "2026-12-23", "2026-12-31"],
    ["ดวงการเงินถึงสิ้นปี", "2026-12-23", "2026-12-31"],
    ["ช่วงนี้ถึงปลายปีเป็นยังไง", "2026-12-23", "2026-12-31"],
    ["ตั้งแต่วันนี้ถึงสิ้นเดือน", "2026-12-23", "2026-12-31"],
    ["จากนี้ถึงเดือนมีนาคม", "2026-12-23", "2027-03-31"],
    ["วันนี้ถึง 31 ธันวาคม 2569", "2026-12-23", "2026-12-31"],
    ["วันนี้ถึง 15 มกราคม", "2026-12-23", "2027-01-15"],
    ["ตั้งแต่ 1 มกราคม ถึง 31 มีนาคม 2570", "2027-01-01", "2027-03-31"],
    ["วันที่ 5 ถึง 10 มกราคม 2570", "2027-01-05", "2027-01-10"],
    ["วันนี้ถึงสิ้นปีหน้า", "2026-12-23", "2027-12-31"],
    ["วันนี้ถึงสัปดาห์หน้า", "2026-12-23", "2027-01-03"],
    ["ต้นปีหน้าการงาน", "2027-01-01", "2027-03-31"],
    ["ปลายปีหน้า", "2027-10-01", "2027-12-31"],
    ["ดวงปี 2570", "2027-01-01", "2027-12-31"],
    ["ปีหน้าเป็นยังไง", "2027-01-01", "2027-12-31"],
    ["ปีนี้การเงินเป็นยังไง", "2026-12-23", "2026-12-31"],
    ["ปี 2027 ดวงเป็นยังไง", "2027-01-01", "2027-12-31"],
    ["ปี 70 ดวงเป็นยังไง", "2027-01-01", "2027-12-31"],
    ["หลังปีใหม่การงานเป็นยังไง", "2027-01-01", "2027-01-31"],
    ["ช่วงปีใหม่เดินทางดีไหม", "2026-12-29", "2027-01-04"],
    ["เดือนธันวาคมปีหน้า", "2027-12-01", "2027-12-31"],
    ["มกราคม 2571", "2028-01-01", "2028-01-31"],
    ["ม.ค. 2570 งานเป็นยังไง", "2027-01-01", "2027-01-31"],
    ["ช่วง ม.ค.-มี.ค. 2570", "2027-01-01", "2027-03-31"],
    ["เดือน 1 ถึงเดือน 3 ปีหน้า", "2027-01-01", "2027-03-31"],
    ["10-15 มกราคม 2570", "2027-01-10", "2027-01-15"],
    ["ช่วง 5-9 ม.ค. 70", "2027-01-05", "2027-01-09"],
    ["ต้นเดือนหน้า", "2027-01-01", "2027-01-10"],
    ["ไตรมาสแรกปีหน้า", "2027-01-01", "2027-03-31"],
    ["ภายในปีหน้า", "2026-12-23", "2027-12-31"],
    ["วันนี้ถึงวันอาทิตย์", "2026-12-23", "2026-12-27"],
    ["วันศุกร์นี้", "2026-12-25", "2026-12-25"],
    ["เสาร์อาทิตย์นี้", "2026-12-26", "2026-12-27"],
    ["สงกรานต์ปีหน้า", "2027-04-12", "2027-04-16"],
    ["ตั้งแต่ต้นปีถึงตอนนี้", "2026-01-01", "2026-12-23"],
    ["ปีที่แล้วเจออะไรมา", "2025-01-01", "2025-12-31"],
  ])("%s", (q, from, to) => {
    expect(span(q)).toEqual(["transit", from, to]);
  });

  it("covers the months between, with a chart at each end", () => {
    const w = resolveTransitWindow("ดูดวงสุขภาพจากวันนี้ถึงสิ้นปี 2569", JUN);
    expect(bangkokDateKey(w.start)).toBe("2026-06-10");
    expect(bangkokDateKey(w.horizonAt!)).toBe("2026-12-31");
    expect(w.label).toContain("31 ธ.ค. 2569");
  });

  it("is read as a period, not as one day checked", () => {
    const plan = planReading({ question: "ดวงงานวันนี้ถึง 31 ธันวาคม 2569", now: DEC });
    expect(plan.basis).toBe("transit");
    expect(plan.checkDay).toBeNull();
  });

  it("leaves other questions alone", () => {
    expect(span("ช่วงนี้เป็นยังไง")).toEqual(["transit", "2026-12-23", "2026-12-23"]);
    expect(span("31 ธันวาคม 2569 ดีไหม")).toEqual(["transit", "2026-12-31", "2026-12-31"]);
    expect(span("เขาคิดถึงเดือนหน้าไหม")).toEqual(["transit", "2027-01-01", "2027-01-31"]);
    for (const q of ["ผมเกิดปี 2535 นิสัยเป็นยังไง", "เขาคิดถึงผมบ้างไหม", "จุดแข็งของฉัน", "ปี 2560 เจอเรื่องหนัก", "ทำงานวันจันทร์ถึงวันศุกร์ เหนื่อยมาก", "แฟนเก่าเลิกไปเดือนที่แล้ว เขาคิดยังไงกับผม", "สวัสดีปีใหม่ครับ", "ผมอายุ 70 ปี สุขภาพเป็นยังไง"]) {
      expect(detectReadingIntent(q, DEC)).toBe("natal");
    }
  });

  it("reads the days ahead when the past is only background", () => {
    expect(span("เลิกกันปีที่แล้ว จะกลับมาไหม")).toEqual(["transit", "2026-12-23", "2026-12-23"]);
  });

  it("walks the years for a question years long", () => {
    expect(planReading({ question: "5 ปีข้างหน้าเป็นยังไง", now: DEC }).basis).toBe("timeline");
  });
});

describe("ทักษาจร across a birthday", () => {
  const birth = { country: "ไทย", province: "กรุงเทพมหานคร", district: "พระนคร", day: 14, month: 5, year: 1990, time: "10:00" };
  const at = (d: string) => new Date(`${d}T09:00:00+07:00`);
  const year = computeTaksaForPeriod(birth, at("2027-01-01"), at("2027-12-31"));

  it("gives both age years, and matches each year worked out alone", () => {
    const later = computeTaksaTwoLayers(birth, at("2027-08-01"));
    expect(year.next?.yearStart).toEqual({ year: 2027, month: 5, day: 14 });
    expect(year.rows.map((r) => r.transitNext)).toEqual(later.rows.map((r) => r.transit));
    expect(formatTaksaTwoStepForPrompt(year)).toContain("ช่วงที่ถามข้ามวันเกิด");
    expect(computeTaksaForPeriod(birth, at("2027-01-01"), at("2027-03-31")).next).toBeUndefined();
  });

  it("accepts either year's role in an answer, and no other", () => {
    const row = year.rows.find((r) => r.transit && r.transitNext && r.transit !== r.transitNext)!;
    const slots = transitRoleSlots(year);
    expect(findWrongTaksaClaims(`${row.planet}เป็น${row.transit} แล้ว${row.planet}เป็น${row.transitNext}`, slots)).toEqual([]);
    const wrong = ["ศรีจร", "เดชจร", "กาลกิณีจร"].find((r) => r !== row.transit && r !== row.transitNext)!;
    expect(findWrongTaksaClaims(`${row.planet}เป็น${wrong}`, slots)).toHaveLength(1);
  });
});
