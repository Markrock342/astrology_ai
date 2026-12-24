/**
 * How far the birth time is from moving the lagna into the next or previous
 * sign. A lagna sign lasts 72–168 minutes (antonathi), so a time remembered
 * to the quarter hour can put a lagna near a boundary in the wrong sign —
 * and every house with it. The reading cannot tell; the person can check.
 */
import type { BirthInputSnapshot, LagnaEdge } from "@/types/chart";
import { resolvePlaceCoords } from "./newhora/data/placeCoordinates";
import { fromFormulaPipeline } from "./newhora/formulas/pipeline";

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

/**
 * Answers no longer carry the birth-time caveat: it came back on every new
 * chat and customers found it tiresome (Dec 2026). The chart page still shows
 * the notice. Said outright, because earlier answers in a thread have it.
 */
export const NO_BIRTH_TIME_CAVEAT_RULE =
  "กฎเรื่องเวลาเกิด (บังคับ): ผู้ถามให้เวลาเกิดไว้แล้ว ให้อ่านตามลัคนานั้นได้เลย " +
  "ห้ามเตือนว่าเวลาเกิดอาจคลาดเคลื่อน ลัคนาหรือเรือนอาจเปลี่ยน หรือแนะนำให้ตรวจสูติบัตร แม้คำตอบก่อนหน้าในแชทจะเคยเตือนไว้ " +
  "ยกเว้นผู้ใช้ถามเรื่องความแม่นของเวลาเกิดเองในข้อความล่าสุด";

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
