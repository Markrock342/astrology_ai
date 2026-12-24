/**
 * The few chart facts a question turns on, picked out for the model.
 *
 * The prompt carries every house's chain, every planet and every transit;
 * a fast model asked "เงินจะเข้าไหม" had to find the money houses itself, and
 * often quoted whatever came first (career, mostly). Here the asked houses'
 * sign, lord, where the lord sits, the planets inside and the transits on
 * them are set out first, as the reasons to use.
 */
import { HOUSE_MEANING, HOUSE_NAMES, houseFromLagna, normalizeSignName } from "@/lib/chart-theme";
import type { HouseChain } from "@/lib/house-chains";
import type { TransitNatalLink } from "@/lib/transit-to-natal";

type PlanetRow = { planet: string; siderealSign: string };

function houseLabel(house: number): string {
  const name = HOUSE_NAMES[house - 1];
  return name ? `ภพ ${house} ${name} (${HOUSE_MEANING[name]})` : `ภพ ${house}`;
}

/** Most transit planets worth naming as reasons. */
const MAX_TRANSIT_EVIDENCE = 5;

/**
 * A question about a period, in the order the team reads one (A, Dec 2026):
 * the moving planet, then what it touches in the birth chart, then ทักษาจร.
 * The block used to open each house on its natal lord with the transits last,
 * and answers about "ช่วงนี้ถึงสิ้นปี" came back reading the birth chart.
 */
function formatTransitEvidence(input: {
  focusHouses: number[];
  chains: HouseChain[];
  lagna: string;
  natalPlanets: PlanetRow[];
  links: TransitNatalLink[];
  taksaTag?: (planet: string) => string | null | undefined;
}): string[] {
  const { focusHouses, chains, lagna, natalPlanets, links, taksaTag } = input;
  const lords = new Map<string, number>();
  for (const house of focusHouses) {
    const lord = chains.find((c) => c.startHouse === house)?.steps[0]?.lord;
    if (lord && !lords.has(lord)) lords.set(lord, house);
  }
  const inside = new Set(
    natalPlanets.filter((p) => focusHouses.includes(houseFromLagna(lagna, p.siderealSign) ?? 0)).map((p) => p.planet),
  );
  // In the asked house first, then on its lord, its planets, the lagna. The
  // links come slowest planet first, which settles the rest.
  const score = (l: TransitNatalLink) =>
    (focusHouses.includes(l.natalHouse) ? 8 : 0) +
    (l.contacts.some((c) => lords.has(c.natalBody)) ? 4 : 0) +
    (l.contacts.some((c) => inside.has(c.natalBody)) ? 2 : 0) +
    (l.contacts.some((c) => c.natalBody === "ลัคนา") ? 1 : 0);
  const chosen = links
    .map((l, i) => ({ l, i, s: score(l) }))
    .sort((a, b) => b.s - a.s || a.i - b.i)
    .slice(0, MAX_TRANSIT_EVIDENCE);
  if (!chosen.length) return [];

  const lines = [
    "[answer_evidence] หลักฐานหลักของคำถามนี้ เรียงตามลำดับที่ต้องอ่าน: ดาวจร → สัมพันธ์กับพื้นดวงเดิม → ทักษาจร " +
      "(ใช้ข้อเหล่านี้เป็นเหตุผลหลัก 2–4 ข้อ แปลเป็นภาษาคนทั่วไป ถ้าดาวย้ายราศีระหว่างช่วง ดูวันจาก [transit_calendar]):",
  ];
  chosen.forEach(({ l }, n) => {
    const focus = focusHouses.includes(l.natalHouse) ? " (ภพของเรื่องที่ถาม)" : "";
    const contacts = [...l.contacts]
      .sort((a, b) => Number(lords.has(b.natalBody)) - Number(lords.has(a.natalBody)))
      .slice(0, 4)
      .map((c) => {
        const lordOf = lords.get(c.natalBody);
        return `${c.kind}${c.natalBody}เดิม${lordOf ? ` (เจ้าเรือน${HOUSE_NAMES[lordOf - 1]} เรื่องที่ถาม)` : ""}`;
      });
    const taksa = taksaTag?.(l.transitPlanet);
    lines.push(
      `- ข้อ ${n + 1}: ดาวจร = ${l.transitPlanet}จร อยู่ราศี${l.transitSign}` +
        ` → พื้นดวงเดิม = เข้า${houseLabel(l.natalHouse)}${focus}${contacts.length ? ` · ${contacts.join(" · ")}` : " · ไม่ทำมุมกับดาวเดิม"}` +
        (taksa ? ` → ทักษา = ${taksa}` : ""),
    );
  });
  const base = focusHouses.flatMap((house) => {
    const step = chains.find((c) => c.startHouse === house)?.steps[0];
    return step?.lordHouse ? [`${houseLabel(house)} เจ้าเรือน${step.lord} อยู่ภพ ${step.lordHouse} ${HOUSE_NAMES[step.lordHouse - 1]}`] : [];
  });
  if (base.length) lines.push(`- พื้นดวงของเรื่องที่ถาม (ใช้ประกอบเท่านั้น ห้ามใช้เปิดคำตอบ): ${base.join(" · ")}`);
  return lines;
}

export function formatAnswerEvidence(input: {
  focusHouses: number[];
  chains: HouseChain[];
  lagna: string | null | undefined;
  natalPlanets: PlanetRow[];
  /** Transit links for the period asked about, when it is a transit question. */
  transitLinks?: TransitNatalLink[] | null;
  /** Planet name → its two ทักษา layers. */
  taksaTag?: (planet: string) => string | null | undefined;
}): string[] {
  const lagna = input.lagna ? normalizeSignName(input.lagna) : null;
  if (lagna && input.transitLinks?.length) {
    return formatTransitEvidence({ ...input, lagna, links: input.transitLinks });
  }
  if (!lagna || !input.focusHouses.length || !input.chains.length) return [];
  const lines: string[] = [
    "[answer_evidence] หลักฐานหลักของคำถามนี้ (คัดจากข้อมูลด้านบนแล้ว — ใช้ข้อเหล่านี้เป็นเหตุผลหลัก 2–4 ข้อ " +
      "แปลเป็นภาษาคนทั่วไป และไม่ต้องไล่ภพอื่นที่ไม่เกี่ยวกับคำถาม):",
  ];
  for (const house of input.focusHouses) {
    const step = input.chains.find((c) => c.startHouse === house)?.steps[0];
    if (!step) continue;
    const lordAt = step.lordHouse
      ? `ไปอยู่${houseLabel(step.lordHouse)}${step.dignity && !["—", "ปกติ"].includes(step.dignity) ? ` เป็น${step.dignity}` : ""}`
      : "ไม่พบตำแหน่ง";
    const inside = input.natalPlanets
      .filter((p) => p.planet !== "เกตุ" && houseFromLagna(lagna, p.siderealSign) === house)
      .map((p) => p.planet);
    const facts = [
      `ราศี${normalizeSignName(step.sign)} เจ้าเรือนคือ${step.lord} ${lordAt}`,
      inside.length ? `ดาวเดิมในภพนี้: ${inside.join(" ")}` : "ไม่มีดาวเดิมในภพนี้",
    ];
    lines.push(`- ${houseLabel(house)}: ${facts.join(" · ")}`);
  }
  return lines.length > 1 ? lines : [];
}
