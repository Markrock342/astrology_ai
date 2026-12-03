import { formatDivisionalPosition, normalizeSignName } from "@/lib/chart-theme";
import "@/server/horoscope/engine/taksa-boundaries";
import { fillSamrapRows } from "@/lib/samrap-derive";
import { isVargottama } from "@/lib/chart-derivations";
import { standardsText } from "@/lib/thai-dignity";
import type { BirthInputSnapshot, ChartJson } from "@/types/chart";
import type { MyhoraNatalPlanet, MyhoraTriwaiCell } from "@/types/myhora";
import { SIGNS } from "@/server/horoscope/engine/newhora/data/astrologyConstants";
import { MYHORA_PLANET_NUM } from "@/server/horoscope/engine/myhora/sign-codes";
import {
  computeTransitTaksaByAge,
  computeTransitTaksaMethod1,
  formatTaksaDayHeading,
  resolveTaksaBirthDay,
} from "@/lib/taksa";
import {
  computeChartAspects,
  formatAspectsCompactForPrompt,
  formatAspectsForPrompt,
} from "@/lib/chart-aspects";
import { resolveLagnaDegreeInSign } from "@/lib/chart-derivations";

export type FormatChartOptions = {
  /** Heading for this chart block (natal vs transit). */
  title?: string;
  /** Prefer transit samrap rows from myhora when formatting a transit chart. */
  preferTransitSamrap?: boolean;
  /**
   * Birth input, needed for a transit block: ทักษาจร is walked by อายุย่างเข้า
   * from the natal บริวาร (the same grid the user sees), not by the transit
   * day's weekday.
   */
  natalInput?: BirthInputSnapshot;
  /**
   * The day this reading is about. ทักษาปีจร is walked to THIS date, so the
   * block always matches the 9-cell grid the user is looking at. Without it a
   * question about a picked future date quoted today's ทักษา instead.
   */
  taksaAsOf?: Date;
  /**
   * Leave this year's ทักษาจร out: the prompt carries it once, beside each
   * planet's birth ทักษา, in [taksa_two_step]. Three copies in three blocks
   * were part of what got the two layers mixed up.
   */
  omitTransitTaksa?: boolean;
};

const SIGN_INDEX = new Map(SIGNS.map((s, i) => [s, i]));

/** House 1–12 counted from lagna (Thai whole-sign). */
export function houseFromLagna(lagna: string, planetSign: string): number | null {
  // The 100-year table spells กุมภ์, this list กุมภ: every planet in
  // Aquarius used to get no house ("เสาร์: กุมภ์ เรือน—").
  const l = SIGN_INDEX.get(normalizeSignName(lagna) as (typeof SIGNS)[number]);
  const p = SIGN_INDEX.get(normalizeSignName(planetSign) as (typeof SIGNS)[number]);
  if (l === undefined || p === undefined) return null;
  return ((p - l + 12) % 12) + 1;
}



/**
 * ตรียางค์/นวางค์ for an engine planet, derived from its degree the same way
 * the chart table on screen does (chart-evidence-table → fillSamrapRows).
 * Without these the formula-path prompt carried sign and house only, and the
 * reading told the user "ไม่มีข้อมูลนวางค์" under a table that showed it.
 */
function engineDivisional(
  p: ChartJson["planets"][number],
  lagna: string | null,
): { triyang: string; nawamang: string; vargottama: boolean } | null {
  const deg = p.degreeInSign;
  if (deg == null || !Number.isFinite(deg)) return null;
  const zodiac = normalizeSignName(p.siderealSign);
  const row = fillSamrapRows(
    [
      {
        planet: p.planet,
        zodiac,
        degree: String(Math.floor(deg)),
        minute: String(Math.floor((deg % 1) * 60)),
      } as MyhoraNatalPlanet,
    ],
    lagna,
  )[0];
  return {
    triyang: formatDivisionalPosition(row.triyang) || "—",
    nawamang: formatDivisionalPosition(row.nawamang) || "—",
    vargottama: isVargottama(zodiac, row.nawamang),
  };
}

function divisionalText(d: ReturnType<typeof engineDivisional>): string | null {
  if (!d) return null;
  return `ตรียางค์ ${d.triyang} | นวางค์ ${d.nawamang}${d.vargottama ? " (วรโคตมนวางค์)" : ""}`;
}

