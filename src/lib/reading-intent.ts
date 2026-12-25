import { DISPLAY_TIMEZONE } from "@/config/constants";
import { formatTransitDateLabel } from "@/lib/transit-label";
import { questionTopics } from "@/lib/question-topics";

export type ReadingIntent = "natal" | "transit";

export type TransitWindow = {
  intent: ReadingIntent;
  start: Date;
  end: Date;
  /** Chart used for the wheel + primary [transit] block. */
  sampleAt: Date;
  /** Second chart when the question is a range (e.g. 3 months). */
  horizonAt: Date | null;
  label: string;
};

const TH_MONTH_NAMES = "มกรา|กุมภา|มีนา|เมษา|พฤษภา|มิถุนา|กรกฎา|สิงหา|กันยา|ตุลา|พฤศจิกา|ธันวา";
/** "ตุลานี้", "เดือนตุลาคม" — a month named without a day number. */
const MONTH_NAME = new RegExp(`(?<![\\d๐-๙]\\s{0,2})(?:เดือน)?(${TH_MONTH_NAMES})(?:คม|ยน|พันธ์)?`);
const TRANSIT_HINT =
  /สิ้นเดือน|ทั้งเดือน|มกรา|กุมภา|มีนา|เมษา|พฤษภา|มิถุนา|กรกฎา|สิงหา|กันยา|ตุลา|พฤศจิกา|ธันวา|ดวงจร|วันจร|ช่วงนี้|ตอนนี้|วันนี้|พรุ่งนี้|เดือนนี้|เดือนหน้า|สัปดาห์|อาทิตย์(?:นี้|หน้า)|ปีนี้|ปีหน้า|อนาคต|อีก\s*\d+\s*เดือน|ช่วง\s*\d+\s*เดือน|[3๓]\s*เดือน|สามเดือน|จะ(?:เป็น|ได้|มี|ไป|เจอ)|เมื่อ(?:ไหร่|ไร)|จังหวะ/;

export const FUTURE_DATE_PROMPT_TRIGGERS = [
  "explicit_date",
  "tomorrow",
  "day_after_tomorrow",
  "week_current",
  "week_next",
  "month_current",
  "month_next",
  "year_current",
  "year_next",
  "relative_period",
  "when",
  "future",
  "future_outcome",
  "current_period",
] as const;

export type FutureDatePromptTrigger =
  (typeof FUTURE_DATE_PROMPT_TRIGGERS)[number];

export const FUTURE_DATE_PROMPT_TRIGGER_LABELS: Record<
  FutureDatePromptTrigger,
  string
> = {
  explicit_date: "ระบุวันที่ตรงๆ",
  tomorrow: "พรุ่งนี้",
  day_after_tomorrow: "มะรืน",
  week_current: "สัปดาห์นี้",
  week_next: "สัปดาห์หน้า",
  month_current: "เดือนนี้",
  month_next: "เดือนหน้า",
  year_current: "ปีนี้",
  year_next: "ปีหน้า",
  relative_period: "ช่วงเวลา / อีก N วันเดือนปี",
  when: "เมื่อไหร่ / เมื่อไร",
  future: "อนาคต",
  future_outcome: "จะได้ / จะมี / มีโอกาส",
  current_period: "ช่วงนี้ / ตอนนี้ ขณะที่เลือกวันจรไว้แล้ว",
};

/** "ช่วงนี้ / ตอนนี้ / วันนี้" — only ambiguous once another วันจร is already picked. */
export const CURRENT_PERIOD_PATTERN = /ช่วงนี้|ตอนนี้|วันนี้|ระยะนี้/;

const THAI_NUMBER_WORDS: Record<string, number> = {
  หนึ่ง: 1,
  สอง: 2,
  สาม: 3,
  สี่: 4,
  ห้า: 5,
  หก: 6,
  เจ็ด: 7,
  แปด: 8,
  เก้า: 9,
  สิบ: 10,
};
const COUNT_SRC = "(\\d+|[๐-๙]+|หนึ่ง|สอง|สาม|สี่|ห้า|หก|เจ็ด|แปด|เก้า|สิบ)";
const UNIT_SRC = "(วัน|สัปดาห์|เดือน|ปี)";
/** "อีก 2 วัน", "ช่วง 3 เดือน", "ภายใน 5 วัน" */
const RELATIVE_PREFIX = new RegExp(`(อีก|ช่วง|ภายใน)\\s*${COUNT_SRC}\\s*${UNIT_SRC}`);
/** "สองวันข้างหน้า", "2 วันถัดไป", "3 สัปดาห์ต่อจากนี้" — no "อีก" needed. */
const RELATIVE_SUFFIX = new RegExp(
  `${COUNT_SRC}\\s*${UNIT_SRC}\\s*(ข้างหน้า|ถัดไป|ต่อจากนี้|ต่อไป|นับจากนี้)`,
);

function parseCount(raw: string): number {
  const word = THAI_NUMBER_WORDS[raw];
  if (word) return word;
  return Number(raw.replace(/[๐-๙]/g, (d) => String("๐๑๒๓๔๕๖๗๘๙".indexOf(d))));
}

export type RelativeSpan = {
  count: number;
  unit: "day" | "week" | "month" | "year";
  /** "ช่วง/ภายใน N" is a window from today; the rest point at one day. */
  range: boolean;
  phrase: string;
};

const UNIT_BY_WORD: Record<string, RelativeSpan["unit"]> = {
  วัน: "day",
  สัปดาห์: "week",
  เดือน: "month",
  ปี: "year",
};

/** "อีก N วัน" / "N วันข้างหน้า" → how far ahead the user is asking about. */
export function parseRelativeSpan(question: string): RelativeSpan | null {
  const prefix = question.match(RELATIVE_PREFIX);
  if (prefix) {
    const count = parseCount(prefix[2]!);
    if (!Number.isFinite(count) || count <= 0) return null;
    return {
      count,
      unit: UNIT_BY_WORD[prefix[3]!]!,
      range: prefix[1] === "ช่วง" || prefix[1] === "ภายใน",
      phrase: prefix[0],
    };
  }
  const suffix = question.match(RELATIVE_SUFFIX);
  if (suffix) {
    const count = parseCount(suffix[1]!);
    if (!Number.isFinite(count) || count <= 0) return null;
    return {
      count,
      unit: UNIT_BY_WORD[suffix[2]!]!,
      range: false,
      phrase: suffix[0],
    };
  }
  return null;
}

/** Ordered from most specific to broadest so one prompt produces one safe tag. */
/**
 * Client's keyword table (Sep 2026). Everything is measured in DAYS from
 * today, which is always the starting point. Users found the date pop-up
 * unsmooth, so a phrase that names a period resolves to a day by itself and
 * the chat just answers; the calendar button stays for picking a day by hand.
 *
 * Ordered: the first pattern that matches wins, so a phrase carrying a count
 * ("อีก 2-3 ปี") must come before the bare unit ("ปี").
 */
const TIME_KEYWORD_RULES: ReadonlyArray<{
  pattern: RegExp;
  days: number;
  label: string;
}> = [
  // "ครึ่งปีนี้" carries "ปีนี้" inside it, so it has to be tested first.
  { pattern: /ครึ่งปี|6\s*เดือน|หกเดือน/, days: 180, label: "ครึ่งปี" },
  // Year
  { pattern: /อีก\s*[2-3๒-๓](?:\s*[-–]\s*[2-3๒-๓])?\s*ปี/, days: 730, label: "อีก 2 ปี" },
  { pattern: /ปีหน้า/, days: 365, label: "ปีหน้า" },
  { pattern: /ปีที่แล้ว|ปีก่อน/, days: -365, label: "ปีที่แล้ว" },
  { pattern: /ปีนี้/, days: 0, label: "ปีนี้" },
  // Month
  { pattern: /อีก\s*[2-3๒-๓](?:\s*[-–]\s*[2-3๒-๓])?\s*เดือน|[2-3๒-๓]\s*[-–]\s*[2-3๒-๓]\s*เดือน/, days: 60, label: "อีก 2 เดือน" },
  { pattern: /เดือนหน้า/, days: 30, label: "เดือนหน้า" },
  { pattern: /เดือนที่แล้ว|เดือนก่อน/, days: -30, label: "เดือนที่แล้ว" },
  { pattern: /เดือนนี้/, days: 0, label: "เดือนนี้" },
  // Week
  { pattern: /(?:สัปดาห์|อาทิตย์|week|weekend)\s*หน้า/i, days: 7, label: "สัปดาห์หน้า" },
  { pattern: /(?:สัปดาห์|อาทิตย์|week)\s*ที่แล้ว|(?:สัปดาห์|อาทิตย์)ก่อน/i, days: -7, label: "สัปดาห์ที่แล้ว" },
  { pattern: /(?:สัปดาห์|อาทิตย์|week)\s*นี้/i, days: 0, label: "สัปดาห์นี้" },
  // Day
  { pattern: /มะรืน/, days: 2, label: "มะรืนนี้" },
  { pattern: /พรุ่งนี้/, days: 1, label: "พรุ่งนี้" },
  { pattern: /เมื่อวาน|เมื่อวานนี้/, days: -1, label: "เมื่อวานนี้" },
  { pattern: /ช่วงนี้|ตอนนี้|วันนี้|ระยะนี้/, days: 0, label: "ช่วงนี้" },
];

