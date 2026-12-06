import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  CLASSICAL_PLANETS,
  classicalSuriyayatAt,
} from "@/server/horoscope/engine/newhora/formulas/classicalSuriyayat";
import { classicalPlanetRows } from "@/server/horoscope/engine/newhora/formulas/classicalPlanetRows";
import { SIGNS, normalizeSignName } from "@/lib/chart-theme";

/**
 * Every planet against the 100-year Suriyayat table (myhora's calendar,
 * 1941–2040, each day's sign at 24:00 UTC+06:42).
 *
 * Dec 2026: Lahiri plus fitted corrections topped out at 93.9% (Moon) to
 * 99.96% (Uranus); Mars was off by up to 7° around retrograde. The classical
 * method (classicalSuriyayat.ts) matches all 36,524 days for all ten planets.
 * Anything short of every day means the port or the clock broke.
 */
const DIR = "src/server/horoscope/engine/newhora/data/suryayat100/years";
const bare = (s: string) => normalizeSignName(s).replace(/์/g, "");
const signIndex = (s: string) => (SIGNS as readonly string[]).map(bare).indexOf(bare(s));

describe("สุริยยาตร์ดั้งเดิม vs ปฏิทินร้อยปี", () => {
  it("matches every day for all ten planets", () => {
    let days = 0;
    const misses: string[] = [];
    for (const f of fs.readdirSync(DIR).filter((x) => /^\d+\.json$/.test(x))) {
      const ce = Number(f.replace(".json", "")) - 543;
      const rows = JSON.parse(fs.readFileSync(path.join(DIR, f), "utf8")).days as Record<
        string,
        { planets: Record<string, string> }
      >;
      for (const [k, day] of Object.entries(rows)) {
        // Day rows only; one stray "05-21T18:31" key carries a time.
        if (!/^\d\d-\d\d$/.test(k)) continue;
        const [m, d] = k.split("-").map(Number);
        const rowEnd = new Date(Date.UTC(ce, m! - 1, d!, 24, 0) - (6 * 60 + 42) * 60_000);
        const arcs = classicalSuriyayatAt(rowEnd);
        days++;
        for (const p of CLASSICAL_PLANETS) {
          const want = day.planets[p];
          if (want && Math.floor(arcs[p] / 1800) !== signIndex(want)) misses.push(`${f} ${k} ${p}`);
        }
      }
    }
    expect(days).toBeGreaterThan(36_000);
    expect(misses.slice(0, 10)).toEqual([]);
  }, 60_000);

  it("reproduces myhora's degrees for 9 Dec 2569 10:09 to the arcminute", () => {
    // A's ตารางสมผุสดวงจร (Dec 2026); Bangkok civil time.
    const rows = classicalPlanetRows(new Date(Date.UTC(2026, 11, 9, 3, 9)));
    const at = (p: string) => {
      const r = rows.find((x) => x.planet === p)!;
      return `${bare(r.siderealSign)} ${Math.floor(r.degreeInSign!)}°${String(Math.floor((r.degreeInSign! % 1) * 60 + 1e-9)).padStart(2, "0")}′`;
    };
    expect(at("อังคาร")).toBe("สิงห 10°38′");
    expect(at("พุธ")).toBe("พิจิก 14°40′");
    expect(at("พฤหัสบดี")).toBe("สิงห 4°59′");
    expect(at("ศุกร์")).toBe("ตุลย 12°33′");
    expect(at("เสาร์")).toBe("มีน 7°25′");
  });
});