/** The model read "8 : 1 : สิงห์" as "นวางค์ที่ 1" — the middle number is the sign lord. */
const DIVISIONAL_LEGEND =
  "รูปแบบช่องตรียางค์/นวางค์ = ส่วนที่ : เลขดาวเจ้าราศี : ราศี (เช่น 8 : 1 : สิงห์ = ส่วนที่ 8 อยู่ราศีสิงห์ เจ้าราศีคือดาว 1)";

function pad(s: string, n: number): string {
  const t = s.slice(0, n);
  return t + " ".repeat(Math.max(0, n - [...t].length));
}

function formatSamrapTable(rows: MyhoraNatalPlanet[]): string[] {
  const lines = ["ตารางสมผุสดวงกำเนิดฉบับเต็ม:"];
  for (const r of rows) {
    const deg =
      r.degree || r.minute
        ? `${r.degree || "0"}°${r.minute || "0"}'`
        : "—";
    lines.push([
      `- ${r.planet}: ราศี ${r.zodiac}, ${deg}, เรือน ${r.house || "—"}`,
      `ตรียางค์ ${formatDivisionalPosition(r.triyang) || "—"}, พิษ ${r.poison || "—"}, นวางค์ ${formatDivisionalPosition(r.nawamang) || "—"}${isVargottama(r.zodiac, r.nawamang) ? " (วรโคตมนวางค์)" : ""}`,
      `ฤกษ์:นาที ${r.rerk || "—"}, นักษัตร ${r.rerkName || "—"}, บาท ${r.baht || "—"}`,
      `ฤกษ์ ${r.rerk2 || "—"}, ฤกษ์ใหญ่ ${r.rerkBig || "—"}, เจ้าเรือน ${r.rerkOwner || "—"}`,
      `มาตรฐาน/เกณฑ์ ${r.rerkStandard || "—"}`,
    ].join(" | "));
  }
  return lines;
}

function formatTaksaSlots(
  label: string,
  dayHeading: string,
  slots: Array<{ taksa: string; planet: string; planetNum: number }>,
): string[] {
  if (!slots.length) return [];
  return [
    "",
    `${label} (${dayHeading}):`,
    ...slots.map((t) => `- ${t.taksa} = ${t.planet} (${t.planetNum})`),
  ];
}

function formatTriwaiGrid(
  label: string,
  grid: (MyhoraTriwaiCell | null)[][],
): string[] {
  if (!grid.length) return [];
  const lines = ["", `${label}:`];
  for (const row of grid) {
    for (const cell of row) {
      if (!cell) continue;
      const planet = MYHORA_PLANET_NUM[cell.planetNum] ?? String(cell.planetNum);
      const mark = cell.highlighted ? " ★" : "";
      lines.push(`- เรือน${cell.house}: ${planet} อายุ ${cell.ageRange}${mark}`);
    }
  }
  return lines;
}

function formatDateDetail(chart: ChartJson, kind: "natal" | "transit"): string[] {
  const detail =
    kind === "natal"
      ? chart.myhora?.dateDetailNatal
      : chart.myhora?.dateDetailTransit;
  if (!detail?.lines?.length) return [];
  const lines = detail.lines.filter((l) => l.type !== "place" && l.type !== "coords");
  if (!lines.length) return [];
  return ["", detail.title || (kind === "natal" ? "ดวงกำเนิด" : "ดวงจร"), ...lines.map((l) => `- ${l.text}`)];
}

/**
 * Turn chartJson into a readable Thai table for the AI prompt.
 * Prefer structured evidence rows when present.
 */
