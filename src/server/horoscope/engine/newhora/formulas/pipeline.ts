/**
 * คำนวณครบวงจร: ปฏิทินร้อยปี → แคช (async) → สูตร (ลัคนาอันโตนาทีสามัญ + ลาหิรี + ทักษา)
 */

import type { BirthInput, PlanetSignRow } from '../types/astrology'
import type { PlaceCoords } from '../data/placeCoordinates'
import { PLANETS } from '../data/astrologyConstants'
import { birthAstroTime } from './birthMoment'
import { computeSiderealPlanets } from './siderealPlanets'
import { computeAntonathiSamrapLagna } from './antonathiSamrap'
import { computeTaksaFromBirth, type TaksaSlot } from './taksa'
import { lookupSuryayatSync, lookupLagnaSync } from './suryayat/lookup'
import { classicalPlanetRows } from './classicalPlanetRows'

export type PipelineSource =
  | 'suryayat-100-reference'
  | 'suryayat-100-year'
  | 'suryayat-cached'
  | 'formula-pipeline'

export interface PipelineResult {
  planets: PlanetSignRow[]
  lagna: string
  lagnaDegreeInSign?: number
  taksa: TaksaSlot[]
  source: PipelineSource
}

function signsToRows(signs: Record<string, { sign: string; degreeInSign?: number; degreeText?: string } | string>): PlanetSignRow[] {
  return PLANETS.map((planet) => {
    const v = signs[planet]
    if (typeof v === 'string') {
      return { planet, siderealSign: v }
    }
    return {
      planet,
      siderealSign: v?.sign ?? '—',
      degreeInSign: v?.degreeInSign,
      degreeText: v?.degreeText,
    }
  })
}

export function fromFormulaPipeline(input: BirthInput, place: PlaceCoords): {
  planets: PlanetSignRow[]
  lagna: string
  lagnaDegreeInSign: number
} {
  const time = birthAstroTime(input, place)
  const placements = computeSiderealPlanets(time)

  // ลัคนาอันโตนาทีสามัญ สมผุสอาทิตย์อุทัย — myhora's method; see antonathiSamrap.ts.
  const sun = placements.get('อาทิตย์')
  const lagnaResult = computeAntonathiSamrapLagna(time, place.lat, place.lon, sun?.siderealLongitude ?? 0)
  const lagnaDegreeInSign = lagnaResult.degreeInSign

  // Every planet from the classical สุริยยาตร์ method (classicalSuriyayat.ts):
  // it reproduces the 100-year table on every day 1941–2040 and myhora's
  // degrees to the arcminute. The Lahiri ephemeris above is for the lagna only.
  const planets = classicalPlanetRows(time.date)
  return { planets, lagna: lagnaResult.sign, lagnaDegreeInSign }
}

/**
 * Keep the Suriyayat sign as the authority. Formula degrees are attached only
 * when the independently calculated sign agrees, so an apparent degree can
 * never contradict the sign shown to the user.
 */
export function mergeVerifiedFormulaDegrees(
  suryayatRows: PlanetSignRow[],
  formulaRows: PlanetSignRow[],
): PlanetSignRow[] {
  return suryayatRows.map((row) => {
    const formula = formulaRows.find((candidate) => candidate.planet === row.planet)
    // กุมภ์ (table) and กุมภ (formula) are the same sign.
    const bare = (sign: string) => sign.replace(/์/g, '')
    if (!formula || bare(formula.siderealSign) !== bare(row.siderealSign)) return row
    return {
      ...row,
      degreeInSign: formula.degreeInSign,
      degreeText: formula.degreeText,
    }
  })
}

/** The table spells กุมภ์; keep that spelling for charts in its range. */
const tableSpelling = (sign: string) => (sign === 'กุมภ' ? 'กุมภ์' : sign)

export function computeFullChartSync(
  input: BirthInput,
  place: PlaceCoords,
): PipelineResult {
  const lookup = lookupSuryayatSync(input, place)
  if (lookup) {
    const formula = fromFormulaPipeline(input, place)
    // A pinned reference chart is myhora's own answer for that moment: its
    // signs as they are, with degrees only where the formula agrees. Every
    // other day the classical method reproduces the table's rows (all 36,525
    // at 24:00 UTC+06:42), and computes the birth minute itself. Taking the
    // table's sign and deciding change days by rule left 37 of 146,092 sampled
    // charts with a sign the method does not give at that minute and no degree
    // (midnight edges, and stations where the arithmetic dips across a sign
    // boundary for a few hours: ศุกร์ สิงห์ at 09:00 on 4 Aug 1943).
    const planets =
      lookup.source === 'reference'
        ? mergeVerifiedFormulaDegrees(signsToRows(lookup.signs), formula.planets)
        : formula.planets.map((row) => ({ ...row, siderealSign: tableSpelling(row.siderealSign) }))
    // The 100-year table carries planet signs for most days but a lagna for
    // few of them. The fallback here used to be a hard-coded 'เมษ', so every
    // birth on such a day got an Aries ascendant whatever the time — and every
    // house in the reading was counted from it. The antonathi formula computes
    // the real one from sunrise and birth time; use it.
    const lagna = lookupLagnaSync(input, place) ?? formula.lagna
    return {
      planets,
      lagna,
      lagnaDegreeInSign:
        formula.lagna === lagna ? formula.lagnaDegreeInSign : undefined,
      taksa: computeTaksaFromBirth(input),
      source:
        lookup.source === 'reference' ? 'suryayat-100-reference' : 'suryayat-100-year',
    }
  }

  const { planets: rawPlanets, lagna: rawLagna, lagnaDegreeInSign } = fromFormulaPipeline(input, place)
  const planets = rawPlanets

  return {
    planets,
    lagna: rawLagna,
    lagnaDegreeInSign,
    taksa: computeTaksaFromBirth(input),
    source: 'formula-pipeline',
  }
}
