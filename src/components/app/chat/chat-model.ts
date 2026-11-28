import { type ChartJson } from "@/types/chart";
import { type FutureDatePromptTrigger } from "@/lib/reading-intent";

export type ThinkingPhase = "chart" | "memory" | "writing";

export type AnswerMode = "brief" | "detailed";

export type FeedbackValue = "up" | "down";

export type Message = {
  id: string;
  role: "user" | "assistant";
  content: string;
  modelId?: string;
  status?: "SUCCESS" | "FAILED" | "TIMEOUT" | "PENDING";
  chartSnapshot?: ChartJson | null;
  transitSnapshot?: ChartJson | null;
  /** What the answer was read from — "พื้นดวงเดิม", "ดวงจร … เทียบดวงเดิม". */
  basis?: string;
  /** Present only while PENDING — the handle the stop endpoint needs. */
  idempotencyKey?: string;
  summaryLine?: string;
  followUps?: string[];
  /**
   * The real DB row id, learned from the `done` event. Optimistic bubbles keep
   * their local id as the React key (swapping keys would remount and re-animate
   * the whole turn), so server-addressed actions read this instead.
   */
  serverId?: string;
  /** Row creation time — for a PENDING turn, when it actually started. */
  createdAt?: string;
  /** This user's own thumbs verdict, as the SERVER knows it. */
  feedback?: FeedbackValue;
  /** How long the finished turn took, server-measured (from the done event). */
  elapsedMs?: number;
  /** Ms from send to the first streamed character, measured on this client. */
  firstTokenMs?: number;
};

/**
 * The DB row id for a message, or undefined while it is still optimistic.
 * Edit/regenerate/retry must never send a `local-*`/`stream-*` id — the server
 * looks the row up by id and answers "ไม่พบข้อความผู้ใช้นี้".
 */
export function serverIdOf(m: Message): string | undefined {
  if (m.serverId) return m.serverId;
  if (
    m.id.startsWith("local-") ||
    m.id.startsWith("stream-") ||
    // Legacy threads are synthesised from a HoroscopeReading, not Message rows:
    // nothing can be addressed by these ids, so every action on them 404s.
    m.id.startsWith("legacy-")
  ) {
    return undefined;
  }
  return m.id;
}

export type ChatState =
  | "idle"
  | "processing"
  | "streaming"
  | "locked"
  | "no-quota"
  | "error";

export type PendingRetry = {
  question: string;
  idempotencyKey: string;
};

export type ScopeTarget = {
  slug: string;
  label: string;
  requiresPro: boolean;
};

export type SendOpts = {
  retryKey?: string;
  editUserMessageId?: string;
  regenerateAssistantMessageId?: string;
  purpose?: "category_intro";
  skipFutureDatePrompt?: boolean;
  transitDateOverride?: string;
};

export type PendingFutureDate = {
  question: string;
  options: SendOpts;
  initialDate: string;
  trigger: FutureDatePromptTrigger;
};

/** The handle needed to cancel an answer that is still generating. */
export type StopTarget = { threadId: string; idempotencyKey: string };