export type TimeKeywordHit = { at: Date; days: number; label: string };

/** The day a time phrase points at, counted from today. */
export function resolveTimeKeyword(
  question: string,
  now = new Date(),
): TimeKeywordHit | null {
  const q = question.trim();
  if (!q) return null;
  const rule = TIME_KEYWORD_RULES.find(({ pattern }) => pattern.test(q));
  if (!rule) return null;
  return { at: addCalendarDays(now, rule.days), days: rule.days, label: rule.label };
}

const FUTURE_DATE_PROMPT_RULES: ReadonlyArray<{
  trigger: FutureDatePromptTrigger;
  pattern: RegExp;
}> = [
  {
    trigger: "explicit_date",
    pattern:
      /วันที่\s*\d{1,2}|\d{1,2}[/\-.]\d{1,2}[/\-.]\d{2,4}|\d{1,2}\s*(?:ม\.?ค\.?|ก\.?พ\.?|มี\.?ค\.?|เม\.?ย\.?|พ\.?ค\.?|มิ\.?ย\.?|ก\.?ค\.?|ส\.?ค\.?|ก\.?ย\.?|ต\.?ค\.?|พ\.?ย\.?|ธ\.?ค\.?)/,
  },
  { trigger: "day_after_tomorrow", pattern: /มะรืน/ },
  { trigger: "tomorrow", pattern: /พรุ่งนี้/ },
  { trigger: "week_next", pattern: /สัปดาห์หน้า|อาทิตย์หน้า/ },
  { trigger: "week_current", pattern: /สัปดาห์นี้|อาทิตย์นี้/ },
  { trigger: "month_next", pattern: /เดือนหน้า/ },
  { trigger: "month_current", pattern: /เดือนนี้/ },
  { trigger: "year_next", pattern: /ปีหน้า/ },
  { trigger: "year_current", pattern: /ปีนี้/ },
  {
    trigger: "relative_period",
    pattern: new RegExp(`${RELATIVE_PREFIX.source}|${RELATIVE_SUFFIX.source}`),
  },
  { trigger: "when", pattern: /เมื่อ(?:ไหร่|ไร)/ },
  { trigger: "future", pattern: /อนาคต/ },
  {
    trigger: "future_outcome",
    pattern: /(?:จะ|มีโอกาส)(?:ได้|มี|เจอ|พบ|เกิด|เปลี่ยน|ย้าย|แต่ง|ดีขึ้น|สำเร็จ)/,
  },
];

const THAI_MONTHS: Array<{ keys: string[]; month: number }> = [
  { keys: ["ม.ค.", "มกราคม", "มกรา"], month: 1 },
  { keys: ["ก.พ.", "กุมภาพันธ์", "กุมภา"], month: 2 },
  { keys: ["มี.ค.", "มีนาคม", "มีนา"], month: 3 },
  { keys: ["เม.ย.", "เมษายน", "เมษา"], month: 4 },
  { keys: ["พ.ค.", "พฤษภาคม", "พฤษภา"], month: 5 },
  { keys: ["มิ.ย.", "มิถุนายน", "มิถุนา"], month: 6 },
  { keys: ["ก.ค.", "กรกฎาคม", "กรกฎา"], month: 7 },
  { keys: ["ส.ค.", "สิงหาคม", "สิงหา"], month: 8 },
  { keys: ["ก.ย.", "กันยายน", "กันยา"], month: 9 },
  { keys: ["ต.ค.", "ตุลาคม", "ตุลา"], month: 10 },
  { keys: ["พ.ย.", "พฤศจิกายน", "พฤศจิกา"], month: 11 },
  { keys: ["ธ.ค.", "ธันวาคม", "ธันวา"], month: 12 },
];

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

export function bangkokDateKey(date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: DISPLAY_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

export function bangkokTimeHm(date = new Date()): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: DISPLAY_TIMEZONE,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(date);
}

export function bangkokCivilDate(
  year: number,
  month: number,
  day: number,
  time = "12:00",
): Date {
  return new Date(
    `${year}-${pad2(month)}-${pad2(day)}T${time.padStart(5, "0")}:00+07:00`,
  );
}

function partsOf(date: Date): { y: number; m: number; d: number; hm: string } {
  const [y, m, d] = bangkokDateKey(date).split("-").map(Number);
  return { y, m, d, hm: bangkokTimeHm(date) };
}

export function addCalendarMonths(date: Date, months: number): Date {
  const { y, m, d, hm } = partsOf(date);
  const total = y * 12 + (m - 1) + months;
  const ny = Math.floor(total / 12);
  const nm = (total % 12) + 1;
  const last = new Date(Date.UTC(ny, nm, 0)).getUTCDate();
  return bangkokCivilDate(ny, nm, Math.min(d, last), hm);
}

export function addCalendarDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * 86_400_000);
}

function toCeYear(year: number): number {
  return year > 2400 ? year - 543 : year;
}

function parseExplicitDate(question: string, now: Date): Date | null {
  const slash = question.match(
    /(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{2,4})/,
  );
  if (slash) {
    const day = Number(slash[1]);
    const month = Number(slash[2]);
    const year = toCeYear(Number(slash[3]!.length === 2 ? `25${slash[3]}` : slash[3]));
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return bangkokCivilDate(year, month, day, bangkokTimeHm(now));
    }
  }

  for (const row of THAI_MONTHS) {
    for (const key of row.keys) {
      const re = new RegExp(
        `(\\d{1,2})\\s*${key.replace(".", "\\.")}\\s*(\\d{4})?`,
        "i",
      );
      const hit = question.match(re);
      if (!hit) continue;
      const day = Number(hit[1]);
      const year = hit[2] ? toCeYear(Number(hit[2])) : partsOf(now).y;
      if (day >= 1 && day <= 31) {
        return bangkokCivilDate(year, row.month, day, bangkokTimeHm(now));
      }
    }
  }
  return null;
}

/**
 * A day named by its number alone — "วันที่ 14", or "14 ผมมีนัดคุยงาน" in reply
 * to an answer that warned about 14 ต.ค. It used to be read as a natal
 * question (a long birth-chart essay) or as today. The month comes from the
 * last answer that named that day with a month; otherwise the next 14th.
 * Returns YYYY-MM-DD (Bangkok), or null when no bare day is named.
 */
const BARE_DAY =
  /(?:วันที่|วัน)\s*(\d{1,2})(?!\s*(?:\d|[/\-.]|เดือน|ปี|วัน|ชั่วโมง|ชม|นาที|โมง|ทุ่ม|ครั้ง|คน|บาท|%))|^\s*(\d{1,2})(?=\s*[ก-๙])(?!\s*(?:เดือน|ปี|วัน|ชั่วโมง|ชม|นาที|โมง|ทุ่ม|ครั้ง|คน|บาท|อัน|ข้อ|ดาว|ราศี|ภพ|เรือน|ม\.ค|ก\.พ|มี\.ค|เม\.ย|พ\.ค|มิ\.ย|ก\.ค|ส\.ค|ก\.ย|ต\.ค|พ\.ย|ธ\.ค|มกรา|กุมภา|มีนา|เมษา|พฤษภา|มิถุนา|กรกฎา|สิงหา|กันยา|ตุลา|พฤศจิกา|ธันวา))/;

