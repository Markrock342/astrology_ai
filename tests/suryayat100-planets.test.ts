import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { MakeTime } from "astronomy-engine";
import { computeSiderealPlanets, signFromSiderealLongitude } from "@/server/horoscope/engine/newhora/formulas/siderealPlanets";
import { suriyayatPlanetLongitude } from "@/server/horoscope/engine/newhora/formulas/suriyayatPlanets";
import { normalizeSignName } from "@/lib/chart-theme";

/**
 * Planets against the 100-year Suriyayat table (1941–2040, the sign at each
 * day's end, 24:00 UTC+06:42). Audited Dec 2026 after Mars turned out wrong:
 * มฤตยู 99.96% (14 misses, all within 3′ of a boundary; shifting ±0.01–0.05°
 * only does worse), พุธ 99.07% (worst 59′), ศุกร์ 98.81% (worst 2°18′); the
 * rest in BOUNDS.
 */
const DIR = "src/server/horoscope/engine/newhora/data/suryayat100/years";
const bare = (s: string) => normalizeSignName(s).replace(/์/g, "");

type Audit = { n: number; misses: Array<{ day: string; offBoundary: number }> };

/** One pass over the table for every planet asked for. */
function audit(planets: string[]): Record<string, Audit> {
  const out = Object.fromEntries(planets.map((p) => [p, { n: 0, misses: [] } as Audit]));
  for (const f of fs.readdirSync(DIR).filter((x) => /^\d+\.json$/.test(x))) {
    const ce = Number(f.replace(".json", "")) - 543;
    const days = JSON.parse(fs.readFileSync(path.join(DIR, f), "utf8")).days as Record<string, { planets: Record<string, string> }>;
    for (const [k, day] of Object.entries(days)) {
      // Day rows only; one stray "05-21T18:31" key carries a time.
      if (!/^\d\d-\d\d$/.test(k)) continue;
      const [m, d] = k.split("-").map(Number);
      const when = new Date(Date.UTC(ce, m! - 1, d!, 24, 0) - (6 * 60 + 42) * 60_000);
      const t = MakeTime(when);
      const pl = computeSiderealPlanets(t);
      const sun = pl.get("อาทิตย์")!.siderealLongitude;
      for (const p of planets) {
        const want = day.planets[p];
        if (!want) continue;
        const lon = suriyayatPlanetLongitude(p, pl.get(p)!.siderealLongitude, sun, t.ut);
        out[p]!.n++;
        if (bare(signFromSiderealLongitude(lon).sign) !== bare(want)) {
          const inSign = lon % 30;
          out[p]!.misses.push({ day: `${f} ${k}`, offBoundary: Math.min(inSign, 30 - inSign) });
        }
      }
    }
  }
  return out;
}



/**
 * Floors and worst misses as measured in Dec 2026 — a guard against getting
 * worse, not a claim that these are right. Mercury and Venus miss on ingress
 * days, both directions, evenly over every decade, worst around stations; no
 * shift fixes them and plain Lahiri does far worse (พุธ 73%, ศุกร์ 90%).
 * Mars is plain Lahiri (myhora's degree on 9 Dec 2569 agrees within 5′), but
 * on 956 of its 1,057 miss days the table is ahead, by up to 7° near
 * retrograde: a constant shift gains only 0.26%, so matching it needs the
 * classical Suriyayat Mars, not a correction.
 */
const BOUNDS: Record<string, { minMatch: number; worstArcmin: number }> = {
  อาทิตย์: { minMatch: 0.991, worstArcmin: 40 },
  จันทร์: { minMatch: 0.938, worstArcmin: 270 },
  อังคาร: { minMatch: 0.97, worstArcmin: 430 },
  พุธ: { minMatch: 0.99, worstArcmin: 60 },
  พฤหัสบดี: { minMatch: 0.996, worstArcmin: 25 },
  ศุกร์: { minMatch: 0.988, worstArcmin: 140 },
  เสาร์: { minMatch: 0.997, worstArcmin: 20 },
  ราหู: { minMatch: 0.999, worstArcmin: 2 },
  เกตุ: { minMatch: 0.988, worstArcmin: 25 },
  มฤตยู: { minMatch: 0.9995, worstArcmin: 3 },
};
const result = audit(Object.keys(BOUNDS));
if (process.env.AUDIT_PRINT) {
  for (const [p, a] of Object.entries(result)) {
    const worst = Math.max(0, ...a.misses.map((x) => x.offBoundary * 60));
    console.log("AUDIT", p, a.n, a.misses.length, ((1 - a.misses.length / a.n) * 100).toFixed(3), "worst′", worst.toFixed(1));
  }
}

describe("ดาวเทียบปฏิทินร้อยปี", () => {
  for (const [planet, bound] of Object.entries(BOUNDS)) {
    it(`${planet}: ≥ ${(bound.minMatch * 100).toFixed(1)}% of days, misses only near a boundary`, () => {
      const a = result[planet]!;
      expect(a.n).toBeGreaterThan(36_000);
      expect(1 - a.misses.length / a.n).toBeGreaterThanOrEqual(bound.minMatch);
      for (const miss of a.misses) expect(miss.offBoundary * 60, miss.day).toBeLessThan(bound.worstArcmin);
    });
  }
});
