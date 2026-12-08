import type { FeedbackValue } from "@prisma/client";
import { prisma } from "@/server/db";
import type { ReadingPromptTrace } from "@/types/reading-trace";

/**
 * "ตรง / ไม่ตรง" on answers, broken down so the admin can see WHERE readings
 * miss: by topic, plan, model, and whether the lagna sat minutes from the
 * next sign (then a miss may be the birth time, not the reading).
 *
 * An answer message and its reading share (userId, idempotencyKey); the
 * reading carries the category and the trace (plan, lagna edge).
 */

/** Recent verdicts considered; enough for the admin, bounded for the query. */
const WINDOW = 2000;
const MISSES_SHOWN = 50;

export type QualityRow = { key: string; label: string; up: number; down: number };
export type QualityMiss = {
  feedbackId: string;
  createdAt: string;
  question: string | null;
  answerExcerpt: string;
  reason: string | null;
  category: string | null;
  plan: string | null;
  modelId: string | null;
  lagna: string | null;
  lagnaEdge: { minutes: number; sign: string; earlier: boolean } | null;
  readingId: string | null;
};

export type EdgeBucket = "near" | "clear" | "unknown-time" | "no-data";
const EDGE_LABEL: Record<EdgeBucket, string> = {
  near: "ลัคนาใกล้รอยต่อ (≤15 นาที)",
  clear: "ลัคนาไม่ใกล้รอยต่อ",
  "unknown-time": "ไม่ทราบเวลาเกิด",
  "no-data": "คำตอบก่อนเก็บข้อมูลนี้",
};

export function edgeBucket(trace: Pick<ReadingPromptTrace, "natal"> | null): EdgeBucket {
  const natal = trace?.natal;
  if (!natal || natal.lagnaEdge === undefined) return "no-data";
  if (natal.birthTimeKnown === false) return "unknown-time";
  return natal.lagnaEdge ? "near" : "clear";
}

function tally(rows: { key: string; label: string; value: FeedbackValue }[]): QualityRow[] {
  const map = new Map<string, QualityRow>();
  for (const r of rows) {
    const row = map.get(r.key) ?? { key: r.key, label: r.label, up: 0, down: 0 };
    if (r.value === "UP") row.up++;
    else row.down++;
    map.set(r.key, row);
  }
  // Most "ไม่ตรง" first: that is where to look.
  return [...map.values()].sort((a, b) => b.down - a.down || b.up + b.down - (a.up + a.down));
}

function asTrace(json: unknown): ReadingPromptTrace | null {
  if (!json || typeof json !== "object") return null;
  const t = json as Partial<ReadingPromptTrace>;
  return t.version === 1 && t.natal ? (t as ReadingPromptTrace) : null;
}

export async function getFeedbackQuality() {
  const feedback = await prisma.messageFeedback.findMany({
    where: { message: { deletedAt: null } },
    orderBy: { createdAt: "desc" },
    take: WINDOW,
    select: {
      id: true,
      value: true,
      reason: true,
      createdAt: true,
      message: {
        select: {
          content: true,
          modelId: true,
          idempotencyKey: true,
          createdAt: true,
          conversationId: true,
          conversation: { select: { userId: true } },
        },
      },
    },
  });

  const keyed = feedback.filter((f) => f.message.idempotencyKey);
  const readings = keyed.length
    ? await prisma.horoscopeReading.findMany({
        where: {
          OR: keyed.map((f) => ({
            userId: f.message.conversation.userId,
            idempotencyKey: f.message.idempotencyKey!,
          })),
        },
        select: {
          id: true,
          userId: true,
          idempotencyKey: true,
          question: true,
          modelId: true,
          promptTraceJson: true,
          category: { select: { nameTh: true } },
        },
      })
    : [];
  const byKey = new Map(readings.map((r) => [`${r.userId}|${r.idempotencyKey}`, r]));

  const joined = feedback.map((f) => {
    const reading = f.message.idempotencyKey
      ? byKey.get(`${f.message.conversation.userId}|${f.message.idempotencyKey}`) ?? null
      : null;
    const trace = asTrace(reading?.promptTraceJson);
    return { f, reading, trace };
  });

  const byCategory = tally(joined.map(({ f, reading }) => ({
    key: reading?.category.nameTh ?? "—",
    label: reading?.category.nameTh ?? "ไม่พบหมวด",
    value: f.value,
  })));
  const byPlan = tally(joined.map(({ f, trace }) => ({
    key: trace?.plan ?? "—",
    label: trace?.plan ?? "ไม่ทราบ",
    value: f.value,
  })));
  const byModel = tally(joined.map(({ f, reading }) => {
    const model = f.message.modelId ?? reading?.modelId ?? "—";
    return { key: model, label: model === "—" ? "ไม่ทราบ" : model, value: f.value };
  }));
  const byLagnaEdge = tally(joined.map(({ f, trace }) => {
    const bucket = edgeBucket(trace);
    return { key: bucket, label: EDGE_LABEL[bucket], value: f.value };
  }));

  const misses: QualityMiss[] = joined
    .filter(({ f }) => f.value === "DOWN")
    .slice(0, MISSES_SHOWN)
    .map(({ f, reading, trace }) => ({
      feedbackId: f.id,
      createdAt: f.createdAt.toISOString(),
      question: reading?.question ?? null,
      answerExcerpt: f.message.content.slice(0, 280),
      reason: f.reason,
      category: reading?.category.nameTh ?? null,
      plan: trace?.plan ?? null,
      modelId: f.message.modelId ?? reading?.modelId ?? null,
      lagna: trace?.natal.lagna ?? null,
      lagnaEdge: trace?.natal.lagnaEdge ?? null,
      readingId: reading?.id ?? null,
    }));

  const up = feedback.filter((f) => f.value === "UP").length;
  return {
    considered: feedback.length,
    up,
    down: feedback.length - up,
    byCategory,
    byPlan,
    byModel,
    byLagnaEdge,
    misses,
  };
}

export type FeedbackQuality = Awaited<ReturnType<typeof getFeedbackQuality>>;
