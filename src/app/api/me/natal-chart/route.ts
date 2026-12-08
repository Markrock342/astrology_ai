import { handle, ok } from "@/lib/http";
import { requireUser } from "@/server/auth/rbac";
import { prisma } from "@/server/db";
import { lagnaEdgeForChart } from "@/server/horoscope/engine/lagna-edge";
import {
  ensureNatalChartScrapeFirst,
  getNatalChart,
} from "@/server/horoscope/natal-chart-service";
import type { ChartJson } from "@/types/chart";

/** Return a scrape-first saved chart; repairs missing/stale charts synchronously. */
export async function GET() {
  return handle(async () => {
    const user = await requireUser();
    await ensureNatalChartScrapeFirst(user.id);
    const chart = await getNatalChart(user.id);
    // How close the lagna is to the next sign, for the chart page's notice.
    // Worked out here, not stored: no stored chart is rebuilt for it.
    const json = chart?.chartJson as ChartJson | null | undefined;
    if (json?.input && json.meta) {
      const profile = await prisma.birthProfile.findUnique({
        where: { userId: user.id },
        select: { birthTimeKnown: true },
      });
      json.meta.lagnaEdge = profile?.birthTimeKnown === false ? null : lagnaEdgeForChart(json);
    }
    return ok({ chart });
  });
}
