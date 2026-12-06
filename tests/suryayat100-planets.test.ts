import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { MakeTime } from "astronomy-engine";
import { computeSiderealPlanets, signFromSiderealLongitude } from "@/server/horoscope/engine/newhora/formulas/siderealPlanets";
import { suriyayatPlanetLongitude } from "@/server/horoscope/engine/newhora/formulas/suriyayatPlanets";
import { normalizeSignName } from "@/lib/chart-theme";

/**
 * มฤตยู against the 100-year Suriyayat table (1941–2040, the sign at each day's
 * end, 24:00 UTC+06:42). Audited Dec 2026 after Mars turned out wrong: Uranus
 * matches 36,510 of 36,524 days, and every miss sits within 3′ of a sign
 * boundary — rounding, not a bias (shifting ±0.01–0.05° only does worse).
 */
const DIR = "src/server/horoscope/engine/newhora/data/suryayat100/years";
const bare = (s: string) => normalizeSignName(s).replace(/์/g, "");

describe("มฤตยู vs ปฏิทินร้อยปี", () => {
  it("matches ≥ 99.9% of days, and only misses at a sign boundary", () => {
    let n = 0;
    const misses: Array<{ day: string; offBoundary: number }> = [];
    for (const f of fs.readdirSync(DIR).filter((x) => /^\d+\.json$/.test(x))) {
      const ce = Number(f.replace(".json", "")) - 543;
      const days = JSON.parse(fs.readFileSync(path.join(DIR, f), "utf8")).days as Record<string, { planets: Record<string, string> }>;
      for (const [k, day] of Object.entries(days)) {
        // Day rows only; "05-21T18:31" keys mark an ingress inside the day.
        if (!/^\d\d-\d\d$/.test(k)) continue;
        const want = day.planets["มฤตยู"];
        if (!want) continue;
        const [m, d] = k.split("-").map(Number);
        const when = new Date(Date.UTC(ce, m! - 1, d!, 24, 0) - (6 * 60 + 42) * 60_000);
        const t = MakeTime(when);
        const pl = computeSiderealPlanets(t);
        const lon = suriyayatPlanetLongitude("มฤตยู", pl.get("มฤตยู")!.siderealLongitude, pl.get("อาทิตย์")!.siderealLongitude, t.ut);
        n++;
        if (bare(signFromSiderealLongitude(lon).sign) !== bare(want)) {
          const inSign = lon % 30;
          misses.push({ day: `${f} ${k}`, offBoundary: Math.min(inSign, 30 - inSign) });
        }
      }
    }
    expect(n).toBeGreaterThan(36_000);
    expect(misses.length / n).toBeLessThan(0.001);
    for (const miss of misses) expect(miss.offBoundary * 60, miss.day).toBeLessThan(5);
  }, 60_000);
});
