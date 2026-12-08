/**
 * How far the birth time is from moving the lagna into the next or previous
 * sign. A lagna sign lasts 72–168 minutes (antonathi), so a time remembered
 * to the quarter hour can put a lagna near a boundary in the wrong sign —
 * and every house with it. The reading cannot tell; the person can check.
 */
import type { BirthInputSnapshot, LagnaEdge } from "@/types/chart";
import { resolvePlaceCoords } from "./newhora/data/placeCoordinates";
import { fromFormulaPipeline } from "./newhora/formulas/pipeline";
import { LAGNA_EDGE_WARN_MINUTES, nearLagnaEdge } from "@/lib/lagna-edge-notice";

/** Searched this far each way; past it the lagna is not near an edge. */
export const LAGNA_EDGE_SEARCH_MINUTES = 60;
// The engine spells กุมภ without the mark in places; compare by the sign.
const same = (a: string, b: string) => a.replace("์", "") === b.replace("์", "");

function shifted(input: BirthInputSnapshot, minutes: number): BirthInputSnapshot | null {
  const m = /^(\d{1,2}):(\d{2})/.exec(input.time ?? "");
  if (!m) return null;
  const t = new Date(Date.UTC(input.year, input.month - 1, input.day, Number(m[1]), Number(m[2]) + minutes));
  return {
    ...input,
    year: t.getUTCFullYear(),
    month: t.getUTCMonth() + 1,
    day: t.getUTCDate(),
    time: `${String(t.getUTCHours()).padStart(2, "0")}:${String(t.getUTCMinutes()).padStart(2, "0")}`,
  };
}

/**
 * Minutes earlier and later at which the local engine's lagna changes sign,
 * and to what. Steps of 5 minutes, then halving to the minute. A side with
 * no change within the search window is null.
 */
export function computeLagnaEdge(input: BirthInputSnapshot): LagnaEdge | null {
  if (!shifted(input, 0)) return null;
  const place = resolvePlaceCoords(input.country, input.province, input.district, input);
  const signAt = (minutes: number) => {
    const at = shifted(input, minutes)!;
    return fromFormulaPipeline(at, place).lagna;
  };
  let base: string;
  try {
    base = signAt(0);
  } catch {
    return null;
  }
  const side = (dir: 1 | -1) => {
    let inside = 0;
    for (let k = 5; k <= LAGNA_EDGE_SEARCH_MINUTES; k += 5) {
      if (same(signAt(dir * k), base)) {
        inside = k;
        continue;
      }
      // The first minute past `inside` with another sign.
      let lo = inside, hi = k;
      while (hi - lo > 1) {
        const mid = (lo + hi) >> 1;
        if (same(signAt(dir * mid), base)) lo = mid;
        else hi = mid;
      }
      return { minutes: hi, sign: signAt(dir * hi) };
    }
    return null;
  };
  const earlier = side(-1);
  const later = side(1);
  return {
    lagna: base,
    earlierMinutes: earlier?.minutes ?? null,
    earlierSign: earlier?.sign ?? null,
    laterMinutes: later?.minutes ?? null,
    laterSign: later?.sign ?? null,
  };
}

/** For the system prompt: what hangs on the birth time, and how to say it. */
export function lagnaEdgeRule(edge: LagnaEdge | null | undefined): string | null {
  const near = nearLagnaEdge(edge);
  if (!near || !edge) return null;
  const parts = [
    edge.earlierMinutes != null && edge.earlierMinutes <= LAGNA_EDGE_WARN_MINUTES
      ? `ถ้าเวลาเกิดเร็วกว่าที่กรอก ${edge.earlierMinutes} นาที ลัคนาจะเป็นราศี${edge.earlierSign}`
      : null,
    edge.laterMinutes != null && edge.laterMinutes <= LAGNA_EDGE_WARN_MINUTES
      ? `ถ้าช้ากว่า ${edge.laterMinutes} นาที ลัคนาจะเป็นราศี${edge.laterSign}`
      : null,
  ].filter(Boolean);
  return (
    `กฎลัคนาใกล้รอยต่อราศี: ลัคนาของผู้ถามคือราศี${edge.lagna} แต่อยู่ใกล้รอยต่อ — ${parts.join(" และ ")} ` +
    "ทุกภพ เรือน และเจ้าเรือนจะเปลี่ยนตามลัคนา ให้อ่านตามลัคนา" + edge.lagna + "ตามปกติ " +
    "แต่ในคำตอบแรกของบทสนทนา (หรือเมื่อคำตอบอาศัยภพหรือเรือนเป็นหลัก) ให้บอกสั้น ๆ หนึ่งประโยคว่าข้อที่อ่านจากภพและเรือนขึ้นกับความแม่นของเวลาเกิด " +
    "และแนะนำให้ตรวจเวลาเกิดจากสูติบัตร ส่วนที่อ่านจากดาวในราศี มาตรฐานดาว มุมระหว่างดาว และทักษา ไม่ได้รับผลจากเรื่องนี้ ไม่ต้องเตือนซ้ำทุกคำตอบ"
  );
}

/**
 * The edge for a stored chart, or null when the chart's own lagna (myhora's,
 * when scraped) is not the sign the local engine finds — the notice would
 * name a lagna the chart does not show.
 */
export function lagnaEdgeForChart(chart: { input: BirthInputSnapshot; chart?: { lagna?: string }; meta?: { lagna?: string } }): LagnaEdge | null {
  const shown = chart.chart?.lagna ?? chart.meta?.lagna;
  const edge = computeLagnaEdge(chart.input);
  return edge && shown && same(edge.lagna, shown) ? edge : null;
}
