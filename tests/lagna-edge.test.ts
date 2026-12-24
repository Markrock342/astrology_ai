import { describe, expect, it } from "vitest";
import { computeLagnaEdge, lagnaEdgeForChart, NO_BIRTH_TIME_CAVEAT_RULE } from "@/server/horoscope/engine/lagna-edge";
import { computeNatalChartFormula } from "@/server/horoscope/engine/compute-chart";
import { lagnaEdgeNotice, nearLagnaEdge } from "@/lib/lagna-edge-notice";

const bangkok = { country: "ไทย", province: "กรุงเทพมหานคร", district: "พระนคร", day: 7, month: 12, year: 2026 };
const lagnaAt = (time: string) => computeNatalChartFormula({ ...bangkok, time }).chart!.lagna;

describe("lagna near a sign boundary", () => {
  it("finds the minute the lagna changes sign, as the chart does", () => {
    const edge = computeLagnaEdge({ ...bangkok, time: "07:24" })!;
    expect(edge.lagna).toBe("พิจิก");
    expect(edge.laterMinutes).toBe(10);
    expect(edge.laterSign).toBe("ธนู");
    expect(lagnaAt("07:33")).toBe("พิจิก");
    expect(lagnaAt("07:34")).toBe("ธนู");
  });

  it("crosses midnight into the previous day", () => {
    const edge = computeLagnaEdge({ ...bangkok, time: "00:03" })!;
    expect(edge.earlierSign).toBe("สิงห์");
    const d = edge.earlierMinutes!;
    const t = new Date(Date.UTC(2026, 11, 7, 0, 3 - d));
    const prev = computeNatalChartFormula({ ...bangkok, day: t.getUTCDate(), month: t.getUTCMonth() + 1, time: `${String(t.getUTCHours()).padStart(2, "0")}:${String(t.getUTCMinutes()).padStart(2, "0")}` });
    expect(prev.chart!.lagna).toBe("สิงห์");
  });

  it("tells the person on the chart page only when the edge is close", () => {
    const near = computeLagnaEdge({ ...bangkok, time: "07:24" });
    expect(nearLagnaEdge(near)).toEqual({ minutes: 10, sign: "ธนู", earlier: false });
    expect(lagnaEdgeNotice(near)).toContain("ช้ากว่าที่กรอกไว้ 10 นาที ลัคนาจะเป็นราศีธนู");
    const far = computeLagnaEdge({ ...bangkok, time: "09:00" }); // 34 minutes from มกร
    expect(far?.laterMinutes).toBe(34);
    expect(lagnaEdgeNotice(far)).toBeNull();
  });

  it("keeps the birth-time caveat out of answers", () => {
    expect(NO_BIRTH_TIME_CAVEAT_RULE).toContain("ห้ามเตือนว่าเวลาเกิดอาจคลาดเคลื่อน");
  });

  it("stays quiet when the chart shows another lagna than the engine finds", () => {
    const chart = computeNatalChartFormula({ ...bangkok, time: "07:24" });
    expect(lagnaEdgeForChart(chart)?.lagna).toBe("พิจิก");
    expect(lagnaEdgeForChart({ ...chart, chart: { ...chart.chart!, lagna: "ธนู" } })).toBeNull();
  });
});
