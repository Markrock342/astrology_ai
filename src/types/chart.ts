/**
 * Natal chart JSON stored in `NatalChart.chartJson`.
 * Shape matches newhora `AstrologyResult` (see docs/newhora-integration.md).
 */

export type BirthInputSnapshot = {
  day: number;
  month: number;
  year: number;
  time: string;
  country: string;
  province: string;
  district: string;
};

export type CalculationSettings = {
  calendar: "suryayat";
  ayanamsa: "lahiri";
  timeMethod: "antonathi_samrap_sunrise_local";
  rahuRule: "eight_signs_aquarius";
  taksaRahuLord: "mercury_night";
  /** `center` is retained only to read pre-fix cached JSON. */
  taksaCountFrom: "center" | "birth-weekday";
};

export type PlanetSignRow = {
  planet: string;
  siderealSign: string;
  degreeInSign?: number;
  degreeText?: string;
};

export type TaksaSlot = {
  taksa: string;
  planet: string;
  planetNum: number;
  index: number;
  /** Legacy pre-2026-08-24 cache field; never used for new calculations. */
  sign?: string;
};

/**
 * Minutes of birth time to the next lagna sign each way (null: none within
 * the search window). Computed when read, never stored (lagna-edge.ts).
 */
export type LagnaEdge = {
  lagna: string;
  earlierMinutes: number | null;
  earlierSign: string | null;
  laterMinutes: number | null;
  laterSign: string | null;
};

export type ChartSnapshot = {
  lagna: string;
  /** Degrees inside the lagna rasi, when known. */
  lagnaDegreeInSign?: number;
  taksa: TaksaSlot[];
};

export type CalculationSource =
  | "myhora-scrape"
  | "suryayat-100-reference"
  | "suryayat-100-year"
  | "suryayat-cached"
  | "formula-pipeline"
  | "ephemeris-fallback";

export type ChartJson = {
  input: BirthInputSnapshot;
  calculatedAt: string;
  settings: CalculationSettings;
  meta: {
    birthDisplay: string;
    locationDisplay: string;
    /** Rebuild cached charts when evidence/derivation rules change. */
    /** Bump CHART_EVIDENCE_VERSION when stored charts must be recomputed. */
    evidenceVersion?: number;
    calculationSource?: CalculationSource;
    lagna?: string;
    /** How a locally computed chart placed its lagna; see FORMULA_LAGNA_METHOD. */
    formulaLagna?: string;
    /** Why the myhora scrape was not used (short), when this chart fell back. */
    fallbackReason?: string;
    /** Added by the chart API when the birth time is known; not stored. */
    lagnaEdge?: LagnaEdge | null;
  };
  planets: PlanetSignRow[];
  chart?: ChartSnapshot;
  /** Structured myhora scrape tables (evidence for UI + AI). */
  myhora?: import("@/types/myhora").MyhoraTables;
};

/**
 * Stored natal charts are recomputed when their evidenceVersion is older.
 * 3: every district now resolves to its own coordinates (v2 used the
 *    province centre, which could shift the lagna by a sign).
 * 4: myhora is sent its numeric province/district ids — names left its
 *    dropdowns on Bangkok, so v3 charts were still computed for กรุงเทพฯ.
 * 5: the local fallback gave every birth on a day the 100-year table has no
 *    lagna for an Aries ascendant ('เมษ' hard-coded), whatever the time. Any
 *    chart built while the myhora scrape was down could carry it.
 */
export const CHART_EVIDENCE_VERSION = 5;

/**
 * How the local engine places the lagna. Locally computed charts made with an
 * earlier method are rebuilt (the unsourced antonathi table, then briefly the
 * sidereal ascendant — both 5–16° from myhora; v2–v4 had the Lahiri Sun or
 * the wrong local-time adjustment, 3–4° off in daytime). myhora charts are not: bumping
 * CHART_EVIDENCE_VERSION would rebuild those too, and with myhora unreachable
 * they would fall back to the local engine. v6 (2026-11-25) keeps the lagna
 * and rebuilds for the Thai Rahu (siderealPlanets.ts), which moved 25–47′.
 * v7 (2026-12-03) rebuilds for Mars: back on the Lahiri position, which is
 * myhora's (suriyayatPlanets.ts) — the fitted one was up to ~7° off.
 * v8 (2026-12-07) rebuilds for every planet: all ten now come from the
 * classical Suriyayat method (classicalSuriyayat.ts), which matches the
 * 100-year table on every day and myhora's degrees to the arcminute.
 * v9 (2026-12-07) rebuilds births in two windows: 00:00–00:17 Thai time (the
 * table row was taken by the Thai date, not the UTC+06:42 one) and the minutes
 * around each เถลิงศก (the epoch was a revolution off; classicalSuriyayat.ts).
 * v10 (2026-12-07) rebuilds for planets on table days: they now come from the
 * classical method at the birth minute, not the table's sign (pipeline.ts).
 * v11 (2026-12-07) rebuilds for two birthplaces: เมืองสุรินทร์ sat a degree of
 * longitude east (104.49° for 103.49°), and พะเยา without a district was cast
 * for Bangkok — both moved sunrise, so the lagna.
 */
export const FORMULA_LAGNA_METHOD = "antonathi-saman-v11";
