import { type FeedbackValue } from "./chat-model";

export const FEEDBACK_KEY = "horasard:messageFeedback";

export const FEEDBACK_MIGRATED_KEY = "horasard:messageFeedbackMigrated:v1";

export function readFeedbackMap(): Record<string, FeedbackValue> {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(FEEDBACK_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const out: Record<string, FeedbackValue> = {};
    for (const [id, value] of Object.entries(parsed)) {
      if (value === "up" || value === "down") out[id] = value;
    }
    return out;
  } catch {
    return {};
  }
}

export function readMigratedFeedbackIds(): Set<string> {
  if (typeof window === "undefined") return new Set();
  try {
    const raw = window.localStorage.getItem(FEEDBACK_MIGRATED_KEY);
    const parsed = raw ? (JSON.parse(raw) as unknown) : [];
    return new Set(Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === "string") : []);
  } catch {
    return new Set();
  }
}

export function markFeedbackIdsMigrated(ids: string[]) {
  if (typeof window === "undefined" || ids.length === 0) return;
  const migrated = readMigratedFeedbackIds();
  for (const id of ids) migrated.add(id);
  window.localStorage.setItem(FEEDBACK_MIGRATED_KEY, JSON.stringify([...migrated]));
}
