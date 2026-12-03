import { ensurePlanetStandardsLoaded } from "@/server/catalog/planet-standards-service";
import { planetStandardsVersion } from "@/lib/planet-standards";
import { prisma } from "@/server/db";
import { normalizeSignName } from "@/lib/chart-theme";
import { CHART_MEMORY_VOCAB_VERSION } from "@/types/chart-memory";
import type { ChartJson } from "@/types/chart";
import type { UserChartMemoryJson } from "@/types/chart-memory";
import {
  deriveChartMemory,
  hashBirthInput,
} from "@/server/horoscope/engine/derive-chart-memory";

/** Persist / refresh derived memory for a user from a READY natal chart. */
export async function upsertChartMemory(
  userId: string,
  chart: ChartJson,
): Promise<UserChartMemoryJson> {
  const memory = deriveChartMemory(chart);
  await prisma.userChartMemory.upsert({
    where: { userId },
    create: {
      userId,
      memoryJson: memory as object,
      birthHash: memory.birthHash,
      source: memory.source ?? null,
      computedAt: new Date(memory.computedAt),
    },
    update: {
      memoryJson: memory as object,
      birthHash: memory.birthHash,
      source: memory.source ?? null,
      computedAt: new Date(memory.computedAt),
    },
  });
  return memory;
}

/**
 * Load memory for chat. Re-derives if missing or birth hash no longer matches.
 */
const bareSign = (sign: string) => normalizeSignName(sign).replace(/์/g, "");

/** Every chart planet sits in the same sign in the memory (memories without houses pass). */
export function planetsAgree(
  occupants: UserChartMemoryJson["houseOccupants"] | undefined,
  planets: ChartJson["planets"],
): boolean {
  if (!Array.isArray(occupants) || !occupants.length) return true;
  const signOf = new Map<string, string>();
  for (const h of occupants) {
    // No lagna: houses carry "—" and say nothing about the planet's sign.
    if (!h.sign || h.sign === "—") continue;
    for (const p of h.planets ?? []) signOf.set(p, bareSign(h.sign));
  }
  return planets.every((p) => {
    const remembered = signOf.get(p.planet);
    return remembered === undefined || remembered === bareSign(p.siderealSign);
  });
}

/** Labels this app no longer writes; their presence means a stale cache. */
const RETIRED_DIGNITY_LABELS = new Set(["สวักษ์", "นีจ"]);

export async function getOrRefreshChartMemory(
  userId: string,
  natalChart: ChartJson,
): Promise<UserChartMemoryJson> {
  const expectedHash = hashBirthInput(natalChart.input);
  const row = await prisma.userChartMemory.findUnique({ where: { userId } });
  const stored = row?.memoryJson as unknown as UserChartMemoryJson | undefined;
  const hasCurrentTaksa =
    Array.isArray(stored?.taksa) &&
    stored.taksa.length === 8 &&
    stored.taksa.every(
      (slot) =>
        typeof slot.planet === "string" && typeof slot.planetNum === "number",
    );
  // Chart memory is cached until the birth input changes, so a correction to
  // the words we write into it would otherwise never reach existing users.
  const hasRetiredWording = [...RETIRED_DIGNITY_LABELS].some((label) =>
    JSON.stringify(stored ?? null).includes(label),
  );
  // Memory is derived from the chart, so it must agree with it. A chart can be
  // recomputed with a different lagna while the birth input — the cache key —
  // stays the same (the fallback that forced 'เมษ' was one such case).
  const natalLagna = natalChart.chart?.lagna ?? natalChart.meta.lagna;
  // Same for the planets: Mars moved off the fitted Suriyayat correction
  // (Dec 2026) and some charts changed its sign with the lagna unchanged.
  const agreesWithChart =
    (!natalLagna || stored?.lagna === natalLagna) &&
    planetsAgree(stored?.houseOccupants, natalChart.planets);
  const currentVocabulary = stored?.vocabVersion === CHART_MEMORY_VOCAB_VERSION;
  // Lords and standards come from the team's table; a memory derived under an
  // older table is re-derived. (Memories from before the table carry none.)
  await ensurePlanetStandardsLoaded();
  const currentStandards = stored?.standardsVersion === planetStandardsVersion();
  if (
    stored &&
    row?.birthHash === expectedHash &&
    hasCurrentTaksa &&
    !hasRetiredWording &&
    agreesWithChart &&
    currentVocabulary &&
    currentStandards
  ) {
    return stored;
  }
  return upsertChartMemory(userId, natalChart);
}
