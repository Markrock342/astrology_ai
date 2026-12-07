import type { PlanetSignRow } from "@/types/chart";
import { linkTransitToNatal } from "@/lib/transit-to-natal";
import { thaiDayLabel } from "@/lib/day-scan";
import { normalizeSignName, SIGNS } from "@/lib/chart-theme";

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
  /** The 09:00 sample that first found it in the new sign. */
  day: Date;
  /** When it crossed, to a few minutes, between that sample and the one before. */
  at: Date;
  planet: string;
  from: string;
  to: string;
  natalHouse: number;
  natalHouseName: string | null;
  contacts: string[];
  /** The Moon only: when it leaves that sign again. */
  until?: Date;
};

/**
 * A planet turning back (พักร์) or forward again. A forward turn is not
 * called เสริด here: th.wikipedia has เสริด as "เดินเร็วกว่าปกติ", and a
 * planet just out of พักร์ is at its slowest.
 */
export type TransitMotionChange = {
  day: Date;
  planet: string;
  kind: "พักร์" | "เดินหน้า";
  sign: string;
  /** First of the days it stood nearly still (มนท์) before turning, if any. */
  stillFrom: Date | null;
};

export type TransitPeriod = {
  events: TransitIngress[];
  motions: TransitMotionChange[];
  /** Planets already retrograde on the first day, and since when if seen. */
  retroAtStart: Array<{ planet: string; sign: string; since: Date | null }>;
  days: number;
};

const DAY_MS = 86_400_000;
/** Sun and Moon never turn; ราหู and เกตุ always run backward in this method. */
const TURNING_PLANETS = ["อังคาร", "พุธ", "พฤหัสบดี", "ศุกร์", "เสาร์", "มฤตยู"];
/**
 * The classical arithmetic floors every stage, so near a station the daily
 * step flips sign day to day (อังคาร, 31 Dec 2026–13 Jan 2027), and มฤตยู,
 * under an arcminute a day, steps 0 or 1 for weeks. Waiting for one direction
 * to hold five days dated those turns 2 weeks (อังคาร) to a month (มฤตยู)
 * after the Thai almanac (astro.meemodel.com, 2025–2027). A turn is now the
 * day of the extreme, counted once the planet has drawn back this far from it.
 */
const TURN_CONFIRM_DEG = 10 / 60;
/** Days before a turn still within this of the extreme are its มนท์. */
const STILL_DEG = 3 / 60;
/** Look past the end so a turn on the last days can be confirmed (มฤตยู needs ~3 weeks). */
const LOOK_AHEAD_DAYS = 40;
/** Days walked before the period, to know which way each planet was going. */
const PRE_ROLL_DAYS = 45;
/** The Moon changes sign every ~2.5 days: every move is listed up to this span… */
const MOON_MAX_SPAN_DAYS = 10;
/**
 * …and up to two months, only its days in the houses of the question
 * ("เงินเข้าวันไหน" → จันทร์จรเข้ากดุมภะ/ลาภะ), the day-level timing the
 * slow planets cannot give. Past that it is noise.
 */
const MOON_FOCUS_MAX_SPAN_DAYS = 62;
const MAX_WALK_DAYS = 400;
const MAX_LINES = 30;
const SLOW_FIRST = ["เสาร์", "ราหู", "เกตุ", "พฤหัสบดี", "มฤตยู", "อังคาร", "อาทิตย์", "ศุกร์", "พุธ", "จันทร์"];

