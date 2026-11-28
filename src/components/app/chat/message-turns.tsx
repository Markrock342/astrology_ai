"use client";

import type { Ref } from "react";
import { ExpandableRasiWheel } from "../expandable-rasi-wheel";
import { HoroscopeChartPanel } from "../horoscope-chart-panel";
import { ChartDisclosure } from "../chart-disclosure";
import { ChartEvidenceTable } from "../chart-evidence-table";
import { CopyMessageButton } from "../copy-message-button";
import { MessageActions } from "../message-actions";
import { SmoothStreamMarkdown } from "../smooth-stream-markdown";
import type { FeedbackValue, Message, ThinkingPhase } from "./chat-model";
import { ThinkingIndicator } from "./thinking-indicator";

/** The question, right-aligned. `anchorRef` marks the newest one, which scrolls to the top. */
export function UserTurn({
  m,
  editing,
  anchorRef,
  actionsId,
  onEdit,
}: {
  m: Message;
  editing: boolean;
  anchorRef?: Ref<HTMLDivElement>;
  /** Server id when edit/copy may show (not while busy, not for optimistic rows). */
  actionsId?: string;
  onEdit: () => void;
}) {
  return (
    <div
      ref={anchorRef}
      data-testid={anchorRef ? "turn-top" : undefined}
      className="animate-msg-in group flex scroll-mt-20 flex-col items-end md:scroll-mt-6"
    >
      <div
        className={`max-w-[min(85%,36rem)] overflow-hidden whitespace-pre-wrap break-words rounded-3xl px-4 py-2.5 text-base leading-7 text-[var(--foreground)] ${
          editing
            ? "bg-[var(--primary)]/10 ring-1 ring-[var(--primary)]/40"
            : "bg-[var(--surface-3)]"
        }`}
      >
        {m.content}
      </div>
      {actionsId ? (
        <MessageActions
          role="user"
          messageId={actionsId}
          content={m.content}
          canEdit
          onEdit={onEdit}
        />
      ) : null}
    </div>
  );
}

