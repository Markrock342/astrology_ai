import { describe, expect, it } from "vitest";
import { bangkokDateKey, detectReadingIntent, resolveTransitWindow } from "@/lib/reading-intent";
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
    for (const q of ["ผมเกิดปี 2535 นิสัยเป็นยังไง", "เขาคิดถึงผมบ้างไหม", "จุดแข็งของฉัน", "ปี 2560 เจอเรื่องหนัก"]) {
      expect(detectReadingIntent(q, DEC)).toBe("natal");
    }
  });
});
