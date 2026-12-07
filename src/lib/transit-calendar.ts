import type { PlanetSignRow } from "@/types/chart";
import { linkTransitToNatal } from "@/lib/transit-to-natal";
import { thaiDayLabel } from "@/lib/day-scan";

/**
 * The days a transit planet changes sign inside the asked period, walked one
 * day at a time with the local engine.
 *
 * Why: a month's reading was given the chart at its start and end only, so
 * "เงินเข้าวันไหน" got "ข้อมูลรอบนี้ไม่ได้คำนวณรายวัน… จะไม่เดาวัน" (Dec 2026)
 * while the engine can compute any day. The sign changes are the dates a
 * period actually turns on; each comes with where it lands in this chart.
 */

export type TransitIngress = {
  day: Date;
  planet: string;
  from: string;
  to: string;
  natalHouse: number;
  natalHouseName: string | null;
  contacts: string[];
};

const DAY_MS = 86_400_000;
/** The Moon changes sign every ~2.5 days; past this span it is only noise. */
const MOON_MAX_SPAN_DAYS = 10;
const MAX_WALK_DAYS = 400;
const MAX_LINES = 30;
const SLOW_FIRST = ["เสาร์", "ราหู", "เกตุ", "พฤหัสบดี", "มฤตยู", "อังคาร", "อาทิตย์", "ศุกร์", "พุธ", "จันทร์"];

export function findTransitIngresses(input: {
  start: Date;
  end: Date;
  natalLagna: string | null | undefined;
  natalPlanets: PlanetSignRow[];
  positionsAt: (at: Date) => PlanetSignRow[];
}): { events: TransitIngress[]; days: number } {
  const span = Math.min(MAX_WALK_DAYS, Math.max(0, Math.round((input.end.getTime() - input.start.getTime()) / DAY_MS)));
  if (span < 1) return { events: [], days: 0 };
  const withMoon = span <= MOON_MAX_SPAN_DAYS;
  const signOf = (rows: PlanetSignRow[]) => new Map(rows.map((r) => [r.planet, r.siderealSign]));
  let prev = signOf(input.positionsAt(input.start));
  const events: TransitIngress[] = [];
  for (let k = 1; k <= span; k++) {
    const day = new Date(input.start.getTime() + k * DAY_MS);
    const rows = input.positionsAt(day);
    const now = signOf(rows);
    const moved = rows.filter((r) => {
      const before = prev.get(r.planet);
      return before && before !== "—" && r.siderealSign !== "—" && before !== r.siderealSign && (withMoon || r.planet !== "จันทร์");
    });
    if (moved.length) {
      const links = linkTransitToNatal({ natalLagna: input.natalLagna, natalPlanets: input.natalPlanets, transitPlanets: moved });
      for (const link of links) {
        events.push({
          day,
          planet: link.transitPlanet,
          from: prev.get(link.transitPlanet)!,
          to: link.transitSign,
          natalHouse: link.natalHouse,
          natalHouseName: link.natalHouseName,
          // กุม and เล็ง only: with ตรีโกณ/จตุโกณ every line named seven natal bodies.
          contacts: link.contacts.filter((c) => c.kind === "กุม" || c.kind === "เล็ง").map((c) => `${c.kind}${c.natalBody === "ลัคนา" ? "ลัคนาเดิม" : `${c.natalBody}เดิม`}`),
        });
      }
    }
    prev = now;
  }
  return { events, days: span };
}

export function formatTransitCalendarForPrompt(
  found: { events: TransitIngress[]; days: number },
  opts: { label: string; focusHouses?: number[] },
): string[] {
  const focus = new Set(opts.focusHouses ?? []);
  const head =
    `[transit_calendar] ระบบเดินดาวจรทีละวันตลอดช่วง ${opts.label} (${found.days} วัน คำนวณ 09:00 น. ทุกวัน) ` +
    "วันที่ดาวจรย้ายราศีมีดังนี้ วันอื่นที่ไม่อยู่ในรายการดาวอยู่ราศีเดิมต่อเนื่อง:";
  if (!found.events.length) {
    return [head, "- ไม่มีดาวจรดวงใดย้ายราศีในช่วงนี้ (ไม่นับจันทร์ถ้าช่วงยาวเกิน 10 วัน) ตำแหน่งตาม [transit] ใช้ได้ทั้งช่วง"];
  }
  // A long window can hold dozens of moves; keep the slow and the asked-about ones.
  let events = found.events;
  if (events.length > MAX_LINES) {
    const rank = (e: TransitIngress) => (focus.has(e.natalHouse) ? 0 : 1) * 100 + SLOW_FIRST.indexOf(e.planet);
    const keep = new Set([...events].sort((a, b) => rank(a) - rank(b)).slice(0, MAX_LINES));
    events = events.filter((e) => keep.has(e));
  }
  const lines = [head];
  for (const e of events) {
    const where = e.natalHouseName ? ` เข้าภพ${e.natalHouseName}ของพื้นดวง${focus.has(e.natalHouse) ? " (ภพของเรื่องที่ถาม)" : ""}` : "";
    const contacts = e.contacts.length ? ` · ${e.contacts.join(" · ")}` : "";
    lines.push(`- ${thaiDayLabel(e.day)}: ${e.planet}จร ย้าย ${e.from} → ${e.to}${where}${contacts}`);
  }
  if (events.length < found.events.length) {
    lines.push(`- (ตัดดาวเร็วออก ${found.events.length - events.length} รายการ เพราะช่วงยาว)`);
  }
  return lines;
}