export function findTransitIngresses(input: {
  start: Date;
  end: Date;
  natalLagna: string | null | undefined;
  natalPlanets: PlanetSignRow[];
  positionsAt: (at: Date) => PlanetSignRow[];
  /** Houses of the question; the Moon is kept there in a longer period. */
  focusHouses?: number[];
}): TransitPeriod {
  const span = Math.min(MAX_WALK_DAYS, Math.max(0, Math.round((input.end.getTime() - input.start.getTime()) / DAY_MS)));
  if (span < 1) return { events: [], motions: [], retroAtStart: [], days: 0 };
  const rowsAt = new Map<number, PlanetSignRow[]>();
  const at = (k: number) => {
    let rows = rowsAt.get(k);
    if (!rows) {
      rows = input.positionsAt(new Date(input.start.getTime() + k * DAY_MS));
      rowsAt.set(k, rows);
    }
    return rows;
  };
  const positionsAt = (day: Date) => at(Math.round((day.getTime() - input.start.getTime()) / DAY_MS));
  const withMoon = span <= MOON_MAX_SPAN_DAYS;
  const focus = new Set(input.focusHouses ?? []);
  const moonInFocus = !withMoon && span <= MOON_FOCUS_MAX_SPAN_DAYS && focus.size > 0;
  const signOf = (rows: PlanetSignRow[]) => new Map(rows.map((r) => [r.planet, r.siderealSign]));
  // Halve the day before the sample until the step is a few minutes (2^9).
  const crossing = (planet: string, from: string, day: Date) => {
    let lo = day.getTime() - DAY_MS;
    let hi = day.getTime();
    for (let i = 0; i < 9; i++) {
      const mid = Math.round((lo + hi) / 2);
      const sign = input.positionsAt(new Date(mid)).find((r) => r.planet === planet)?.siderealSign;
      if (sign === from) lo = mid;
      else hi = mid;
    }
    return new Date(hi);
  };
  let prev = signOf(positionsAt(input.start));
  const events: TransitIngress[] = [];
  for (let k = 1; k <= span; k++) {
    const day = new Date(input.start.getTime() + k * DAY_MS);
    const rows = positionsAt(day);
    const now = signOf(rows);
    const moved = rows.filter((r) => {
      const before = prev.get(r.planet);
      return before && before !== "—" && r.siderealSign !== "—" && before !== r.siderealSign && (withMoon || moonInFocus || r.planet !== "จันทร์");
    });
    if (moved.length) {
      const links = linkTransitToNatal({ natalLagna: input.natalLagna, natalPlanets: input.natalPlanets, transitPlanets: moved });
      for (const link of links) {
        events.push({
          day,
          at: crossing(link.transitPlanet, prev.get(link.transitPlanet)!, day),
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
  // Each Moon stay runs to the day before its next move.
  const moon = events.filter((e) => e.planet === "จันทร์");
  moon.forEach((e, i) => {
    const next = moon[i + 1];
    if (next) e.until = next.at;
  });
  // The last sample can pass the end of the period; its crossings may too.
  const kept = events.filter(
    (e) => e.at.getTime() <= input.end.getTime() && (!moonInFocus || e.planet !== "จันทร์" || focus.has(e.natalHouse)),
  );
  const { motions, retroAtStart } = findMotionChanges({ start: input.start, span, at });
  return { events: kept, motions, retroAtStart, days: span };
}

function longitude(row: PlanetSignRow | undefined): number | null {
  if (!row || row.degreeInSign === undefined) return null;
  const i = (SIGNS as readonly string[]).indexOf(normalizeSignName(row.siderealSign));
  return i < 0 ? null : i * 30 + row.degreeInSign;
}

function findMotionChanges(input: {
  start: Date;
  span: number;
  at: (k: number) => PlanetSignRow[];
}): Pick<TransitPeriod, "motions" | "retroAtStart"> {
  const dayOf = (k: number) => new Date(input.start.getTime() + k * DAY_MS);
  const first = -PRE_ROLL_DAYS;
  const last = input.span + LOOK_AHEAD_DAYS;
  const motions: TransitMotionChange[] = [];
  const retroAtStart: TransitPeriod["retroAtStart"] = [];
  for (const planet of TURNING_PLANETS) {
    // Unwrapped longitude, day by day.
    const series: Array<{ k: number; lon: number }> = [];
    for (let k = first; k <= last; k++) {
      const now = longitude(input.at(k).find((r) => r.planet === planet));
      if (now === null) continue;
      const prev = series.at(-1);
      let lon = now;
      if (prev) {
        let step = now - (((prev.lon % 360) + 360) % 360);
        if (step > 180) step -= 360;
        if (step < -180) step += 360;
        lon = prev.lon + step;
      }
      series.push({ k, lon });
    }
    if (series.length < 2) continue;
    // Zigzag: follow the running extreme; a turn is confirmed when the planet
    // has drawn back TURN_CONFIRM_DEG from it, and is dated at the extreme
    // (its last day, where it stands on a plateau).
    const turns: Array<{ i: number; dir: number }> = [];
    let dir = 0;
    let hi = 0;
    let lo = 0;
    let ext = 0;
    for (let i = 1; i < series.length; i++) {
      const v = series[i]!.lon;
      if (dir === 0) {
        if (v >= series[hi]!.lon) hi = i;
        if (v <= series[lo]!.lon) lo = i;
        if (series[hi]!.lon - v >= TURN_CONFIRM_DEG) {
          if (hi > 0) turns.push({ i: hi, dir: -1 });
          dir = -1;
          ext = lo = i;
        } else if (v - series[lo]!.lon >= TURN_CONFIRM_DEG) {
          if (lo > 0) turns.push({ i: lo, dir: 1 });
          dir = 1;
          ext = hi = i;
        }
        continue;
      }
      if (dir * (v - series[ext]!.lon) >= 0) ext = i;
      else if (dir * (series[ext]!.lon - v) >= TURN_CONFIRM_DEG) {
        turns.push({ i: ext, dir: -dir });
        dir = -dir;
        ext = i;
      }
    }
    const signAt = (k: number) => normalizeSignName(input.at(k).find((r) => r.planet === planet)?.siderealSign ?? "");
    for (const turn of turns) {
      const { k, lon } = series[turn.i]!;
      if (k < 1 || k > input.span) continue;
      let j = turn.i;
      while (j > 0 && Math.abs(series[j - 1]!.lon - lon) <= STILL_DEG) j--;
      motions.push({
        day: dayOf(k),
        planet,
        kind: turn.dir < 0 ? "พักร์" : "เดินหน้า",
        sign: signAt(k),
        stillFrom: k - series[j]!.k >= 2 ? dayOf(Math.max(series[j]!.k, 0)) : null,
      });
    }
    // Direction on day 0: the turn before it, else the one after it, else the trend.
    const before = [...turns].reverse().find((t) => series[t.i]!.k <= 0);
    const after = turns.find((t) => series[t.i]!.k > 0);
    const goingBack = before ? before.dir < 0 : after ? after.dir > 0 : dir < 0;
    if (goingBack) retroAtStart.push({ planet, sign: signAt(0), since: before ? dayOf(series[before.i]!.k) : null });
  }
  motions.sort((a, b) => a.day.getTime() - b.day.getTime());
  return { motions, retroAtStart };
}

export function formatTransitCalendarForPrompt(
  found: TransitPeriod,
  opts: { label: string; focusHouses?: number[] },
): string[] {
  return [...formatIngresses(found, opts), ...formatMotions(found)];
}

function formatMotions(found: TransitPeriod): string[] {
  if (!found.motions.length && !found.retroAtStart.length) {
    return ["- ทิศเดินของดาว: ไม่มีดาวจรดวงใดเริ่มหรือพ้นพักร์ในช่วงนี้ และไม่มีดาวที่กำลังพักร์อยู่"];
  }
  const lines = ["ทิศเดินของดาวจร (พักร์ = เดินถอยหลัง · มนท์ = เดินช้าจนเกือบหยุดนิ่งก่อนกลับทิศ):"];
  for (const r of found.retroAtStart) {
    lines.push(`- ต้นช่วง: ${r.planet}จร กำลังพักร์อยู่ในราศี${r.sign}${r.since ? ` (เริ่มพักร์ ${thaiDayLabel(r.since)})` : ""}`);
  }
  for (const m of found.motions) {
    const still = m.stillFrom ? `มนท์ตั้งแต่ ${thaiDayLabel(m.stillFrom)} แล้ว` : "";
    lines.push(
      `- ${thaiDayLabel(m.day)}: ${m.planet}จร ${still}${m.kind === "พักร์" ? "เริ่มพักร์ (ถอยหลัง)" : "พ้นพักร์ กลับเดินหน้า"} ในราศี${m.sign}`,
    );
  }
  lines.push(...RETROGRADE_DOCTRINE);
  return lines;
}

/**
 * How the Thai texts read these, for when a turn falls in the period. Only
 * what the sources say: th.wikipedia "โหราศาสตร์ไทย" (พักร ทำให้ผลที่จะได้
 * ล่าช้า ไม่เป็นผล), hippohoro.blogspot.com "ตอน วิกลคติ" (ไม่ต่อเนื่อง ไม่
 * เด็ดขาด, มนท์ เชื่องช้า หน่วงถ่วง, พักร ทำให้ดาวมีกำลังมาก, read with the
 * Sun; พุธ วิกลคติ → การติดต่อสื่อสาร), bangkokbiznews "เมื่อเสาร์โคจรวิปริต"
 * (the turning point is the key point of a prediction). Fetched Dec 2026.
 */
const RETROGRADE_DOCTRINE = [
  "หลักตีความทิศเดินตามตำราไทย (ใช้เมื่ออ้างดาวพักร์หรือมนท์ข้างบน):",
  "- ดาวพักร์: ผลตามความหมายของดาวนั้นมาช้า ไม่ต่อเนื่อง ไม่เด็ดขาด ไม่แน่นอน แต่ตำราถือว่าดาวพักร์มีกำลังมาก จึงเป็นเรื่องที่รู้สึกชัด ไม่ใช่ร้ายเสมอไป ดีร้ายยังขึ้นกับดาวนั้นและเรือนที่ครองในพื้นดวง",
  "- ดาวมนท์ (ก่อนกลับทิศ): ผลเชื่องช้า หน่วงถ่วง ไม่ทันการ เรื่องที่รออาจยังไม่คืบ",
  "- วันที่ดาวหยุดแล้วกลับทิศ (วิกลคติ) ตำราถือเป็นจุดสำคัญของการพยากรณ์ ให้ใช้วันนั้นเป็นหมุดเวลา",
  "- ตัวอย่างจากตำรา: พุธพักร์หรือมนท์ เรื่องติดต่อสื่อสารและเอกสารอาจไม่ดีเท่าที่ควร",
];

/** Bangkok clock, to five minutes: the method is not finer than that. */
function clock(at: Date): string {
  const b = new Date(Math.round(at.getTime() / 300_000) * 300_000 + 7 * 3_600_000);
  return `${String(b.getUTCHours()).padStart(2, "0")}:${String(b.getUTCMinutes()).padStart(2, "0")}`;
}

function formatIngresses(
  found: TransitPeriod,
  opts: { label: string; focusHouses?: number[] },
): string[] {
  const focus = new Set(opts.focusHouses ?? []);
  const head =
    `[transit_calendar] ระบบเดินดาวจรทีละวันตลอดช่วง ${opts.label} (${found.days} วัน ไล่ทุกวันแล้วหาเวลาย้ายราศีเป็นนาที เวลาไทย) ` +
    "วันที่ดาวจรย้ายราศีมีดังนี้ วันอื่นที่ไม่อยู่ในรายการดาวอยู่ราศีเดิมต่อเนื่อง" +
    (found.days > MOON_MAX_SPAN_DAYS && found.events.some((e) => e.planet === "จันทร์")
      ? " (จันทร์จรย้ายทุก 2–3 วัน จึงแสดงเฉพาะวันที่เข้าภพของเรื่องที่ถาม):"
      : ":");
  if (!found.events.length) {
    return [head, "- ไม่มีดาวจรดวงใดย้ายราศีในช่วงนี้ (ช่วงยาวเกิน 10 วันนับจันทร์เฉพาะวันที่เข้าภพของเรื่องที่ถาม) ตำแหน่งตาม [transit] ใช้ได้ทั้งช่วง"];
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
    const stay = e.until ? ` (อยู่ถึง ${thaiDayLabel(e.until)} ราว ${clock(e.until)} น.)` : "";
    lines.push(`- ${thaiDayLabel(e.at)} ราว ${clock(e.at)} น.: ${e.planet}จร ย้าย ${e.from} → ${e.to}${stay}${where}${contacts}`);
  }
  if (events.length < found.events.length) {
    lines.push(`- (ตัดดาวเร็วออก ${found.events.length - events.length} รายการ เพราะช่วงยาว)`);
  }
  return lines;
}
