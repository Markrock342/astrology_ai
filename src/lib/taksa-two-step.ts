import type { BirthInputSnapshot } from "@/types/chart";
import {
  computeTaksaFromBirth,
  computeTransitTaksaByAge,
  formatTaksaDayHeading,
  resolveTaksaBirthDay,
  TAKSA_PLANET_NAMES,
} from "@/lib/taksa";

/**
 * ทักษา in two layers, kept apart.
 *
 * A (Dec 2026): the answers mixed ทักษากำเนิด with ทักษาจร. The prompt carried
 * both as separate lists and left it to the model to look a planet up in each,
 * so "Venus is ศรี" (birth) came out as "Venus is ศรีจร" (this year), and the
 * other way round. The team's method is two steps: first the birth ทักษา says
 * what a planet is for this person for life, then THIS YEAR's ทักษาจร — the
 * age year, from the birthday to the day before the next one — decides the
 * period. Both are looked up here, planet by planet.
 */
export type TaksaPlanetLayers = {
  planetNum: number;
  planet: string;
  /** Birth role, e.g. "ศรี"; null for Ketu (the centre has none). */
  natal: string | null;
  /** This age year's role, e.g. "กาลกิณีจร"; null when the planet has none. */
  transit: string | null;
  /** The next age year's role, when the period asked about passes the birthday. */
  transitNext?: string | null;
};

export type TaksaTwoLayers = {
  rows: TaksaPlanetLayers[];
  yangKao: number;
  /** First and last day of the age year (local calendar dates). */
  yearStart: { year: number; month: number; day: number };
  yearEnd: { year: number; month: number; day: number };
  birthDayHeading: string;
  centerIsBorivanTransit: boolean;
  /** The age year that begins inside the period, if one does. */
  next?: { yangKao: number; yearStart: { year: number; month: number; day: number } } | null;
};

const ORDER = [1, 2, 3, 4, 5, 6, 7, 8, 9] as const;

function ymd(d: Date) {
  return { year: d.getFullYear(), month: d.getMonth() + 1, day: d.getDate() };
}

/** The birthday on or before `asOf`, and the day before the next one. */
export function ageYearRange(
  birth: Pick<BirthInputSnapshot, "month" | "day">,
  asOf: Date,
): { start: Date; end: Date } {
  let y = asOf.getFullYear();
  let start = new Date(y, birth.month - 1, birth.day);
  if (start.getTime() > new Date(asOf.getFullYear(), asOf.getMonth(), asOf.getDate()).getTime()) {
    y -= 1;
    start = new Date(y, birth.month - 1, birth.day);
  }
  const next = new Date(y + 1, birth.month - 1, birth.day);
  const end = new Date(next.getFullYear(), next.getMonth(), next.getDate() - 1);
  return { start, end };
}

export function computeTaksaTwoLayers(input: BirthInputSnapshot, asOf: Date): TaksaTwoLayers {
  const natal = computeTaksaFromBirth(input);
  const transit = computeTransitTaksaByAge(input, asOf, true);
  const natalOf = new Map(natal.map((s) => [s.planetNum, s.taksa]));
  const transitOf = new Map(
    transit.slots.filter((s) => s.taksa).map((s) => [s.planetNum, s.taksa]),
  );
  // Year on ตากลาง: เกตุ carries บริวารจร (the grid's centre cell).
  if (transit.centerIsBorivanTransit) transitOf.set(9, "บริวารจร");

  const { start, end } = ageYearRange(input, asOf);
  return {
    rows: ORDER.map((n) => ({
      planetNum: n,
      planet: TAKSA_PLANET_NAMES[n] ?? String(n),
      natal: natalOf.get(n) ?? null,
      transit: transitOf.get(n) ?? null,
    })),
    yangKao: transit.yangKao,
    yearStart: ymd(start),
    yearEnd: ymd(end),
    birthDayHeading: formatTaksaDayHeading(resolveTaksaBirthDay(input), "natal"),
    centerIsBorivanTransit: transit.centerIsBorivanTransit,
  };
}

/**
 * The layers for a period. ทักษาจร turns on the birthday, so "ปีหน้า" holds two
 * sets; only the first used to be given, for the whole year (Dec 2026).
 */
export function computeTaksaForPeriod(input: BirthInputSnapshot, from: Date, end: Date): TaksaTwoLayers {
  const layers = computeTaksaTwoLayers(input, from);
  const { year, month, day } = layers.yearEnd;
  const birthday = new Date(year, month - 1, day + 1, 9);
  if (end.getTime() < birthday.getTime()) return layers;
  const after = computeTaksaTwoLayers(input, birthday);
  const role = new Map(after.rows.map((r) => [r.planetNum, r.transit]));
  return {
    ...layers,
    rows: layers.rows.map((r) => ({ ...r, transitNext: role.get(r.planetNum) ?? null })),
    next: { yangKao: after.yangKao, yearStart: after.yearStart },
  };
}

