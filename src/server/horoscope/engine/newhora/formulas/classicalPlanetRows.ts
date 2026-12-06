import type { PlanetSignRow } from '../types/astrology'
import { PLANETS } from '../data/astrologyConstants'
import { formatDegreeInSign, signFromSiderealLongitude } from './siderealPlanets'
import { classicalSuriyayatAt, type ClassicalPlanet } from './classicalSuriyayat'

/** Chart rows (sign + degree) for every planet, classical สุริยยาตร์. */
export function classicalPlanetRows(instant: Date): PlanetSignRow[] {
  const arcs = classicalSuriyayatAt(instant)
  return PLANETS.map((planet) => {
    const arc = arcs[planet as ClassicalPlanet]
    if (arc === undefined) return { planet, siderealSign: '—' }
    const { sign, degreeInSign } = signFromSiderealLongitude(arc / 60)
    return { planet, siderealSign: sign, degreeInSign, degreeText: formatDegreeInSign(degreeInSign) }
  })
}