export function resolveMentionedDay(
  question: string,
  priorAssistant: string[] = [],
  now = new Date(),
): string | null {
  const q = question.trim();
  if (parseExplicitDate(q, now)) return null; // has its month already
  const hit = q.match(BARE_DAY);
  const day = hit ? Number(hit[1] ?? hit[2]) : NaN;
  if (!Number.isInteger(day) || day < 1 || day > 31) return null;

  const iso = (y: number, m: number, d: number) =>
    `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  for (const text of priorAssistant) {
    for (const row of THAI_MONTHS) {
      for (const key of row.keys) {
        const re = new RegExp(`(?<![\\d])${day}\\s*${key.replace(".", "\\.")}\\s*(\\d{4})?`);
        const m = text.match(re);
        if (m) {
          const year = m[1] ? toCeYear(Number(m[1])) : partsOf(now).y;
          return iso(year, row.month, day);
        }
      }
    }
  }
  const p = partsOf(now);
  let y = p.y;
  let m = p.m;
  if (day < p.d) {
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }
  const probe = new Date(Date.UTC(y, m - 1, day));
  if (probe.getUTCMonth() !== m - 1) return null; // no 31st this month
  return iso(y, m, day);
}

/**
 * A follow-up carries the time of the question before it. "แล้วเรื่องเงินล่ะ"
 * after "เดือนหน้าดวงเป็นยังไง" was read on its own as a natal question, so
 * the model got the birth chart and nothing about next month — the chat
 * history was there, the computed data was not. Returns the text to resolve
 * the time from; the question itself is unchanged.
 */
const FOLLOW_UP_PATTERN = /^\s*(?:แล้ว|ส่วน|งั้น|ถ้า|และ|ก็|อย่าง)|(?:ล่ะ|หละ|ละ|อะดิ|อะ|ด้วย)\s*(?:ครับ|คะ|ค่ะ|คับ)?\s*[?？]?\s*$/;
const NATAL_ASK = /พื้นดวง|ดวงกำเนิด|ดวงเดิม|นิสัย|ลัคนา|ตัวตน|ชาตะ/;

/** A short or "แล้ว…ล่ะ" question that leans on the one before it. */
export function isFollowUpQuestion(question: string): boolean {
  const q = question.trim();
  if (NATAL_ASK.test(q)) return false;
  return FOLLOW_UP_PATTERN.test(q) || q.length <= 40;
}

/** The latest earlier question that set a time — a period, or a named day. */
export function previousTimedQuestion(question: string, priorUserNewestFirst: string[]): string | null {
  const q = question.trim();
  return (
    priorUserNewestFirst.find(
      (u) => u.trim() && u.trim() !== q && (detectReadingIntent(u) !== "natal" || BARE_DAY.test(u.trim())),
    ) ?? null
  );
}

/**
 * "บอกให้ดูทั้งเดือนไม่ใช่ดูวันที่7" names the 7th only to reject it; it was
 * read as a question about the 7th. Rejected days and the common typo "เกณ"
 * are cleaned before the question is routed.
 */
export function normalizeQuestionForRouting(question: string): string {
  return question
    .replace(/(?:ไม่ใช่|ไม่ได้ถาม|ไม่เอา)\s*(?:ดู|ถาม)?\s*(?:แค่)?\s*(?:วันที่|วัน)?\s*[\d๐-๙]{1,2}(?:\s*(?:ต\.ค\.|พ\.ย\.|ธ\.ค\.|[ก-๙]+\.?[ก-๙]*\.?))?/g, "")
    .replace(/เกณ(?!ฑ)/g, "เกณฑ์");
}

export function questionInContext(question: string, priorUserNewestFirst: string[] = []): string {
  const q = question.trim();
  // A topicless "when does it leave?" inherits the active period as well as
  // its subject. A new named period or life milestone remains independent.
  if (isFollowUpQuestion(q) && !questionTopics(q).length &&
      /เมื่อไหร่|เมื่อไร|ตอนไหน/.test(q) && !resolveTimeKeyword(q) &&
      !parseRelativeSpan(q) && detectFutureDatePromptTrigger(q) !== "explicit_date" &&
      !LIFE_SCALE_PATTERN.test(q)) {
    const previous = priorUserNewestFirst.find((u) => resolveTimeKeyword(u) || parseRelativeSpan(u));
    if (previous) return `${previous} · ${q}`;
  }
  // "งั้นดูหน่อยถึงสิ้นเดือนเลยมีเกณไหม" after a money question names a period
  // but no topic, and was answered about love. It keeps the topic asked
  // before — the words only, so the earlier question's period can't override.
  if (detectReadingIntent(q) !== "natal") {
    if (!isFollowUpQuestion(q) || questionTopics(q).length) return q;
    const before = priorUserNewestFirst.map((u) => questionTopics(u)).find((t) => t.length);
    return before ? `${q} · เรื่อง${before.map((t) => t.label).join(" ")}` : q;
  }
  if (!isFollowUpQuestion(q)) return q;
  const previous = previousTimedQuestion(q, priorUserNewestFirst);
  return previous ? `${previous} · ${q}` : q;
}

function parseOverride(raw?: string | Date | null): Date | null {
  if (!raw) return null;
  const d = typeof raw === "string" ? new Date(raw) : raw;
  return Number.isNaN(d.getTime()) ? null : d;
}

/**
 * A question is a transit question only when it points at time or the future
 * (ช่วงนี้ / เดือนหน้า / จะได้…ไหม / เมื่อไหร่ …). Anything else — "จุดแข็งของฉัน",
 * "การงานเป็นยังไง" — is read from the natal chart. A user-picked date still
 * wins in resolveTransitWindow regardless of wording.
 */
/**
 * "คู่ครองของผมจะเป็นคนแบบไหน" asks what a partner is like — the birth chart —
 * though "จะเป็น" reads as future. Without a period named, it stays natal.
 */
const NATURE_ASK = /(?:คน|แบบ|ลักษณะ|นิสัย|บุคลิก|สไตล์)(?:แบบ)?ไหน|ลักษณะ|นิสัย|บุคลิก|หน้าตา/;
const NAMED_TIME = /สิ้นเดือน|ทั้งเดือน|ตุลา|พฤศจิกา|ธันวา|มกรา|กุมภา|มีนา|เมษา|พฤษภา|มิถุนา|กรกฎา|สิงหา|กันยา|วันนี้|พรุ่งนี้|สัปดาห์|อาทิตย์(?:นี้|หน้า)|เดือน|ปีนี้|ปีหน้า|ปี\s*25\d\d|ช่วงนี้|ตอนนี้|เมื่อไหร่|เมื่อไร|อีก\s*\d/;

/** "แฟนจะกลับมาไหม": whether something will happen is a question about time. */
const WILL_IT = /จะ.{1,30}(?:ไหม|มั้ย|หรือเปล่า|รึเปล่า|หรือไม่)\s*(?:ครับ|คะ|ค่ะ|คับ|จ้า|นะ)?\s*[?？]?\s*$/;

/**
 * "ดาวเสาร์เล็งลัคนามีวิธีแก้เคล็ดไหม" names no period, but in everyday Thai a
 * slow planet that เล็ง/ทับ/กุม/เข้า the ลัคนา is the moving planet now — it
 * was read from the birth chart and told the user "พื้นดวงไม่มีเสาร์เล็งลัคนา"
 * while transit Saturn stood opposite it (Dec 2026). "เสาร์เดิม" stays natal.
 */
const SLOW_TRANSIT_EVENT =
  /(?:เสาร์|ราหู|พฤหัส(?:บดี)?|เกตุ|มฤตยู)(?!เดิม)(?:\s*จร)?\s*(?:เล็ง|ทับ|กุม|เข้า|แทรก|ถอย|ย้าย|โคจร)|ปีชง|เสาร์ห้า|ดวงตก|สะเดาะเคราะห์/;

export function detectReadingIntent(question: string, now = new Date()): ReadingIntent {
  const q = question.trim();
  // "แล้วเกตุเล็งลัคนาคืออะไร" asks what the birth-chart placement means.
  if (SLOW_TRANSIT_EVENT.test(q) && !/คืออะไร|หมายถึง|แปลว่า|ในดวง(?:เดิม|กำเนิด)|พื้นดวง/.test(q)) return "transit";
  if (NATURE_ASK.test(q) && !NAMED_TIME.test(q)) return "natal";
  if (TRANSIT_HINT.test(q) || WILL_IT.test(q)) return "transit";
  // Every wording the future-date modal recognises (มะรืน, สองวันข้างหน้า,
  // อีก ๕ วัน, วันที่ 20/10 …) is a transit question too.
  if (detectFutureDatePromptTrigger(q)) return "transit";
  // "ดวงการเงินถึงสิ้นปี", "ดวงปี 2570" were read from the birth chart alone.
  if (calendarPeriod(q, now)) return "transit";
  return "natal";
}

export function detectFutureDatePromptTrigger(
  question: string,
): FutureDatePromptTrigger | null {
  const q = question.trim();
  if (!q) return null;
  return FUTURE_DATE_PROMPT_RULES.find(({ pattern }) => pattern.test(q))
    ?.trigger ?? null;
}

export function shouldPromptForFutureDate(question: string): boolean {
  return detectFutureDatePromptTrigger(question) !== null;
}

/** Suggested date shown in the confirmation modal; the user remains in control. */
export function suggestedFutureDateKey(
  question: string,
  now = new Date(),
): string {
  return bangkokDateKey(resolveTransitWindow(question, now).sampleAt);
}

function windowOf(
  intent: ReadingIntent,
  start: Date,
  end: Date,
  label: string,
  sampleAt = start,
  horizonAt: Date | null = null,
): TransitWindow {
  return { intent, start, end, sampleAt, horizonAt, label };
}

function rangeLabel(phrase: string, start: Date, end: Date): string {
  const a = formatTransitDateLabel(start);
  const b = formatTransitDateLabel(end);
  if (a && b && a !== b) return `${phrase} (${a} – ${b})`;
  return a ? `${phrase} (${a})` : phrase;
}

/**
 * "3 เดือน", "อีก 6 เดือน", "สามเดือนนี้" — a span of months. Not the day
 * number of a date: "วันที่ 15 เดือนหน้า" used to read as a 15-month window.
 */
const MONTH_SPAN = /(?<!วันที่\s*[\d๐-๙]{0,2})(?<![\d๐-๙])([\d๐-๙]{1,2}|สาม|หก)\s*เดือน/;
const THAI_DIGITS = "๐๑๒๓๔๕๖๗๘๙";

export function monthSpanOf(question: string): number | null {
  const hit = question.match(MONTH_SPAN);
  if (!hit) return null;
  const word = hit[1]!;
  if (word === "สาม") return 3;
  if (word === "หก") return 6;
  const n = Number([...word].map((c) => (THAI_DIGITS.includes(c) ? THAI_DIGITS.indexOf(c) : c)).join(""));
  return Number.isFinite(n) && n > 0 ? n : null;
}

/**
 * Decide natal vs future, then pick the civil Bangkok instant(s) to compute.
 * `override` is an explicit วันจร the user picked.
 */
type Period = { start: Date; end: Date; label: string };

const MONTH_FULL = ["มกราคม", "กุมภาพันธ์", "มีนาคม", "เมษายน", "พฤษภาคม", "มิถุนายน", "กรกฎาคม", "สิงหาคม", "กันยายน", "ตุลาคม", "พฤศจิกายน", "ธันวาคม"];
const MONTH_ABBR: Array<[RegExp, number]> = [
  [/มี\.\s*ค\.?/g, 3], [/เม\.\s*ย\.?/g, 4], [/มิ\.\s*ย\.?/g, 6],
  [/ม\.\s*ค\.?/g, 1], [/ก\.\s*พ\.?/g, 2], [/พ\.\s*ค\.?/g, 5], [/ก\.\s*ค\.?/g, 7], [/ส\.\s*ค\.?/g, 8],
  [/ก\.\s*ย\.?/g, 9], [/ต\.\s*ค\.?/g, 10], [/พ\.\s*ย\.?/g, 11], [/ธ\.\s*ค\.?/g, 12],
];
const ANY_MONTH = MONTH_FULL.join("|");

/** One spelling for a period: "ม.ค.-มี.ค." → "มกราคมถึงมีนาคม", "เดือน 3" → "เดือนมีนาคม". */
function spellPeriod(question: string): string {
  let q = question.trim();
  for (const [re, m] of MONTH_ABBR) q = q.replace(re, MONTH_FULL[m - 1]!);
  return q
    .replace(/(?<![\d๐-๙]\s{0,2})เดือน\s*(?:ที่\s*)?(1[0-2]|[1-9])(?!\d|\s*(?:วัน|ปี\s*(?:ข้าง|ก่อน)))/g, (_, m) => `เดือน${MONTH_FULL[Number(m) - 1]}`)
    .replace(new RegExp(`(\\d{1,2})\\s*[-–]\\s*(?=\\d{1,2}\\s*(?:${ANY_MONTH}))`, "g"), "$1 ถึง ")
    .replace(new RegExp(`((?:${ANY_MONTH})(?:\\s*\\d{4})?)\\s*[-–]\\s*(?=(?:\\d{1,2}\\s*)?(?:${ANY_MONTH}))`, "g"), "$1 ถึง ")
    .replace(new RegExp(`(${ANY_MONTH})\\s*([678]\\d)(?!\\d|\\s*(?:ปี|วัน|บาท|ล้าน))`, "g"), "$1 25$2")
    // "ปี 70" is 2570; "ปี 2027" is a year too.
    .replace(/ปี\s*(69|[78]\d)(?!\d)/g, "ปี 25$1");
}

const WEEKDAYS = ["จันทร์", "อังคาร", "พุธ", "พฤหัส(?:บดี)?", "ศุกร์", "เสาร์", "อาทิตย์"];
const FUTURE_ASK = /จะ|อนาคต|ต่อไป|ข้างหน้า|จากนี้/;

/**
 * "สัปดาห์หน้า" is next Monday to Sunday and "เดือนหน้า" the whole of next
 * month, not today plus 7 or 30. Asked on Wednesday 7 Oct, next week was read
 * as 14–20 Oct and fourteen answers picked the 19th or 20th — the week after.
 * Years likewise: "ปีหน้า" was one day, 365 days on (Dec 2026).
 */
export function calendarPeriod(question: string, now = new Date()): Period | null {
  const q = spellPeriod(question);
  const range = periodRange(q, now);
  if (range) return range;
  const p = partsOf(now);
  const at9 = (y: number, m: number, d: number) => bangkokCivilDate(y, m, d, "09:00");
  const today = at9(p.y, p.m, p.d);
  const monthEnd = (first: Date) => addCalendarDays(addCalendarMonths(first, 1), -1);
  // 0 = Monday … 6 = Sunday.
  const dow = (new Date(Date.UTC(p.y, p.m - 1, p.d)).getUTCDay() + 6) % 7;

  const weekend = q.match(/เสาร์\s*[-–]?\s*อาทิตย์\s*(นี้|หน้า)/);
  if (weekend) {
    const sat = addCalendarDays(today, 5 - dow + (weekend[1] === "หน้า" ? 7 : 0));
    return { start: sat < today ? today : sat, end: addCalendarDays(sat, 1), label: `เสาร์อาทิตย์${weekend[1]}` };
  }
  // "วันอาทิตย์นี้" is a day; "อาทิตย์นี้" is the week.
  const weekday = q.match(new RegExp(`วัน(${WEEKDAYS.join("|")})\\s*(นี้|หน้า|ที่จะถึง)`));
  if (weekday) {
    const want = WEEKDAYS.findIndex((w) => new RegExp(`^${w}$`).test(weekday[1]!));
    const day = weekday[2] === "หน้า" ? addCalendarDays(today, 7 - dow + want) : addCalendarDays(today, (want - dow + 7) % 7);
    return { start: day, end: day, label: `วัน${weekday[1]}${weekday[2]}` };
  }

  // "เลิกไปเดือนที่แล้ว เขาคิดยังไง" gives it as background, not as the period.
  const past = q.match(/(?:ที่แล้ว|ก่อน)/);
  const background = !past || past.index! > 24 || /เลิก|หย่า|แยก|เจอ|พบ|คบ|ลาออก|ทะเลาะ|เสีย|หาย/.test(q.slice(0, past.index));
  if (!FUTURE_ASK.test(q) && !background) {
    if (/(?:สัปดาห์|อาทิตย์|week)\s*(?:ที่แล้ว|ก่อน)/i.test(q)) {
      const start = addCalendarDays(today, -7 - dow);
      return { start, end: addCalendarDays(start, 6), label: "สัปดาห์ที่แล้ว" };
    }
    if (/เดือน(?:ที่แล้ว|ก่อน)/.test(q) && !monthSpanOf(q)) {
      const start = addCalendarMonths(at9(p.y, p.m, 1), -1);
      return { start, end: monthEnd(start), label: "เดือนที่แล้ว" };
    }
    if (/(?<!\d\s{0,2})ปี(?:ที่แล้ว|ก่อน)/.test(q)) return { start: at9(p.y - 1, 1, 1), end: at9(p.y - 1, 12, 31), label: "ปีที่แล้ว" };
  }

  if (/(?:สัปดาห์|อาทิตย์|week)\s*หน้า/i.test(q)) {
    const start = addCalendarDays(today, 7 - dow);
    return { start, end: addCalendarDays(start, 6), label: "สัปดาห์หน้า" };
  }
  if (/(?:สัปดาห์|อาทิตย์|week)\s*นี้/i.test(q)) {
    return { start: today, end: addCalendarDays(today, 6 - dow), label: "สัปดาห์นี้" };
  }

  if (!monthSpanOf(q)) {
    // "ต้นเดือนหน้า", "กลางเดือนมกราคม": ten days of it, not all of it.
    const part = q.match(/(ต้น|กลาง|ปลาย|สิ้น)เดือน/)?.[1];
    const month = (first: Date, label: string): Period => {
      const last = monthEnd(first);
      const current = first <= today && today <= last;
      let start = current ? today : first;
      let end = last;
      if (part && !(part === "สิ้น" && current)) {
        const from = part === "ต้น" ? first : addCalendarDays(first, part === "กลาง" ? 10 : 20);
        const to = part === "ต้น" ? addCalendarDays(first, 9) : part === "กลาง" ? addCalendarDays(first, 19) : last;
        if (to >= today || !current) {
          start = current && from < today ? today : from;
          end = to;
          label = `${part}${label}`;
        }
      }
      return { start, end, label };
    };
    if (/เดือนหน้า/.test(q)) return month(addCalendarMonths(at9(p.y, p.m, 1), 1), "เดือนหน้า");
    // "ตุลานี้ได้เงินไหม" was read as the birth chart, then as one day: a named
    // month is that whole month (from today, if it is this one; next year's,
    // if it has passed — or the year it is given).
    const named = q.match(MONTH_NAME);
    if (named) {
      const m = TH_MONTH_NAMES.split("|").indexOf(named[1]!) + 1;
      const said = q.slice(named.index! + named[0].length).match(/^\s*(?:ปี\s*)?(?:พ\.?\s*ศ\.?\s*)?((?:25|20)\d\d)/)?.[1] ?? q.match(NAMED_YEAR)?.[1];
      const y = said ? toCeYear(Number(said)) : /ปีหน้า/.test(q) ? p.y + 1 : m < p.m ? p.y + 1 : p.y;
      return month(at9(y, m, 1), `เดือน${MONTH_FULL[m - 1]}`);
    }
    if (/เดือนนี้|ทั้งเดือน|สิ้นเดือน/.test(q)) return month(at9(p.y, p.m, 1), "เดือนนี้");
  }
  return yearPeriod(q, now);
}

const PAST_MARK = "(?!\\s*(?:ที่แล้ว|ที่ผ่าน|ก่อน))";
const PART_OF_YEAR = new RegExp(`(ครึ่งปีแรก|ครึ่งปีหลัง(?!จาก)|สิ้นปี|ปลายปี|ท้ายปี|กลางปี|ต้นปี)\\s*(หน้า|(?:พ\\.?\\s*ศ\\.?\\s*)?(25\\d\\d))?${PAST_MARK}`);
const NAMED_YEAR = /(?<!เกิด\s{0,2})ปี\s*(?:[พค]\.?\s*ศ\.?\s*)?((?:25|20)\d\d)(?!\d)/;
/** Months a part of the year covers. */
const YEAR_PARTS: Record<string, [number, number]> = {
  ต้นปี: [1, 3],
  กลางปี: [5, 8],
  ปลายปี: [10, 12],
  ท้ายปี: [10, 12],
  สิ้นปี: [12, 12],
  ครึ่งปีแรก: [1, 6],
  ครึ่งปีหลัง: [7, 12],
};

/** "สิ้นปี", "ต้นปีหน้า", "ปี 2570" — from today on; null when it has passed. */
function yearPeriod(q: string, now: Date): { start: Date; end: Date; label: string } | null {
  const p = partsOf(now);
  const at9 = (y: number, m: number, d: number) => bangkokCivilDate(y, m, d, "09:00");
  const today = at9(p.y, p.m, p.d);
  const span = (y: number, from: number, to: number, label: string) => {
    const end = addCalendarDays(addCalendarMonths(at9(y, to, 1), 1), -1);
    if (end < today) return null;
    const first = at9(y, from, 1);
    return { start: first < today ? today : first, end, label };
  };
  const part = q.match(PART_OF_YEAR);
  if (part) {
    const [from, to] = YEAR_PARTS[part[1]!]!;
    const elsewhere = q.match(NAMED_YEAR)?.[1];
    const said = part[3]
      ? toCeYear(Number(part[3]))
      : elsewhere
        ? toCeYear(Number(elsewhere))
        : part[2] === "หน้า" || /ปีหน้า/.test(q)
          ? p.y + 1
          : null;
    const label = `${part[1]}${part[2] === "หน้า" ? "หน้า" : ""}`;
    // "ต้นปี" said in December is the one coming; "ต้นปีนี้" is not.
    const thisYear = /^\s*นี้/.test(q.slice(part.index! + part[0].length));
    return span(said ?? p.y, from, to, label) ?? (said || thisYear ? null : span(p.y + 1, from, to, label));
  }
  const year = q.match(NAMED_YEAR);
  const next = /ปีหน้า/.test(q);
  const given = year ? toCeYear(Number(year[1])) : next ? p.y + 1 : p.y;
  const quarter = q.match(/ไตรมาส\s*(?:ที่\s*)?(แรก|สุดท้าย|[1-4])/);
  if (quarter) {
    const n = quarter[1] === "แรก" ? 1 : quarter[1] === "สุดท้าย" ? 4 : Number(quarter[1]);
    const label = `ไตรมาส ${n}`;
    return span(given, n * 3 - 2, n * 3, label) ?? (year ? null : span(p.y + 1, n * 3 - 2, n * 3, label));
  }
  if (/สงกรานต์/.test(q)) {
    const y = !year && !next && today > at9(p.y, 4, 16) ? p.y + 1 : given;
    return { start: at9(y, 4, 12), end: at9(y, 4, 16), label: "สงกรานต์" };
  }
  if (year) return span(given, 1, 12, `ปี ${year[1]}`);
  if (/ปีใหม่/.test(q) && !/สวัสดี|สุขสันต์|แฮปปี้/.test(q)) {
    // Said from October on it is the year ahead; early in a year, this one.
    const y = p.m >= 10 ? p.y + 1 : p.y;
    if (/(?:ช่วง|เทศกาล|หยุด|เคาท์ดาวน์)\s*(?:วัน)?(?:หยุด)?ปีใหม่/.test(q) && (p.m >= 10 || today <= at9(p.y, 1, 4))) {
      return { start: at9(y - 1, 12, 29) < today ? today : at9(y - 1, 12, 29), end: at9(y, 1, 4), label: "ช่วงปีใหม่" };
    }
    return /หลัง\s*ปีใหม่/.test(q) ? (span(y, 1, 1, "หลังปีใหม่") ?? span(y, 1, 12, "ปีใหม่")) : span(y, 1, 12, "ปีใหม่");
  }
  // "ครึ่งปีนี้" is the six months ahead.
  if (/ครึ่งปี/.test(q)) return { start: today, end: addCalendarMonths(today, 6), label: "ครึ่งปี" };
  if (/ปีนี้/.test(q)) return next ? { start: today, end: at9(p.y + 1, 12, 31), label: "ปีนี้ถึงปีหน้า" } : span(p.y, 1, 12, "ปีนี้");
  return next ? span(p.y + 1, 1, 12, "ปีหน้า") : null;
}

const RANGE_TO =
  /(?<!คิด|พูด|หมาย|กล่าว|รวม|นึก|เข้า|ทำไม)(?:จนถึง|ถึง|ยัน)\s*(?=\S)|ภายใน(?:ช่วง)?\s*(?=\S)|(?<!เดือน|ปี|วัน|อาทิตย์|สัปดาห์|เมื่อ|ตอน|แต่)ก่อน\s*(?=\S)/;

/**
 * "จากวันนี้ถึงสิ้นปี 2569", "1 ม.ค. ถึง 31 มี.ค. 2570" — a period with its end
 * named. Only the first time word used to be read, so "วันนี้ถึงสิ้นปี" was
 * answered from today's sky alone (23 Dec 2026).
 */
export function periodRange(question: string, now = new Date()): Period | null {
  const q = spellPeriod(question);
  const cut = q.match(RANGE_TO);
  if (!cut) return null;
  const before = q.slice(0, cut.index);
  const after = q.slice(cut.index! + cut[0].length);
  const p = partsOf(now);
  const today = bangkokCivilDate(p.y, p.m, p.d, "09:00");
  const at9 = (d: Date) => {
    const x = partsOf(d);
    return bangkokCivilDate(x.y, x.m, x.d, "09:00");
  };
  const hasYear = (text: string) => /(?:25|20)\d\d/.test(text);

  // "ตั้งแต่ต้นปีถึงตอนนี้": behind us, up to today.
  if (/^(?:ตอนนี้|วันนี้|ปัจจุบัน|เดี๋ยวนี้)/.test(after)) {
    const month = before.match(MONTH_NAME);
    const day = parseExplicitDate(before, now);
    let from = day ? at9(day) : null;
    if (!from && month) from = bangkokCivilDate(p.y, TH_MONTH_NAMES.split("|").indexOf(month[1]!) + 1, 1, "09:00");
    if (!from && /ต้นปี/.test(before)) from = bangkokCivilDate(p.y, 1, 1, "09:00");
    if (from && from > today && !hasYear(before)) from = addCalendarMonths(from, -12);
    return from && from < today ? { start: from, end: today, label: "ช่วง" } : null;
  }

  // The end must be what follows "ถึง", not a time word later in the question.
  const near = after.slice(0, 32);
  if (!/^(?:วัน|พรุ่งนี้|มะรืน|เสาร์|ไตรมาส|ครึ่งปี|สงกรานต์|เดือน|ช่วง|ปี|สิ้น|ปลาย|ท้าย|กลาง|ต้น|สัปดาห์|อาทิตย์|\d|ม\.?ค|ก\.?พ|มี|เม|พ|มิ|ก|ส\.?ค|สิง|ต|ธ)/.test(near)) return null;
  const endDay = parseExplicitDate(near, now);
  let end: Date | null = endDay ? at9(endDay) : null;
  if (!end) {
    const weekday = near.match(new RegExp(`^วัน(${WEEKDAYS.join("|")})(?!\\s*หน้า)`));
    // "ทำงานวันจันทร์ถึงวันศุกร์" is a working week.
    if (weekday && new RegExp(`(?:${WEEKDAYS.join("|")})\\s*$`).test(before)) return null;
    end = /^พรุ่งนี้/.test(near)
      ? addCalendarDays(today, 1)
      : /^มะรืน/.test(near)
        ? addCalendarDays(today, 2)
        : /^ปีใหม่/.test(near)
          ? bangkokCivilDate(p.y + 1, 1, 1, "09:00")
          : (calendarPeriod(weekday ? `${weekday[0]}นี้` : near, now)?.end ?? null);
  }
  if (!end) return null;
  if (end < today && endDay && !hasYear(near)) end = addCalendarMonths(end, 12);

  let start = today;
  const startDay = parseExplicitDate(before, now);
  const bareDay = endDay ? before.match(/(?<!\d)(\d{1,2})\s*$/) : null;
  const startMonth = startDay || bareDay ? null : calendarPeriod(before, now);
  if (startDay) {
    start = at9(startDay);
    // "1 มกราคม ถึง 31 มีนาคม 2570": the year said once is the year of both.
    if (!hasYear(before)) {
      const e = partsOf(end);
      const s = partsOf(start);
      start = bangkokCivilDate(e.y, s.m, s.d, "09:00");
      if (start > end) start = addCalendarMonths(start, -12);
    }
  } else if (bareDay && Number(bareDay[1]) >= 1 && Number(bareDay[1]) <= 31) {
    const e = partsOf(end);
    start = bangkokCivilDate(e.y, e.m, Math.min(Number(bareDay[1]), e.d), "09:00");
    if (Number(bareDay[1]) > e.d) start = addCalendarMonths(start, -1);
  } else if (startMonth) {
    start = startMonth.start;
    // "มกราคมถึงมีนาคม 2571": one year for both.
    if (MONTH_NAME.test(before) && !/ปี/.test(before) && !hasYear(before)) {
      const e = partsOf(end);
      const s = partsOf(start);
      start = bangkokCivilDate(e.y, s.m, s.d, "09:00");
      if (start > end) start = addCalendarMonths(start, -12);
    }
  } else if (/พรุ่งนี้/.test(before)) {
    start = addCalendarDays(today, 1);
  } else if (/มะรืน/.test(before)) {
    start = addCalendarDays(today, 2);
  }
  return end > start ? { start, end, label: "ช่วง" } : null;
}

export function resolveTransitWindow(
  question: string,
  now = new Date(),
  override?: string | Date | null,
): TransitWindow {
  const intent = detectReadingIntent(question, now);
  const picked = parseOverride(override);
  const q = question.trim();

  const monthCount = monthSpanOf(q);

  if (intent === "natal" && !picked && !monthCount) {
    return windowOf(intent, now, now, "พื้นดวงเดิม", now, null);
  }

  const explicit = parseExplicitDate(q, now);
  if (picked && monthCount && Number.isFinite(monthCount)) {
    const end = addCalendarMonths(picked, monthCount);
    return windowOf(
      "transit",
      picked,
      end,
      rangeLabel(`ช่วง ${monthCount} เดือน`, picked, end),
      picked,
      end,
    );
  }
  if (picked) {
    return windowOf(
      "transit",
      picked,
      picked,
      formatTransitDateLabel(picked) ?? "วันจรที่เลือก",
      picked,
      null,
    );
  }
  if (explicit && !periodRange(q, now)) {
    return windowOf(
      "transit",
      explicit,
      explicit,
      formatTransitDateLabel(explicit) ?? "วันจร",
      explicit,
      null,
    );
  }

  const period = periodRange(q, now) ?? (parseRelativeSpan(q) ? null : calendarPeriod(q, now));
  if (period) {
    // A week is read at its middle. A month is read at its start with a second
    // chart at its end — from one chart the model kept saying "ข้อมูลมีแค่วันที่ 7".
    const days = (period.end.getTime() - period.start.getTime()) / 86_400_000;
    const label = rangeLabel(period.label, period.start, period.end);
    if (days >= 10) return windowOf("transit", period.start, period.end, label, period.start, period.end);
    const mid = new Date((period.start.getTime() + period.end.getTime()) / 2);
    return windowOf("transit", period.start, period.end, label, mid, null);
  }

  // The client's keyword table decides the day whenever a phrase names one.
  // Anything with an explicit count ("อีก 5 วัน") still goes through
  // parseRelativeSpan below, which handles arbitrary numbers.
  const said = resolveTimeKeyword(q, now);
  // "เลิกกันปีที่แล้ว จะกลับมาไหม" asks about the days ahead.
  const keyword = said && said.days < 0 && FUTURE_ASK.test(q) ? null : said;
  if (keyword && !parseRelativeSpan(q)) {
    return windowOf(
      "transit",
      keyword.at,
      keyword.at,
      rangeLabel(keyword.label, keyword.at, keyword.at),
      keyword.at,
      null,
    );
  }

  if (monthCount && Number.isFinite(monthCount) && monthCount > 0) {
    const end = addCalendarMonths(now, monthCount);
    return windowOf(
      "transit",
      now,
      end,
      rangeLabel(`ช่วง ${monthCount} เดือนนี้`, now, end),
      now,
      end,
    );
  }
  // "อีก 2 วัน", "สองวันข้างหน้า", "อีก 3 สัปดาห์", "ช่วง 5 วัน" — months are
  // handled by monthCount above, which also covers "อีก N เดือน".
  const span = parseRelativeSpan(q);
  if (span && span.unit !== "month") {
    const at =
      span.unit === "year"
        ? addCalendarMonths(now, 12 * span.count)
        : addCalendarDays(now, span.count * (span.unit === "week" ? 7 : 1));
    if (span.range) {
      return windowOf("transit", now, at, rangeLabel(span.phrase, now, at), now, at);
    }
    return windowOf("transit", at, at, rangeLabel(span.phrase, at, at), at, null);
  }
  if (/เดือนหน้า/.test(q)) {
    const at = addCalendarMonths(now, 1);
    return windowOf("transit", at, at, rangeLabel("เดือนหน้า", at, at), at, null);
  }
  if (/ปีหน้า/.test(q)) {
    const at = addCalendarMonths(now, 12);
    return windowOf("transit", at, at, rangeLabel("ปีหน้า", at, at), at, null);
  }
  if (/มะรืน/.test(q)) {
    const at = addCalendarDays(now, 2);
    return windowOf("transit", at, at, rangeLabel("มะรืน", at, at), at, null);
  }
  if (/พรุ่งนี้/.test(q)) {
    const at = addCalendarDays(now, 1);
    return windowOf("transit", at, at, rangeLabel("พรุ่งนี้", at, at), at, null);
  }
  if (/สัปดาห์หน้า/.test(q)) {
    const at = addCalendarDays(now, 7);
    return windowOf("transit", at, at, rangeLabel("สัปดาห์หน้า", at, at), at, null);
  }
  if (/สัปดาห์นี้/.test(q)) {
    const end = addCalendarDays(now, 7);
    return windowOf(
      "transit",
      now,
      end,
      rangeLabel("สัปดาห์นี้", now, end),
      now,
      end,
    );
  }

  return windowOf(
    intent,
    now,
    now,
    formatTransitDateLabel(now) ?? "วันนี้",
    now,
    null,
  );
}

/**
 * "Read my whole chart" rather than one question. The team's method walks 17
 * topics for this and one topic otherwise; deciding it here — not leaving it
 * to the model — is what keeps a single question from turning into a table of
 * contents, and an overview from stopping after two topics.
 */
const OVERVIEW_PATTERN =
  /ภาพรวม|ดูดวงทั้งหมด|ทุกด้าน|ทุกเรื่อง|ทุกหัวข้อ|ครบทุก|ดวงชะตาโดยรวม|ดวงโดยรวม|ดูดวงทั่วไป|พยากรณ์ทั้งหมด|ทั้งชีวิต/;

export function isOverviewQuestion(question: string): boolean {
  // "ทั้งชีวิต จุดเปลี่ยนที่ดีสุดอายุเท่าไหร่" asks WHEN, not for all 17
  // topics; read as an overview it got the 17-topic walk and no ages.
  return OVERVIEW_PATTERN.test(question) && !isTimelineQuestion(question);
}

/**
 * A question that wants one thing back — a day, a yes/no, the best option.
 * "วันไหนในเดือนนี้ผมจะดวงดีสุด" got the detailed layout (350–500 words,
 * ## sections, a closing table) and buried the date the owner asked for.
 * Asking to explain keeps the long answer.
 */
const PINPOINT_PATTERN =
  /อายุเท่า(?:ไหร่|ไร)|ตอนอายุ|กี่ขวบ|วันไหน|วันใด|ช่วงไหน|เดือนไหน|ปีไหน|เมื่อไหร่|เมื่อไร|ตอนไหน|ดีสุด|ดีที่สุด|ที่สุด|อันไหน|แบบไหนดี|ทางไหนดี|ใช่ไหม|ใช่มั้ย|หรือเปล่า|รึเปล่า|หรือไม่|ไหม\s*(?:ครับ|คะ|ค่ะ|คับ|จ้า|นะ)?\s*[?？]?\s*$|มั้ย\s*(?:ครับ|คะ|ค่ะ|คับ)?\s*[?？]?\s*$/;
const EXPLAIN_PATTERN = /อธิบาย|ละเอียด|ทำไม|เพราะอะไร|วิเคราะห์|เจาะลึก|ทุกด้าน|ทุกเรื่อง|ทั้งหมด|เล่าให้ฟัง|ขยายความ/;

export function isPinpointQuestion(question: string): boolean {
  const q = question.trim();
  if (EXPLAIN_PATTERN.test(q) || isOverviewQuestion(q)) return false;
  // "14 ผมมีนัดคุยงาน" asks about that day — answer about that day.
  const namesADay =
    !periodRange(q) && (BARE_DAY.test(q) || detectFutureDatePromptTrigger(q) === "explicit_date");
  return isDayPickQuestion(q) || PINPOINT_PATTERN.test(q) || namesADay;
}

/**
 * "When will my life turn?" — a question about WHEN, across a life, with no
 * period named. It used to be read as a natal question and got no transit at
 * all, so the model either refused to date anything or invented a year. A
 * named period ("เดือนหน้า", "ปี 2570") stays a single-window question.
 */
const TIMELINE_PATTERN =
  /ตอนไหน|เมื่อไหร่|เมื่อไร|อายุเท่าไ|ปีไหน|เดือนไหน|ช่วงไหน|จุดเปลี่ยน|พลิกล็อ|พลิกผัน|พลิกชีวิต|กลับด้าน|ทั้งชีวิต|ตลอดชีวิต|ช่วงชีวิต|ดวงจะขึ้น|ดวงขึ้นตอน|ดวงดีตอน|ปีทอง|ช่วงทอง/;

/** "5 ปีข้างหน้า": years to walk, not the sky on one day at the end of them. */
const YEARS_AHEAD = /(?<!\d)(?:[2-9๒-๙]|[1-9]\d|สอง|สาม|สี่|ห้า|สิบ)\s*ปี\s*(?:ข้างหน้า|ต่อจากนี้|ต่อไป|จากนี้)/;

export function isTimelineQuestion(question: string): boolean {
  const q = question.trim();
  if (YEARS_AHEAD.test(q)) return true;
  if (!TIMELINE_PATTERN.test(q)) return false;
  const named = resolveTimeKeyword(q) || calendarPeriod(q);
  if (named) return false;
  // Planetary ingress/aspect timing is not a person's life milestone.
  if (/ดาว|กาลกิณี|พ้น.*(?:กุม|ทับ)|ย้ายราศี/.test(q) &&
      /ออก|ย้าย|พ้น|เลิกทับ/.test(q) && !LIFE_SCALE_PATTERN.test(q)) return false;
  if (parseRelativeSpan(q)) return false;
  if (detectFutureDatePromptTrigger(q) === "explicit_date") return false;
  return true;
}

/**
 * A question about something that already happened — "เราเลิกกันช่วงไหน",
 * "เคยเลิกกันตอนอายุเท่าไหร่", "เลิกกันไปแล้ว". The timeline used to hold only
 * the years ahead, so the model dated a past break-up to age 34 for a man of
 * 24. The years lived are walked instead, and nothing after today.
 */
const PAST_PATTERN =
  /เคย|งานแรก|(?:คน|ครั้ง|หลัง|คัน)แรก(?:ตอน|เมื่อ|ช่วง)|ที่ผ่านมา|เมื่อก่อน|ตอนนั้น|สมัยก่อน|ไปแล้ว|กันแล้ว|เกิดขึ้นแล้ว|ย้อนหลัง|ย้อนไป|ทำไม(?:เรา|ผม|ฉัน|หนู|กู)?(?:สองคน)?ถึง|(?:เลิก|แยก|หย่า|เสีย|ตกงาน|ลาออก)กัน?(?:ช่วงไหน|ตอนไหน|เมื่อไหร่|เมื่อไร|ตอนอายุ)/;
const FUTURE_MARK = /จะ(?:ได้|มี|เจอ|กลับ|เลิก|แต่ง|เป็น)|อนาคต|ข้างหน้า|ปีหน้า|เดือนหน้า/;

export function isPastEventQuestion(question: string): boolean {
  const q = question.trim();
  return PAST_PATTERN.test(q) && !FUTURE_MARK.test(q);
}

/** "ผิดแล้ว เอาใหม่", "ไม่ใช่ช่วงนั้น" — the user says the last answer was wrong. */
const CORRECTION = /ผิด(?:แล้ว|นะ|อ่ะ|อะ|ครับ|ค่ะ|\s|$)|ไม่ใช่(?:นะ|แล้ว|ช่วง|ปี|ตอน|อายุ|\s|$)|ไม่ตรง|ไม่ถูก|เอาใหม่|ไม่จริง|มั่ว|ข้ามปีทำไม|ไม่ได้ถาม|ตอบคนละเรื่อง|ถามอีกอย่าง|งงไปหมด|เห็นด้วยไปหมด|ใช่ไปหมด|ตามน้ำ|โกหก|อะไร(?:เป็น)?(?:ความ)?จริงบ้าง/;
export function isCorrectionMessage(message: string): boolean {
  return CORRECTION.test(message.trim());
}

/**
 * Youngest age a past event of this kind is looked for at. Graders found
 * divorces at 13 and job losses at 12 from a walk that started at 12 for all.
 */
export function pastEventStartAge(question: string): number {
  if (/งาน|อาชีพ|เงิน|หนี้|ธุรกิจ|ลงทุน|กิจการ|แต่ง|หย่า|สามี|ภรรยา|เมีย|ผัว|บ้าน|รถ|ที่ดิน|คดี|ลาออก|เจ้านาย/.test(question)) return 18;
  if (/แฟน|รัก|คบ|เลิก|คนคุย|กิ๊ก|นอกใจ/.test(question)) return 16;
  return 12;
}

/** Asks whether something will happen at all ("จะกลับมาเจอกันอีกไหม"). */
export function isWillItHappenQuestion(question: string): boolean {
  return /(?:ไหม|มั้ย|หรือเปล่า|รึเปล่า|หรือไม่)/.test(question) && /จะ|อีก/.test(question);
}

/** Love and partners: a timeline about them weighs ปัตนิ and ปุตตะ, not career. */
const RELATIONSHIP_PATTERN =
  /แฟน|คนรัก|ความรัก|เนื้อคู่|คู่ครอง|คู่รัก|สามี|ภรรยา|เมีย|ผัว|แต่งงาน|หย่า|เลิกกัน|เลิกรา|แยกทาง|คืนดี|กลับมา(?:เจอ|คบ|คืนดี|รัก)|ความสัมพันธ์|จีบ|คบ|อกหัก|เข้ากัน|โสด|คนคุย|กิ๊ก|นอกใจ|สมพงษ์|ดวงคู่|ชอบ(?:เขา|เธอ|เค้า)/;

export function isRelationshipQuestion(question: string): boolean {
  return RELATIONSHIP_PATTERN.test(question);
}

/** Whether the timeline should also look back over the years already lived. */
export function timelineIncludesPast(question: string): boolean {
  return /ที่ผ่านมา|ย้อนหลัง|ย้อนไป|เคยผ่าน|ตอนเด็ก|ทั้งชีวิต|ตลอดชีวิต/.test(question);
}

/**
 * "Which day is good for …?" — the model is asked to choose a date. Any
 * question naming a day to pick, or asking ช่วงไหน/เมื่อไหร่ดี within a named
 * short period, gets the days of that period walked (lib/day-scan). Without
 * this a period resolved to one sampled day and there was nothing to choose.
 */
const DAY_PICK_PATTERN =
  /วันไหน|วันใด|วันอะไรดี|วันดี|ฤกษ์|หาวัน|เลือกวัน|วันที่เหมาะ|วันที่ดี|ดีวันไหน|ควรเป็นวัน/;
/**
 * "ไปคำนวณทุกวันเลยสิ", "ไล่ดูทีละวัน", "เงินเข้าวันที่เท่าไหร่" — asking for
 * the days themselves. These went to a month's two-sample reading, which
 * answered that it had no daily data (Dec 2026).
 */
const DAILY_WALK_PATTERN =
  /(?:คำนวณ|ไล่|ดู|เช็[คก]|เดิน|สแกน|หา)\s*(?:ดู|ดวง|ดาว|ให้)?\s*(?:ให้|ไป)?\s*(?:ทุกวัน|ทีละวัน|รายวัน|วันต่อวัน)|วันที่\s*เท่า(?:ไหร่|ไร|ไร่)/;
const PERIOD_PICK_PATTERN = /ช่วงไหน|ช่วงใด|เดือนไหน|เดือนใด|เมื่อไหร่ดี|เมื่อไรดี|ตอนไหนดี|ช่วงที่เหมาะ|ช่วงที่ดี/;
const SHORT_PERIOD_PATTERN = /เดือนนี้|เดือนหน้า|สัปดาห์|อาทิตย์นี้|อาทิตย์หน้า|อีก\s*\d+\s*(วัน|เดือน)|\d+\s*เดือน|ปีนี้|ปีหน้า/;

/**
 * Life-scale timing — years, ages, turning points, milestones a day-by-day
 * walk cannot place. These stay with the life timeline (lib/life-timeline).
 */
const LIFE_SCALE_PATTERN =
  /ชีวิต|อายุเท่า|อายุกี่|ปีไหน|ปีอะไร|ปี\s*พ\.?ศ|จุดเปลี่ยน|พลิก|ดวงจะขึ้น|ดวงขึ้นตอน|ปีทอง|ช่วงทอง|แต่งงาน|มีลูก|มีบ้าน|รวยตอน|เกษียณ/;
/** "เกณฑ์" (a sign of an event) or a "when" asked about the coming days. */
const EVENT_SIGN_PATTERN = /เกณฑ์|ดวงจรดี|ดวงดี(วัน|ช่วง)|ได้เงิน|เงินเข้า|เงินก้อน|คุยงาน|เจรจา|ได้งาน|โชคลาภ|ลาภลอย/;
const WHEN_PATTERN = /เมื่อไหร่|เมื่อไร|ตอนไหน|ช่วงไหน|ช่วงใด|วันไหน|จากนี้|ต่อจากนี้|ข้างหน้า|เร็ว\s*ๆ\s*นี้|ช่วงนี้/;

/**
 * Whether to walk the coming days. The owner asks things like "ดวงผมมีเกณฑ์
 * ได้คุยงานไหม", "มีเกณฑ์ได้เงินเข้ามาเมื่อไหร่", "จากนี้วันไหนดวงจรดี" — they
 * used to get today's sky alone, or a years-long timeline.
 */
/**
 * "ตอนแรกที่ผมถาม ผมถามถึงวันไหน" asks about this chat, not for a new day:
 * read as a day-pick it walked the month and named a different date.
 */
const RECALL_PATTERN =
  /(?:ที่|เมื่อกี้|ตอนแรก|ก่อนหน้า|เคย)\s*(?:ผม|ฉัน|หนู|เรา|เค้า|เขา)?\s*(?:ถาม|บอก|เล่า|คุย|พิมพ์)|ที่คุยกัน|ที่หมอดู(?:ตอบ|บอก|ว่า)|คุณ(?:ตอบ|บอก)ว่า|ตอนแรกสุด/;

export function isRecallQuestion(question: string): boolean {
  return RECALL_PATTERN.test(question.trim());
}

export function isDayPickQuestion(question: string): boolean {
  const q = question.trim();
  if (isRecallQuestion(q)) return false;
  if (DAY_PICK_PATTERN.test(q) || DAILY_WALK_PATTERN.test(q)) return true;
  // "ปีหน้าเดือนไหนเหมาะแต่งงาน": a milestone, but inside a named year — walk
  // that year. Checked before LIFE_SCALE, which used to drop it to one day.
  if (PERIOD_PICK_PATTERN.test(q) && (SHORT_PERIOD_PATTERN.test(q) || calendarPeriod(q))) return true;
  if (LIFE_SCALE_PATTERN.test(q)) return false;
  // "มีเกณฑ์ได้เงินเมื่อไหร่" asks for a day; "ปีหน้าความรักมีเกณฑ์ดีไหม" asks
  // whether — a yes/no about the period, not a walk of its days.
  const yesNo = /(?:ไหม|มั้ย|หรือเปล่า|รึเปล่า|หรือไม่)\s*(?:ครับ|คะ|ค่ะ|คับ|จ้า|นะ)?\s*[?？]?\s*$/.test(q);
  const longPeriod = /ปีนี้|ปีหน้า|ครึ่งปี|[2-9๒-๙]\s*เดือน|สามเดือน|หกเดือน/.test(q);
  if (/เกณฑ์/.test(q) && !(yesNo && longPeriod)) return true;
  return EVENT_SIGN_PATTERN.test(q) && WHEN_PATTERN.test(q);
}

/** Longest window walked day by day; a longer ask is cut and says so. */
export const DAY_SCAN_MAX_DAYS = 400;
const DAY_SCAN_DEFAULT_DAYS = 60;

/**
 * The days to walk for a day-pick question, each at 09:00 Bangkok. `pinned` is
 * a วันจร the user picked; the walk starts there.
 */
export function dayScanDates(
  question: string,
  now = new Date(),
  pinned?: string | Date | null,
): { days: Date[]; truncated: boolean } {
  const q = question.trim();
  const p = partsOf(now);
  const at9 = (y: number, m: number, d: number) => bangkokCivilDate(y, m, d, "09:00");
  const pinnedAt = parseOverride(pinned);

  let start = at9(p.y, p.m, p.d);
  let end: Date;
  if (pinnedAt) {
    const pp = partsOf(pinnedAt);
    start = at9(pp.y, pp.m, pp.d);
    end = addCalendarDays(start, DAY_SCAN_DEFAULT_DAYS - 1);
  } else if (monthSpanOf(q)) {
    // "ช่วง 3 เดือนนี้" is three months, not the rest of this one.
    end = addCalendarDays(addCalendarMonths(start, monthSpanOf(q)!), -1);
  } else if (calendarPeriod(q, now)) {
    const period = calendarPeriod(q, now)!;
    start = period.start;
    end = period.end;
  } else if (/เดือนนี้/.test(q)) {
    end = addCalendarDays(addCalendarMonths(at9(p.y, p.m, 1), 1), -1);
  } else if (/ปีหน้า/.test(q)) {
    start = at9(p.y + 1, 1, 1);
    end = at9(p.y + 1, 12, 31);
  } else if (/ปีนี้/.test(q)) {
    end = at9(p.y, 12, 31);
  } else {
    const window = resolveTransitWindow(q, now);
    end =
      window.horizonAt && window.horizonAt.getTime() > start.getTime()
        ? window.horizonAt
        : addCalendarDays(start, DAY_SCAN_DEFAULT_DAYS - 1);
  }

  const days: Date[] = [];
  for (let d = start; d.getTime() <= end.getTime(); d = addCalendarDays(d, 1)) {
    if (days.length >= DAY_SCAN_MAX_DAYS) return { days, truncated: true };
    days.push(d);
  }
  return { days, truncated: false };
}