/** Planet → ทักษาจร in the period (both years' when it passes the birthday), for checking claims. */
export function transitRoleSlots(layers: TaksaTwoLayers): Array<{ planet: string; taksa: string }> {
  return layers.rows.flatMap((r) =>
    [r.transit, r.transitNext].filter((t): t is string => Boolean(t)).map((taksa) => ({ planet: r.planet, taksa })),
  );
}

/** Planet → what the answer's table shows: "ศรีจร", or "ศรีจร → เดชจร" across the birthday. */
export function transitRoleLabels(layers: TaksaTwoLayers): Array<{ planet: string; taksa: string }> {
  return layers.rows
    .filter((r) => r.transit)
    .map((r) => ({
      planet: r.planet,
      taksa: r.transitNext && r.transitNext !== r.transit ? `${r.transit} → ${r.transitNext}` : r.transit!,
    }));
}

const THAI_MONTH_SHORT = [
  "ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.",
  "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค.",
];

function thaiDate(d: { year: number; month: number; day: number }): string {
  return `${d.day} ${THAI_MONTH_SHORT[d.month - 1]} ${d.year + 543}`;
}

/** Planet name as the transit and natal tables spell it → its ทักษา layers. */
export function taksaLayersByPlanetName(layers: TaksaTwoLayers): Map<string, TaksaPlanetLayers> {
  const map = new Map<string, TaksaPlanetLayers>();
  for (const row of layers.rows) {
    map.set(row.planet, row);
    if (row.planet === "พฤหัสบดี") map.set("พฤหัส", row);
  }
  return map;
}

/** Short tag for a planet line: "กำเนิดเป็นศรี · ปีนี้เป็นกาลกิณีจร". */
export function taksaLayerTag(row: TaksaPlanetLayers | undefined): string | null {
  if (!row) return null;
  const parts = [
    row.natal ? `กำเนิดเป็น${row.natal}` : null,
    row.transit ? `ปีนี้เป็น${row.transit}` : null,
    row.transitNext && row.transitNext !== row.transit ? `หลังวันเกิดในช่วงนี้เป็น${row.transitNext}` : null,
  ].filter(Boolean);
  return parts.length ? parts.join(" · ") : null;
}

export function formatTaksaTwoStepForPrompt(layers: TaksaTwoLayers): string {
  const lines = [
    "[taksa_two_step] ทักษา 2 ชั้นของผู้ถาม (คำนวณแล้ว ห้ามไล่ใหม่ ห้ามสลับชั้น):",
    `ชั้น 1 ทักษากำเนิด (เกิด${layers.birthDayHeading}) — ต้นทุนติดตัวทั้งชีวิต บอกว่าดาวดวงนั้นเป็นคุณหรือโทษกับเจ้าชะตาโดยพื้น ชื่อในชั้นนี้ไม่มีคำว่า "จร"`,
    `ชั้น 2 ทักษาจรปีนี้ — ปีอายุย่างเข้า ${layers.yangKao} คือ ${thaiDate(layers.yearStart)} ถึง ${thaiDate(layers.yearEnd)} ` +
      "(นับจากวันเกิดถึงวันเกิดปีถัดไป ไม่ใช่ปีปฏิทิน) — ตัวชี้ขาดดีร้ายของช่วงที่ถาม" +
      (layers.centerIsBorivanTransit ? " · ปีนี้บริวารจรตกตากลาง (เกตุ)" : ""),
    ...(layers.next
      ? [
          `ช่วงที่ถามข้ามวันเกิด ทักษาจรจึงมี 2 ชุด: ก่อน ${thaiDate(layers.next.yearStart)} ใช้ 'ปีนี้' · ตั้งแต่ ${thaiDate(layers.next.yearStart)} (ย่างเข้า ${layers.next.yangKao}) ใช้ 'หลังวันเกิด' ` +
            "ต้องบอกผู้ถามว่าผลเปลี่ยนตั้งแต่วันเกิด และห้ามใช้ชุดเดียวตัดสินทั้งช่วง",
        ]
      : []),
    "ดาวแต่ละดวง:",
    ...layers.rows.map(
      (r) => `- ${r.planet}: กำเนิด ${r.natal ?? "—"} · ปีนี้ ${r.transit ?? "—"}${layers.next ? ` · หลังวันเกิด ${r.transitNext ?? "—"}` : ""}`,
    ),
    "วิธีใช้ทุกครั้งที่อ่านดวงช่วงเวลา: (1) แยกดูชั้น 1 ก่อน ว่าดาวของเรื่องที่ถามเป็นทักษาอะไรในดวงกำเนิด = พื้นเดิมหนุนหรือถ่วง " +
      "(2) แล้วชี้ขาดด้วยชั้น 2 ว่าดาวดวงเดียวกันปีนี้เป็นทักษาจรอะไร = ปีนี้ออกผลดีหรือร้าย " +
      "ถ้าสองชั้นขัดกัน ให้ชั้น 2 ตัดสินผลของช่วงนี้ แล้วบอกว่าพื้นเดิมช่วยผ่อนหรือซ้ำเติม " +
      "ห้ามเรียกทักษากำเนิดว่าจร และห้ามเอาทักษาจรไปอธิบายพื้นนิสัยทั้งชีวิต",
  ];
  return lines.join("\n");
}