export function formatChartForPrompt(
  chart: ChartJson,
  options: FormatChartOptions = {},
): string {
  const title =
    options.title ??
    "[natal] พื้นดวง (ใช้ตารางนี้เท่านั้น ห้ามแต่งดาว)";

  const lagna = chart.chart?.lagna ?? chart.meta.lagna ?? "—";
  // On a transit table the lagna is the asker's own, used to count houses —
  // "ลัคนา: พฤษภ" under a transit date read as the sky's ascendant.
  const lines: string[] = [
    title,
    options.preferTransitSamrap ? `ลัคนาเดิมของผู้ถาม (ใช้นับเรือนของดาวจร): ${lagna}` : `ลัคนา: ${lagna}`,

    DIVISIONAL_LEGEND,
  ];

  if (chart.meta.birthDisplay) lines.push(`วันเวลา: ${chart.meta.birthDisplay}`);
  if (chart.meta.locationDisplay) lines.push(`สถานที่: ${chart.meta.locationDisplay}`);

  lines.push(...formatDateDetail(chart, options.preferTransitSamrap ? "transit" : "natal"));

  const samrap = options.preferTransitSamrap
    ? chart.myhora?.transitPlanets
    : chart.myhora?.natalPlanets;

  if (samrap?.length) {
    // The ดวงจร table from myhora has sign and degree only — derive the rest
    // so the model sees ตรียางค์/นวางศ์/ฤกษ์/มาตรฐาน for transit planets too.
    lines.push("", ...formatSamrapTable(fillSamrapRows(samrap, lagna === "—" ? null : lagna)));
  } else {
    lines.push(
      "",
      "ตารางตำแหน่งดาว:",
      `${pad("ดาว", 10)} | ${pad("ราศี", 8)} | ${pad("องศา", 10)} | ${pad("เรือน", 5)} | มาตรฐาน | ตรียางค์ | นวางค์`,
      `${"-".repeat(10)}-+-${"-".repeat(8)}-+-${"-".repeat(10)}-+-${"-".repeat(5)}-+-${"-".repeat(8)}`,
    );

    const rows = chart.planets.map((p) => {
      const house = houseFromLagna(lagna, p.siderealSign);
      return {
        planet: p.planet,
        sign: p.siderealSign,
        deg: p.degreeText ?? (p.degreeInSign != null ? `${p.degreeInSign.toFixed(1)}°` : "—"),
        house,
        dignity: standardsText(p.planet, p.siderealSign),
        divisional: divisionalText(engineDivisional(p, lagna === "—" ? null : lagna)),
      };
    });

    for (const r of rows) {
      lines.push(
        `${pad(r.planet, 10)} | ${pad(r.sign, 8)} | ${pad(r.deg, 10)} | ${pad(
          r.house != null ? String(r.house) : "—",
          5,
        )} | ${r.dignity}${r.divisional ? ` | ${r.divisional}` : ""}`,
      );
    }

    // Relations only for formula path (samrap already has house/nawamang).
    const sameSign = new Map<string, string[]>();
    for (const r of rows) {
      const list = sameSign.get(r.sign) ?? [];
      list.push(r.planet);
      sameSign.set(r.sign, list);
    }
    const coLocated = [...sameSign.entries()]
      .filter(([, planets]) => planets.length > 1)
      .map(([sign, planets]) => `${planets.join("+")} ใน${sign}`);

    lines.push("", "สัมพันธ์ดาว (จากตาราง):");
    lines.push(
      coLocated.length
        ? `- ดาวร่วมราศี: ${coLocated.join("; ")}`
        : "- ดาวร่วมราศี: ไม่มี",
    );
  }

  lines.push(
    ...formatAspectsForPrompt(
      computeChartAspects(
        chart.planets,
        lagna === "—" ? null : lagna,
        resolveLagnaDegreeInSign(chart),
      ),
    ),
  );

  const natalTaksa = chart.chart?.taksa ?? [];
  if (!options.preferTransitSamrap && natalTaksa.length) {
    lines.push(
      ...formatTaksaSlots(
        "ทักษากำเนิด",
        formatTaksaDayHeading(resolveTaksaBirthDay(chart.input), "natal"),
        natalTaksa,
      ),
    );
    const yearTransit = computeTransitTaksaByAge(
      chart.input,
      options.taksaAsOf ?? new Date(),
      true,
    );
    if (!options.omitTransitTaksa) lines.push(
      ...formatTaksaSlots(
        "ทักษาปีจร",
        `อายุย่างเข้า ${yearTransit.yangKao}${
          yearTransit.centerIsBorivanTransit ? " · บริวารจรที่ตากลาง" : ""
        }`,
        yearTransit.slots.filter((slot) => slot.taksa),
      ),
    );
  }
  if (options.preferTransitSamrap && !options.omitTransitTaksa) {
    if (options.natalInput) {
      const asOf =
        options.taksaAsOf ??
        new Date(chart.input.year, chart.input.month - 1, chart.input.day);
      const byAge = computeTransitTaksaByAge(options.natalInput, asOf, true);
      lines.push(
        ...formatTaksaSlots(
          "ทักษาจร",
          `อายุย่างเข้า ${byAge.yangKao} นับอายุจรตากลาง${
            byAge.centerIsBorivanTransit ? " · บริวารจรอยู่ตากลาง (เกตุ)" : ""
          }`,
          byAge.slots.filter((slot) => slot.taksa),
        ),
      );
    } else {
      const transitTaksa = computeTransitTaksaMethod1(chart.input);
      lines.push(
        ...formatTaksaSlots(
          "ทักษาจร",
          formatTaksaDayHeading(resolveTaksaBirthDay(chart.input), "transit"),
          transitTaksa,
        ),
      );
    }
  }

  if (chart.myhora?.triwaiNatal?.length) {
    lines.push(...formatTriwaiGrid("ตรีวัยพื้นดวง", chart.myhora.triwaiNatal));
  }
  if (options.preferTransitSamrap && chart.myhora?.triwaiTransit?.length) {
    lines.push(...formatTriwaiGrid("ตรีวัยดวงจร", chart.myhora.triwaiTransit));
  }

  if (chart.myhora?.summaryNatal && !options.preferTransitSamrap) {
    lines.push("", `สรุป: ${chart.myhora.summaryNatal}`);
  }
  if (chart.myhora?.summaryTransit && options.preferTransitSamrap) {
    lines.push("", `สรุปดวงจร: ${chart.myhora.summaryTransit}`);
  }

  return lines.join("\n");
}

