import type { PlanetSignRow } from "@/types/chart";
import { computeChartAspects, houseFromSign } from "@/lib/chart-aspects";
import { HOUSE_NAMES, normalizeSignName, SIGNS } from "@/lib/chart-theme";
import { standardsText } from "@/lib/thai-dignity";

/**
 * The "ดาวที่เกี่ยวข้องกับเรื่องนี้" table is written by the model, and its
 * facts drifted between answers in one chat — พุธ "อุจจาภิมุข" in one, "ปกติ"
 * in the next (Dec 2026). Sign, house, standards and ทักษา are facts, so they
 * are written from the chart after the answer; only the role column is the
 * model's.
 */

const PLANET_NAMES = ["อาทิตย์", "จันทร์", "อังคาร", "พุธ", "พฤหัสบดี", "ศุกร์", "เสาร์", "ราหู", "เกตุ", "มฤตยู"];

type Layer = { rows: PlanetSignRow[]; taksa: Array<{ planet: string; taksa: string }> };

export type PlanetTableFacts = {
  lagna: string | null | undefined;
  natal: Layer;
  transit?: Layer | null;
};

function canonPlanet(raw: string): { planet: string; transit: boolean } | null {
  const cell = raw.replace(/\*\*/g, "").replace(/\([^)]*\)/g, "").replace(/^ดาว/, "").replace(/\s+/g, "").trim();
  const transit = /จร$/.test(cell);
  const name = cell.replace(/(?:จร|เดิม)$/, "").replace(/^พระ/, "").replace(/^พฤหัส$/, "พฤหัสบดี");
  return PLANET_NAMES.includes(name) ? { planet: name, transit } : null;
}

function splitRow(line: string): string[] {
  return line.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map((c) => c.trim());
}

export function fixPlanetTable(answer: string, facts: PlanetTableFacts): { text: string; changed: string[] } {
  const lagna = facts.lagna ? normalizeSignName(facts.lagna) : null;
  if (!lagna || !(SIGNS as readonly string[]).includes(lagna)) return { text: answer, changed: [] };
  const lines = answer.split("\n");
  const heading = lines.findIndex((l) => /^#{2,4}\s*ดาวที่เกี่ยวข้อง/.test(l.trim()));
  if (heading < 0) return { text: answer, changed: [] };
  let header = heading + 1;
  while (header < lines.length && !lines[header]!.trim().startsWith("|")) header++;
  if (header >= lines.length) return { text: answer, changed: [] };
  const cols = splitRow(lines[header]!);
  const col = (re: RegExp) => cols.findIndex((c) => re.test(c));
  const iPlanet = col(/^ดาว$/);
  const iSign = col(/ราศี/);
  const iStd = col(/มาตรฐาน/);
  const iTaksa = col(/ทักษา/);
  if (iPlanet < 0) return { text: answer, changed: [] };

  const changed: string[] = [];
  for (let n = header + 2; n < lines.length && lines[n]!.trim().startsWith("|"); n++) {
    const cells = splitRow(lines[n]!);
    const who = canonPlanet(cells[iPlanet] ?? "");
    if (!who) continue;
    const layer = who.transit ? facts.transit : facts.natal;
    const row = layer?.rows.find((r) => r.planet === who.planet);
    if (!layer || !row) continue;
    const sign = normalizeSignName(row.siderealSign);
    const house = houseFromSign(lagna, sign);
    const slot = layer.taksa.find((t) => t.planet === who.planet)?.taksa;
    const want: Array<[number, string]> = [
      [iSign, `${sign} · ภพ${HOUSE_NAMES[house - 1]}`],
      [iStd, standardsText(who.planet, sign)],
      [iTaksa, slot ? (who.transit && !slot.endsWith("จร") ? `${slot}จร` : slot) : "—"],
    ];
    for (const [i, value] of want) {
      if (i < 0 || i >= cells.length) continue;
      // "กรกฎ · ภพ 1 ตนุ" says the same as "กรกฎ · ภพตนุ".
      const same = (a: string) => a.replace(/\*\*|\s|\d/g, "");
      if (same(cells[i]!) !== same(value)) {
        changed.push(`${cells[iPlanet]}:${cells[i]}→${value}`);
        cells[i] = value;
      }
    }
    lines[n] = `| ${cells.join(" | ")} |`;
  }
  return { text: lines.join("\n"), changed };
}

/** "จันทร์ไม่ได้เล็งราหู" when the birth chart says they do. */
export type DeniedAspectIssue = { excerpt: string; truth: string };

const KIND_WORDS = "เล็ง|กุม|ร่วมเรือน|ตรีโกณ|จตุโกณ";

export function findDeniedAspects(answer: string, natal: PlanetSignRow[], lagna: string | null | undefined): DeniedAspectIssue[] {
  const aspects = computeChartAspects(natal, lagna);
  if (!aspects.length) return [];
  const has = (p1: string, p2: string, kind: string) => {
    const k = kind === "ร่วมเรือน" ? "กุม" : kind;
    return aspects.find(
      (a) => a.kind === k && ((a.a.name === p1 && a.b.name === p2) || (a.a.name === p2 && a.b.name === p1)),
    );
  };
  const body = `(?:ดาว|พระ)?(${PLANET_NAMES.join("|")}|พฤหัส|ลัคนา)(?!จร)(?:เดิม)?`;
  const patterns = [
    // "จันทร์ไม่ได้ทำมุมเล็งกับราหู"
    new RegExp(`${body}\\s*(?:ก็)?ไม่(?:ได้)?(?:มี)?(?:การ)?(?:ทำมุม|ทำ)?\\s*(${KIND_WORDS})\\s*(?:กับ|ถึง)?\\s*${body}`, "g"),
    // "ไม่มีดาวเสาร์เล็งลัคนา"
    new RegExp(`ไม่(?:ได้)?มี\\s*${body}\\s*(${KIND_WORDS})\\s*(?:กับ|ถึง)?\\s*${body}`, "g"),
  ];
  const out: DeniedAspectIssue[] = [];
  const seen = new Set<string>();
  for (const re of patterns) {
    for (const m of answer.matchAll(re)) {
      const p1 = m[1] === "พฤหัส" ? "พฤหัสบดี" : m[1]!;
      const p2 = m[3] === "พฤหัส" ? "พฤหัสบดี" : m[3]!;
      const hit = has(p1, p2, m[2]!);
      if (!hit || seen.has(m[0])) continue;
      seen.add(m[0]);
      const label = (p: string) => (p === "ลัคนา" ? "ลัคนา" : `${p}เดิม`);
      out.push({
        excerpt: m[0],
        truth: `ในพื้นดวง ${label(p1)}${hit.kind}${label(p2)}จริง (${hit.a.sign}–${hit.b.sign})`,
      });
    }
  }
  return out;
}

/**
 * Every follow-up in a Free chat ended with the same "…ในระดับ Pro" line
 * (Dec 2026 live run: four answers, four times). Once per chat is enough.
 */
export function dropRepeatedProLine(answer: string, priorAssistantTexts: string[]): string {
  if (!priorAssistantTexts.some((t) => /ระดับ\s*Pro/.test(t))) return answer;
  return answer
    .split(/\n{2,}/)
    .filter((p) => !(/ระดับ\s*Pro/.test(p) && !/^\*\*สรุป|^\||^#/.test(p.trim()) && p.length < 220))
    .join("\n\n");
}
