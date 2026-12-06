/**
 * Classical สุริยยาตร์ planet longitudes: หรคุณ, มัธยม, and the table-driven
 * corrections, with every stage's truncation kept where the method puts it.
 *
 * Ported from kongesque/thai-astrology (MIT, Copyright (c) 2026 Kongesque),
 * src/engine/astro/suriyayatra.ts and math.ts, planets only (no ascendant,
 * calendar or sunrise). Its sources: J. C. Eade, "Rules for Interpolation in
 * the Thai Calendar" (JSS 88), Appendix A; Thanan and AstroNeemo's calculation
 * steps and correction tables.
 *
 * Why: the 100-year table (myhora's calendar) is computed this way, not from
 * modern ephemerides. Against it, Lahiri-based positions plateau at ~94% of
 * days for the Moon and ~97% for Mars (Dec 2026), because the classical
 * equations differ from the real sky by degrees.
 *
 * All longitudes are arcminutes, 0 ≤ x < 21600, sidereal as the method has them.
 */

const SHADOW_TABLE = [0, 244, 427, 488] as const;
const SUN_TABLE = [0, 35, 67, 94, 116, 129, 134] as const;
const MOON_TABLE = [0, 77, 148, 209, 256, 286, 296] as const;

export const CLASSICAL_PLANETS = [
  "อาทิตย์", "จันทร์", "อังคาร", "พุธ", "พฤหัสบดี", "ศุกร์", "เสาร์", "ราหู", "เกตุ", "มฤตยู",
] as const;
export type ClassicalPlanet = (typeof CLASSICAL_PLANETS)[number];

function modulo(value: number, divisor: number): number {
  const r = value % divisor;
  return r < 0 ? r + divisor : r === 0 ? 0 : r;
}

/** Integer-node table interpolation: scale before dividing, then floor once. */
function interpolateTableFloor(arc: number, step: number, table: readonly number[], scale: number): number {
  const index = Math.floor(arc / step);
  if (index >= table.length - 1) return table[table.length - 1]! * scale;
  const numerator = table[index]! * step + (arc - index * step) * (table[index + 1]! - table[index]!);
  return Math.floor((numerator * scale) / step);
}

function interpolate(arc: number, step: number, table: readonly number[]): number {
  const index = Math.floor(arc / step);
  if (index >= table.length - 1) return table[table.length - 1]!;
  return table[index]! + (arc / step - index) * (table[index + 1]! - table[index]!);
}

function quadrant(anomaly: number) {
  const a = modulo(anomaly, 21600);
  const q = Math.floor(a / 5400);
  const arc = [a, 10800 - a, a - 10800, 21600 - a][q]!;
  return { arc, coArc: 5400 - arc, direction: q < 2 ? -1 : 1, coDirection: q === 0 || q === 3 ? 1 : -1 };
}

function luminary(mean: number, anomaly: number, table: readonly number[]): number {
  const q = quadrant(anomaly);
  return modulo(mean + Math.floor(interpolate(q.arc, 900, table)) * q.direction, 21600);
}

type PlanetModel = {
  mean: number;
  primaryBase: number;
  anomalyOffset: number;
  denominator: number;
  scale?: number;
  fixed?: number;
};

// Floor or truncate at each stage in its own unit; never round only the result.
function correctedPlanet(model: PlanetModel, meanRavi: number): number {
  const primary = quadrant(model.primaryBase - model.anomalyOffset);
  const primaryNumerator = interpolateTableFloor(primary.arc, 1800, SHADOW_TABLE, 60);
  const coCorrection = Math.floor(interpolate(primary.coArc, 1800, SHADOW_TABLE) + 0.5);
  const denominator = model.denominator + Math.floor(coCorrection / 2) * primary.coDirection;
  const first = model.primaryBase + Math.floor((primaryNumerator * 60) / denominator) * primary.direction;
  const secondary = quadrant(modulo(first, 21600) - (model.fixed === undefined ? meanRavi : model.mean));
  const secondaryNumerator = interpolateTableFloor(secondary.arc, 1800, SHADOW_TABLE, 60);
  const sineCorrection = Math.floor(Math.floor(secondaryNumerator / 60 + 0.5) / 3);
  const scaledDenominator = model.fixed ?? Math.floor(denominator * (model.scale as number));
  const secondaryCoCorrection = Math.floor(interpolate(secondary.coArc, 1800, SHADOW_TABLE) + 0.5);
  const divisor = sineCorrection + scaledDenominator + secondaryCoCorrection * secondary.coDirection;
  if (denominator <= 0 || divisor <= 0) throw new RangeError("Invalid planetary correction denominator");
  return modulo(first + Math.floor((secondaryNumerator * 60) / divisor) * secondary.direction, 21600);
}

/** Gregorian civil date → Julian Day Number. */
export function civilJulianDay(year: number, month: number, day: number): number {
  const y = month > 2 ? year : year - 1;
  const m = month > 2 ? month + 1 : month + 13;
  const century = Math.floor(y / 100);
  return Math.floor(y * 365.25) + Math.floor(m * 30.6) + day + 1720997 - century + Math.floor(century / 4);
}

/** The year's เถลิงศก day and its time of day (Eade, Appendix A, A1). */
function thaloengSokReference(chulaSakarat: number): { horakhun: number; fractionalDaySeconds: number } {
  const horakhun = Math.floor((292207 * chulaSakarat + 373) / 800) + 1;
  const equationUnits =
    chulaSakarat * 207 +
    800 * (Math.trunc((chulaSakarat + 38) / 100) - Math.trunc((chulaSakarat + 2) / 4) - Math.trunc((chulaSakarat + 238) / 400)) -
    4427;
  return { horakhun, fractionalDaySeconds: equationUnits % 800 === 0 ? 0 : (equationUnits % 800) * 108 };
}