/**
 * Compact natal block for follow-up turns — keeps [natal], planet positions,
 * and the divisional evidence users can ask about without the full
 * taksa/triwai tables (~10 lines vs ~50+).
 */
export function formatChartCompactForPrompt(
  chart: ChartJson,
  options: FormatChartOptions = {},
): string {
  const title =
    options.title ??
    "[natal] พื้นดวงจาก engine (ย่อ — ใช้ตำแหน่งดาวนี้เท่านั้น ห้ามแต่งดาว)";
  const lagna = chart.chart?.lagna ?? chart.meta.lagna ?? "—";
  // On a transit table the lagna is the asker's own, used to count houses —
  // "ลัคนา: พฤษภ" under a transit date read as the sky's ascendant.
  const lines: string[] = [
    title,
    options.preferTransitSamrap ? `ลัคนาเดิมของผู้ถาม (ใช้นับเรือนของดาวจร): ${lagna}` : `ลัคนา: ${lagna}`,

    DIVISIONAL_LEGEND,
  ];

  const samrap = options.preferTransitSamrap
    ? chart.myhora?.transitPlanets
    : chart.myhora?.natalPlanets;

  if (samrap?.length) {
    const rows = fillSamrapRows(samrap, lagna === "—" ? null : lagna);
    for (const r of rows) {
      lines.push(
        [
          `${r.planet}: ${r.zodiac} เรือน${r.house ?? "—"}`,
          `ตรียางค์ ${formatDivisionalPosition(r.triyang) || "—"}`,
          `นวางค์ ${formatDivisionalPosition(r.nawamang) || "—"}`,
          isVargottama(r.zodiac, r.nawamang) ? "วรโคตมนวางค์" : null,
          r.rerkStandard ? `มาตรฐาน ${r.rerkStandard}` : null,
        ]
          .filter(Boolean)
          .join(" | "),
      );
    }
  } else {
    for (const p of chart.planets) {
      const house = houseFromLagna(lagna, p.siderealSign);
      const dignity = standardsText(p.planet, p.siderealSign);
      const divisional = divisionalText(engineDivisional(p, lagna === "—" ? null : lagna));
      lines.push(
        `${p.planet}: ${p.siderealSign} เรือน${house ?? "—"} (${dignity})${divisional ? ` | ${divisional}` : ""}`,
      );
    }
  }

  lines.push(
    ...formatAspectsCompactForPrompt(
      computeChartAspects(
        chart.planets,
        lagna === "—" ? null : lagna,
        resolveLagnaDegreeInSign(chart),
      ),
    ),
  );

  return lines.join("\n");
}
