/**
 * Everything a reading handed to the model, frozen with the reading so an
 * admin can prove afterwards which chart, which day, which doctrine and which
 * persona produced an answer — and check the answer against them.
 */
export type TracePlanet = { planet: string; sign: string };

export type TraceTemplate = { code: string; version: number } | null;

export type ReadingPromptTrace = {
  version: 1;
  createdAt: string;
  question: string;
  answerMode: "brief" | "detailed";
  plan: "FREE" | "PRO";
  /** natal = birth chart only; transit = birth chart + the day asked about. */
  intent: "natal" | "transit";
  window: {
    label: string;
    sampleAt: string;
    horizonAt: string | null;
    /** The user picked the date (modal / picker) rather than the system inferring it. */
    pickedByUser: boolean;
  };
  natal: {
    lagna: string;
    birthDisplay: string | null;
    source: string | null;
    planets: TracePlanet[];
    /** Absent on traces written before Dec 2026. */
    birthTimeKnown?: boolean;
    /** The lagna was this near the next sign (≤ 15 min), or null; absent before Dec 2026. */
    lagnaEdge?: { minutes: number; sign: string; earlier: boolean } | null;
  };
  transit: {
    lagna: string;
    asOf: string;
    source: string | null;
    planets: TracePlanet[];
  } | null;
  knowledge: {
    budgetChars: number;
    usedChars: number;
    chunks: Array<{
      title: string;
      chunkIndex: number;
      chunkCount: number;
      chars: number;
      score: number;
      /** A rule definition sent on every question (see DOCTRINE_RULE_TERMS). */
      pinned?: boolean;
    }>;
  };
  templates: {
    system: TraceTemplate;
    persona: TraceTemplate;
    format: TraceTemplate;
  };
  model: { provider: string; modelId: string } | null;
  /** House-lord claims in the answer that contradict the chart (lib/answer-facts). */
  factIssues?: Array<{ house: number; houseName: string; claimed: string; actual: string; excerpt: string }>;
  systemPrompt: string;
  userPrompt: string;
};