/**
 * Planet longitudes (arcminutes) for a civil date and local clock time, the
 * way the classical method reckons them.
 */
export function classicalSuriyayatLongitudes(input: {
  yearCe: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
}): Record<ClassicalPlanet, number> {
  const { yearCe, month, day, hour, minute } = input;
  const yearBe = yearCe + 543;
  const julianDayNumber = civilJulianDay(yearCe, month, day);
  const horakhun = julianDayNumber - 1954167;
  const hours = hour + minute / 60;
  const timeMinutes = hour * 60 + minute;
  const cs = yearBe - 1181;
  const thaloeng = thaloengSokReference(cs);
  const civilSeconds = timeMinutes * 60;
  const chulaSakarat =
    horakhun < thaloeng.horakhun || (horakhun === thaloeng.horakhun && civilSeconds <= thaloeng.fractionalDaySeconds) ? cs - 1 : cs;
  // 800 solar units a day; keep the numerator integral.
  const solarUnits = Math.floor((timeMinutes * 5) / 9);
  const solarCycleUnits = modulo((horakhun - 1) * 800 + solarUnits - 373, 292207);
  const solarLongitudeUnits = modulo((horakhun - 1) * 800 - 373, 292207) + solarUnits;
  const remainder = modulo(solarLongitudeUnits, 24350);
  const meanSun = modulo(
    Math.trunc(solarLongitudeUnits / 24350) * 1800 + Math.trunc(remainder / 811) * 60 + Math.trunc(modulo(remainder, 811) / 14) - 3,
    21600,
  );
  const meanRavi = modulo(meanSun - 23, 21600);
  const epoch = (chulaSakarat - (solarCycleUnits >= 364 ? 610 : 611)) * 21600 + meanRavi;
  const sun = luminary(meanSun, meanSun - 4800, SUN_TABLE);
  const lunarUnits = Math.trunc((hours * 703) / 24);
  const lunarCycle = modulo((horakhun - 1) * 703 + 650 + lunarUnits, 20760);
  const meanMoon = modulo(Math.floor(lunarCycle / 692) * 720 + Math.trunc(1.04 * modulo(lunarCycle, 692)) - 40 + meanSun, 21600);
  const apogeeDayIndex = modulo(horakhun - 1 - 621, 3232);
  const lunarAnomaly = Math.floor(((apogeeDayIndex * 1440 + timeMinutes) * 15) / 3232) + 2;
  const moon = luminary(meanMoon, meanMoon - lunarAnomaly, MOON_TABLE);
  const marsMean = modulo(Math.trunc(epoch / 2) + Math.floor((epoch * 16) / 505) + 5420, 21600);
  const mercuryMean = modulo(Math.trunc((epoch * 7) / 46) + Math.floor(epoch * 4) + 10642, 21600);
  const jupiterMean = modulo(Math.trunc(epoch / 12) + Math.floor(epoch / 1032) + 14297, 21600);
  const venusMean = modulo(Math.trunc((epoch * 5) / 3) - Math.floor((epoch * 10) / 243) + 10944, 21600);
  const saturnMean = modulo(Math.trunc(epoch / 30) + Math.floor((epoch * 6) / 10000) + 11944, 21600);
  const uranusMean = modulo(Math.trunc(epoch / 84) + Math.floor(epoch / 7224) + 16277, 21600);
  return {
    อาทิตย์: sun,
    จันทร์: moon,
    อังคาร: correctedPlanet({ mean: marsMean, primaryBase: marsMean, anomalyOffset: 7620, denominator: 2700, scale: 4 / 15 }, meanRavi),
    พุธ: correctedPlanet({ mean: mercuryMean, primaryBase: meanRavi, anomalyOffset: 13200, denominator: 6000, fixed: 1260 }, meanRavi),
    พฤหัสบดี: correctedPlanet({ mean: jupiterMean, primaryBase: jupiterMean, anomalyOffset: 10320, denominator: 5520, scale: 3 / 7 }, meanRavi),
    ศุกร์: correctedPlanet({ mean: venusMean, primaryBase: meanRavi, anomalyOffset: 4800, denominator: 19200, fixed: 660 }, meanRavi),
    เสาร์: correctedPlanet({ mean: saturnMean, primaryBase: saturnMean, anomalyOffset: 14820, denominator: 3780, scale: 7 / 6 }, meanRavi),
    มฤตยู: correctedPlanet({ mean: uranusMean, primaryBase: uranusMean, anomalyOffset: 7440, denominator: 38640, scale: 3 / 7 }, meanRavi),
    ราหู: modulo(15150 - modulo(Math.trunc(epoch / 20) + Math.floor(epoch / 265), 21600), 21600),
    // Thai Ketu has its own 679-day cycle; it is not Rahu + 180°.
    เกตุ: modulo(21600 - Math.trunc((modulo(horakhun - 1 - 344, 679) + hours / 24) * 21600 / 679), 21600),
  };
}

/**
 * Longitudes for an instant. The method runs on Bangkok local mean time
 * (UTC+06:42): myhora's calendar states its positions are "ณ 24:00น.
 * (UTC+06:42)", and that clock is the one under which the 100-year table and
 * this method agree on every day, 1941–2040.
 */
export function classicalSuriyayatAt(instant: Date): Record<ClassicalPlanet, number> {
  const t = new Date(instant.getTime() + (6 * 60 + 42) * 60_000);
  return classicalSuriyayatLongitudes({
    yearCe: t.getUTCFullYear(),
    month: t.getUTCMonth() + 1,
    day: t.getUTCDate(),
    hour: t.getUTCHours(),
    minute: t.getUTCMinutes(),
  });
}