/** One answer: basis chip, charts, the text, its actions and follow-up chips. */
export function AssistantTurn({
  m,
  isFirstNatal,
  isLatestTransit,
  isStreamingTurn,
  isLatest,
  actionsId,
  showSuggestions,
  offerSummary,
  canRegenerate,
  thinkingPhase,
  turnStartedAt,
  emailGate,
  feedback,
  onRowAsk,
  onRegenerate,
  onRetry,
  onFeedback,
  onAsk,
}: {
  m: Message;
  /** Natal never changes, so its wheel stays on the first answer. */
  isFirstNatal: boolean;
  /** Transit is live per turn — only the newest one shows its wheel. */
  isLatestTransit: boolean;
  isStreamingTurn: boolean;
  isLatest: boolean;
  actionsId?: string;
  showSuggestions: boolean;
  offerSummary: boolean;
  canRegenerate: boolean;
  thinkingPhase: ThinkingPhase | null;
  turnStartedAt: number | null;
  emailGate: boolean;
  feedback: FeedbackValue | null;
  onRowAsk?: (prompt: string) => void;
  onRegenerate: () => void;
  onRetry: () => void;
  onFeedback: (value: FeedbackValue) => void;
  onAsk: (question: string) => void;
}) {
  const showCharts = isFirstNatal || isLatestTransit;
  return (
    <div className="animate-msg-in group">
      <div className="min-w-0 flex-1">
        {m.basis && m.content ? (
          <p className="mb-2 inline-flex max-w-full items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--surface-2)] px-2.5 py-1 text-[11px] text-[var(--muted)]">
            <span className="shrink-0 font-medium text-[var(--primary)]">อ่านจาก</span>
            <span className="truncate">{m.basis}</span>
          </p>
        ) : null}
        {showCharts && (
          <ChartDisclosure
            caption={isLatestTransit && m.transitSnapshot ? "ดวงเดิม + ดวงจร" : "ดวงเดิม"}
            lagna={
              (isLatestTransit
                ? m.transitSnapshot?.meta?.lagna
                : null) ?? m.chartSnapshot?.meta?.lagna
            }
          >
          <div className="flex flex-col gap-2">
            {isFirstNatal && m.chartSnapshot ? (
              <HoroscopeChartPanel
                natal={m.chartSnapshot}
                transit={isLatestTransit ? m.transitSnapshot : undefined}
              />
            ) : isLatestTransit && m.transitSnapshot ? (
              <div className="flex flex-wrap items-start gap-3">
                <ExpandableRasiWheel
                  chart={m.transitSnapshot}
                  size={168}
                  label="ดวงจร"
                  kind="transit"
                />
              </div>
            ) : null}
            {(isFirstNatal || isLatestTransit) && (
              <div
                className={
                  isFirstNatal && isLatestTransit
                    ? "grid items-start gap-3 md:grid-cols-2"
                    : undefined
                }
              >
                {isFirstNatal && m.chartSnapshot && (
                  <ChartEvidenceTable
                    chart={m.chartSnapshot}
                    mode="natal"
                    showAspects={false}
                    onRowAsk={onRowAsk}
                  />
                )}
                {isLatestTransit && m.transitSnapshot && (
                  <ChartEvidenceTable
                    chart={m.transitSnapshot}
                    mode="transit"
                    showAspects={false}
                    onRowAsk={onRowAsk}
                  />
                )}
              </div>
            )}
          </div>
          </ChartDisclosure>
        )}
        {isStreamingTurn && !m.content ? (
          <ThinkingIndicator
            phase={thinkingPhase}
            // The row's own createdAt is the only start time that
            // survives switching chats, remounting, or a reload.
            startedAt={
              m.createdAt
                ? Date.parse(m.createdAt)
                : (turnStartedAt ?? undefined)
            }
          />
        ) : (
          <>
            {m.summaryLine ? (
              <div className="mb-3 rounded-2xl border border-[var(--primary)]/25 bg-[var(--primary)]/8 px-3.5 py-2.5 text-[14px] leading-6 text-[var(--foreground)]">
                {m.summaryLine}
              </div>
            ) : null}
            <SmoothStreamMarkdown
              content={m.content}
              streaming={isStreamingTurn}
            />
          </>
        )}
        {!isStreamingTurn && m.content && (
          <div className="mt-1 flex flex-wrap items-center gap-1">
            {actionsId ? (
              <MessageActions
                role="assistant"
                messageId={actionsId}
                content={m.content}
                canRegenerate={canRegenerate}
                failed={m.status === "FAILED" || m.status === "TIMEOUT"}
                onRegenerate={onRegenerate}
                onRetry={m.status === "FAILED" || m.status === "TIMEOUT" ? onRetry : undefined}
                feedback={feedback}
                onFeedback={onFeedback}
                pinned={isLatest}
              />
            ) : (
              <CopyMessageButton text={m.content} />
            )}
          </div>
        )}
        {showSuggestions && !isStreamingTurn && m.status === "SUCCESS" ? (
          <div className="mt-4 flex flex-wrap gap-2">
            {/* A truncated answer told the user to TYPE "เล่าต่อ".
                Asking someone to type what a button should do is a
                button that doesn't exist yet — here it is. The
                notice text the server appends IS the signal. */}
            {/* Only on the newest answer: "เล่าต่อ" continues the
                latest question, so on an older cut answer it
                continued the wrong one. */}
            {isLatest &&
            (m.content.includes("เพดานของโหมดคำตอบ") || m.content.includes("ขาดกลางคำตอบ")) ? (
              <button
                type="button"
                disabled={emailGate}
                onClick={() => onAsk("เล่าต่อ")}
                className="press-scale rounded-full border border-[var(--primary)]/50 bg-[var(--primary)]/10 px-3.5 py-2.5 text-xs font-medium text-[var(--primary)] transition hover:bg-[var(--primary)]/20 disabled:cursor-not-allowed disabled:opacity-40 md:py-1.5"
              >
                เล่าต่อ ▸
              </button>
            ) : null}
            {(m.followUps ?? []).map((q) => (
              <button
                key={q}
                type="button"
                disabled={emailGate}
                onClick={() => onAsk(q)}
                className="press-scale max-w-full rounded-full border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2 text-left text-[13px] text-[var(--foreground)] transition hover:border-[var(--primary)]/60 hover:bg-[var(--surface-2)] disabled:cursor-not-allowed disabled:opacity-40"
              >
                {q}
              </button>
            ))}
            {/* Feedback: no gist at the end of a long chat. After
                two answers the newest one offers a summary of it all
                (an ordinary question — the server reads the thread). */}
            {isLatest && offerSummary ? (
              <button
                type="button"
                disabled={emailGate}
                onClick={() => onAsk("ช่วยสรุปใจความสำคัญของดวงจากที่คุยมาทั้งหมดในแชทนี้")}
                className="press-scale max-w-full rounded-full border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2 text-left text-[13px] text-[var(--foreground)] transition hover:border-[var(--primary)]/60 hover:bg-[var(--surface-2)] disabled:cursor-not-allowed disabled:opacity-40"
              >
                สรุปทั้งแชท
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}
