"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { DEFAULTS } from "@/config/constants";
import { FEATURES } from "@/config/features";
import { ChatThreadSkeleton } from "@/components/app/content-skeleton";
import { isCategoryLocked, useAppData, useCategory } from "./app-data-provider";
import { softNavigate, useChatRouteSearchParams } from "./chat-nav";
import { useMyUsage } from "@/hooks/use-my-usage";
import { type ChartJson } from "@/types/chart";
import { isCategoryIntroQuestion } from "@/lib/intake-survey";
import { UNIFIED_CHAT_CATEGORY_SLUG, detectMentionedCategories } from "@/lib/question-scope";
import { getCachedThread, prefetchThread, setCachedThread, type CachedChatMessage } from "./thread-cache";
import { ASK_FROM_CHART_EVENT, readAskFromChartDetail } from "@/lib/chat-navigation-links";
import { formatTransitNowLabel } from "@/lib/transit-label";
import { type Companion } from "@/lib/companions";
import { bangkokDateKey, CURRENT_PERIOD_PATTERN, type FutureDatePromptTrigger, suggestedFutureDateKey } from "@/lib/reading-intent";
import { type CmsChatUi } from "@/lib/cms-keys";
import { type ThinkingPhase, type AnswerMode, type FeedbackValue, type Message, serverIdOf, type ChatState, type PendingRetry, type ScopeTarget, type SendOpts, type PendingFutureDate, type StopTarget } from "./chat/chat-model";
import { RETRYABLE_ERRORS, ERROR_MESSAGES, parseApiJson, applyApiError } from "./chat/chat-errors";
import { FEEDBACK_KEY, readFeedbackMap, readMigratedFeedbackIds, markFeedbackIdsMigrated } from "./chat/feedback-storage";
import { ThinkingIndicator } from "./chat/thinking-indicator";
import { ErrorBanner } from "./chat/error-banner";
import { EmptyState, LockedState } from "./chat/empty-state";
import { ReadingContextBar } from "./chat/reading-context-bar";
import { AssistantTurn, UserTurn } from "./chat/message-turns";
import { type ComposerHandle, Composer } from "./chat/composer";

// Behind a click / a route flag — keep them out of the first dashboard chunk.
const NatalChartReferenceView = dynamic(
  () =>
    import("./natal-chart-reference-view").then(
      (mod) => mod.NatalChartReferenceView,
    ),
  { ssr: false, loading: () => <ChatThreadSkeleton /> },
);
const FutureDateModal = dynamic(
  () => import("./future-date-modal").then((mod) => mod.FutureDateModal),
  { ssr: false },
);

const DRAFT_KEY = "horasard:chatDraft";
/** One-shot question for a new chat, set by another page (see calendar). */
const ASK_HANDOFF_KEY = "horasard:askHandoff";

/** Survives React Strict Mode remounts so a category intro is not double-sent. */
const natalIntroStarted = new Set<string>();

/** Wall-clock helper kept outside the component so React purity lint ignores it. */
function nowMs(): number {
  return Date.now();
}

function recordFutureDatePromptOutcome(
  trigger: FutureDatePromptTrigger,
  action: "CONFIRMED" | "CANCELLED",
) {
  void fetch("/api/telemetry/future-date-prompt", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ trigger, action }),
    keepalive: true,
  }).catch(() => {
    // Product telemetry must never block or disturb the reading flow.
  });
}

const SCROLL_NEAR_BOTTOM_PX = 120;
/** Breathing room above the parked question. */
const TURN_TOP_GAP_PX = 12;

/** Height of whatever is stuck to the top of the page (the mobile header). */
function stickyTopOffset(): number {
  if (typeof document === "undefined") return 0;
  const header = document.querySelector<HTMLElement>("header.sticky");
  if (!header) return 0;
  const rect = header.getBoundingClientRect();
  return rect.top <= 1 ? rect.height : 0;
}
/** No stream delta for this long → treat the turn as stuck and recover. */
const STALE_TURN_MS = 45_000;
/** Abort the HTTP stream if no SSE arrives — fall back to background poll. */
const FETCH_STREAM_TIMEOUT_MS = 35_000;

export function ChatView({ chatUi }: { chatUi: CmsChatUi }) {
  const searchParams = useChatRouteSearchParams();
  const catSlug = searchParams.get("cat");
  const threadId = searchParams.get("thread");
  const showingNatalChart =
    searchParams.get("view") === "natal-chart" && !threadId;
  const {
    user,
    categories,
    refreshLight,
    pendingPayment,
    natalThreads,
    loading: appLoading,
  } = useAppData();
  const category = useCategory(catSlug);
  const locked = isCategoryLocked(category, user?.plan ?? "FREE");
  const hasPendingPayment = Boolean(pendingPayment);
  const { usage, refresh: refreshUsage } = useMyUsage();

  const [messages, setMessages] = useState<Message[]>([]);
  const [transitDateInput, setTransitDateInput] = useState("");
  // Who else is read in this thread's questions. Kept per thread for this tab
  // only, so switching threads never carries someone into another reading.
  const [companionsByThread, setCompanionsByThread] = useState<
    Record<string, Companion[]>
  >({});
  const companionKey = threadId ?? `new:${catSlug ?? ""}`;
  const companionsInput = companionsByThread[companionKey] ?? [];
  const setCompanionsInput = useCallback(
    (next: Companion[]) =>
      setCompanionsByThread((prev) => ({ ...prev, [companionKey]: next })),
    [companionKey],
  );
  // A new chat gets its thread id on the first send; the people picked
  // before it follow the thread (adjusted during render, not in an effect).
  // Move them from the key they were picked under: the same navigation can
  // also change the category (home page "new:" → "?thread=X&cat=self"), and
  // looking under the new category's key found nothing.
  const [companionFrom, setCompanionFrom] = useState({ threadId, key: companionKey });
  if (companionFrom.threadId !== threadId) {
    const pickedKey = companionFrom.key;
    setCompanionFrom({ threadId, key: companionKey });
    if (!companionFrom.threadId && threadId && !companionsByThread[threadId] && companionsByThread[pickedKey]?.length) {
      setCompanionsByThread((prev) => ({
        ...prev,
        [threadId]: prev[pickedKey]!,
        [pickedKey]: [],
      }));
    }
  } else if (companionFrom.key !== companionKey) {
    setCompanionFrom({ threadId, key: companionKey });
  }
  const [pendingFutureDate, setPendingFutureDate] =
    useState<PendingFutureDate | null>(null);
  const futureDateOutcomeHandledRef = useRef(false);
  const [feedbackById, setFeedbackById] = useState<
    Record<string, FeedbackValue>
  >({});
  const [feedbackError, setFeedbackError] = useState<string | null>(null);
  /**
   * Screen-reader announcement. The typewriter updates the DOM ~60×/sec, so an
   * aria-live region on the answer itself would machine-gun a screen reader with
   * fragments. Instead we announce the COMPLETE answer once, when the turn
   * settles — and nothing on thread load, so history is not read aloud.
   */
  const [liveAnnounce, setLiveAnnounce] = useState("");
  /** Newest tap per message wins — see setMessageFeedback. */
  const feedbackSeqRef = useRef<Map<string, number>>(new Map());
  const feedbackMigrationInFlightRef = useRef<Set<string>>(new Set());
  const [state, setState] = useState<ChatState>("idle");
  const [thinkingPhase, setThinkingPhase] = useState<ThinkingPhase | null>(
    null,
  );
  /**
   * Epoch ms this turn started, for the elapsed counter. Kept in state (not on
   * processingStartedAtRef) because the indicator reads it during render, and a
   * ref read there is neither reactive nor pure.
   */
  const [turnStartedAt, setTurnStartedAt] = useState<number | null>(null);
  const [errorText, setErrorText] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [scopeTarget, setScopeTarget] = useState<ScopeTarget | null>(null);
  const [scopeForwardingLabel, setScopeForwardingLabel] = useState<string | null>(
    null,
  );
  const [pendingRetry, setPendingRetry] = useState<PendingRetry | null>(null);
  const [loadingThread, setLoadingThread] = useState(false);
  const [threadLoadError, setThreadLoadError] = useState<string | null>(null);
  const [threadCategorySlug, setThreadCategorySlug] = useState<string | null>(
    null,
  );
  const [threadMode, setThreadMode] = useState<"NATAL" | "TRANSIT" | null>(
    null,
  );
  const [threadTransitLabel, setThreadTransitLabel] = useState<string | null>(
    null,
  );
  const [editingMessageId, setEditingMessageId] = useState<string | null>(null);
  const [showScrollFab, setShowScrollFab] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  // The question that opened the newest turn. A long answer used to stream past
  // the bottom edge, leaving the reader to scroll back up hunting for its first
  // line; instead this row is parked at the top of the viewport and the answer
  // fills the space below it.
  const turnTopRef = useRef<HTMLDivElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const composerBoxRef = useRef<HTMLDivElement | null>(null);
  const chatRootRef = useRef<HTMLDivElement | null>(null);
  const [turnSpacer, setTurnSpacer] = useState(0);
  // The composer owns its text so typing never re-renders the thread; the
  // parent reaches in through this handle to prefill, clear, read and focus.
  const composerRef = useRef<ComposerHandle>(null);
  const isNearBottomRef = useRef(true);
  const streamTimer = useRef<number | null>(null);
  const conversationIdRef = useRef<string | null>(threadId);
  const streamAbortRef = useRef<AbortController | null>(null);
  const assembledRef = useRef("");
  // Stopping is an explicit server call, not just an aborted fetch: dropping the
  // connection has to let the answer finish in the background (so a refresh
  // never strands it as "generating"), while stop must actually cancel the model.
  const [inFlight, setInFlight] = useState<StopTarget | null>(null);
  const [stopping, setStopping] = useState(false);
  // A send owns the message list for its thread. Creating a thread rewrites the
  // URL, which wakes the loader below — and the just-created thread comes back
  // empty, because the turn is still being persisted. Without this guard that
  // empty response overwrites the optimistic bubbles and the answer streams into
  // a message that no longer exists, leaving a blank chat.
  const sendingThreadRef = useRef<string | null>(null);
  /** Which thread the on-screen `messages` array actually belongs to. */
  const messagesThreadRef = useRef<string | null>(threadId);
  const processingStartedAtRef = useRef<number | null>(null);
  const lastDeltaAtRef = useRef<number | null>(null);
  const explicitStopRef = useRef(false);

  async function stopStreaming(target: StopTarget | null) {
    if (!target || stopping) return;
    setStopping(true);
    explicitStopRef.current = true;
    // Instant UI: cut the local stream and keep whatever already arrived.
    streamAbortRef.current?.abort();
    const partial = assembledRef.current.trim();
    const assistantId = `stream-${target.idempotencyKey}`;
    setMessages((prev) =>
      prev.map((m) =>
        m.id === assistantId || m.idempotencyKey === target.idempotencyKey
          ? {
              ...m,
              content:
                partial ||
                m.content ||
                "หยุดการทำนายแล้ว",
              status: "SUCCESS",
              idempotencyKey: target.idempotencyKey,
            }
          : m,
      ),
    );
    setState("idle");
    setInFlight(null);
    try {
      await fetch(`/api/conversations/${target.threadId}/stop`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ idempotencyKey: target.idempotencyKey }),
        // The UI already settled optimistically, so this call is best-effort —
        // but without a deadline a hung request left `stopping` true forever,
        // and the Stop button never came back for the rest of the session.
        signal: AbortSignal.timeout(8_000),
      });
    } catch {
      /* server stop is best-effort — UI already settled */
    } finally {
      setStopping(false);
    }
  }
  const usageRefreshRef = useRef(refreshUsage);
  useEffect(() => {
    usageRefreshRef.current = refreshUsage;
  }, [refreshUsage]);

  useEffect(() => {
    conversationIdRef.current = threadId;
  }, [threadId]);

  useEffect(() => {
    function onAsk(event: Event) {
      const prompt = readAskFromChartDetail(event);
      if (!prompt) return;
      setEditingMessageId(null);
      composerRef.current?.setValue(prompt);
      window.localStorage.setItem(DRAFT_KEY, prompt);
      composerRef.current?.focus();
    }
    window.addEventListener(ASK_FROM_CHART_EVENT, onAsk);
    return () => window.removeEventListener(ASK_FROM_CHART_EVENT, onAsk);
  }, []);

  // Hydrate thumbs from localStorage once on mount.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- localStorage hydrate
    setFeedbackById(readFeedbackMap());
    // The draft itself is restored by Composer on its own mount, so it also
    // survives opening the natal reference view (which unmounts the composer).
  }, []);

  const usageRemainingPercent =
    usage?.remainingPercent ?? user?.usageRemainingPercent;
  const usageRemainingQuestions = usage?.remainingQuestions ?? user?.usageRemainingQuestions;

  /**
   * Record a thumbs verdict — and actually TELL the server about it.
   *
   * This used to write to localStorage and stop there, so a user could tell us an
   * answer was wrong and we would never find out: the only direct read we have on
   * answer quality died in their browser. localStorage is now just the optimistic
   * cache; the database is the record.
   *
   * Tapping the same thumb again withdraws the verdict, which is what people
   * expect and also the only way to undo a misclick.
   */
  /**
   * Adopt the server's verdicts for a freshly loaded thread.
   *
   * localStorage was the only store, so a thumb pressed on a phone was invisible
   * on a laptop and clearing site data silently un-voted everything. It is a
   * cache now; the database is the record, and the record wins.
   */
  function hydrateFeedback(loaded: Message[]) {
    const cached = readFeedbackMap();
    const migrated = readMigratedFeedbackIds();
    const legacyVotes: Array<{ messageId: string; value: FeedbackValue }> = [];
    for (const message of loaded) {
      const sid = serverIdOf(message);
      if (!sid) continue;
      if (message.feedback) {
        migrated.add(sid);
      } else if (
        cached[sid] &&
        !migrated.has(sid) &&
        !feedbackMigrationInFlightRef.current.has(sid)
      ) {
        feedbackMigrationInFlightRef.current.add(sid);
        legacyVotes.push({ messageId: sid, value: cached[sid] });
      }
    }

    // Authoritative for the messages in this thread: adopt the server's verdict
    // AND drop any local verdict the server no longer has (withdrawn on another
    // device). Verdicts for messages NOT in this payload are left untouched.
    setFeedbackById((prev) => {
      const map = { ...prev };
      let changed = false;
      for (const m of loaded) {
        const sid = serverIdOf(m);
        if (!sid) continue;
        if (m.feedback) {
          if (map[sid] !== m.feedback) {
            map[sid] = m.feedback;
            changed = true;
          }
        } else if (cached[sid] && !migrated.has(sid)) {
          map[sid] = cached[sid];
        } else if (sid in map) {
          delete map[sid];
          changed = true;
        }
      }
      if (!changed) return prev;
      window.localStorage.setItem(FEEDBACK_KEY, JSON.stringify(map));
      return map;
    });
    markFeedbackIdsMigrated([...migrated]);

    // Older releases stored thumbs only in localStorage. Move any surviving
    // verdicts into the database once so the admin dashboard can see them.
    for (const vote of legacyVotes) {
      void fetch(`/api/messages/${vote.messageId}/feedback`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ value: vote.value === "up" ? "UP" : "DOWN" }),
      })
        .then((response) => {
          if (!response.ok) throw new Error(String(response.status));
          markFeedbackIdsMigrated([vote.messageId]);
        })
        .catch(() => {
          setFeedbackError("ย้ายฟีดแบ็กเก่าไม่สำเร็จ — เปิดแชทนี้ใหม่เพื่อลองอีกครั้ง");
        })
        .finally(() => {
          feedbackMigrationInFlightRef.current.delete(vote.messageId);
        });
    }
  }

  function setMessageFeedback(messageId: string, value: FeedbackValue) {
    const previous = feedbackById[messageId] ?? null;
    const next = previous === value ? null : value;

    // Tap twice quickly and two requests are in flight at once. Whichever
    // RESOLVES last used to win, so a late rollback from the first tap could
    // re-apply a verdict the second tap had just withdrawn — leaving the UI
    // showing a vote the database does not have. Only the newest tap per message
    // is allowed to touch the state.
    const seq = (feedbackSeqRef.current.get(messageId) ?? 0) + 1;
    feedbackSeqRef.current.set(messageId, seq);
    const isStale = () => feedbackSeqRef.current.get(messageId) !== seq;

    setFeedbackById((prev) => {
      const map = { ...prev };
      if (next) map[messageId] = next;
      else delete map[messageId];
      window.localStorage.setItem(FEEDBACK_KEY, JSON.stringify(map));
      return map;
    });
    setFeedbackError(null);

    void (async () => {
      try {
        const res = await fetch(`/api/messages/${messageId}/feedback`, {
          method: next ? "POST" : "DELETE",
          headers: { "Content-Type": "application/json" },
          ...(next
            ? { body: JSON.stringify({ value: next === "up" ? "UP" : "DOWN" }) }
            : {}),
        });
        if (res.ok) {
          markFeedbackIdsMigrated([messageId]);
          return;
        }
        throw new Error(String(res.status));
      } catch {
        if (isStale()) return;
        // The server did not take it, so the UI must not claim it did — and it
        // must SAY so. A thumb that lights up and silently pops back off is
        // indistinguishable from a dead button, and the user just concludes the
        // feature is broken and stops telling us anything.
        setFeedbackById((prev) => {
          const map = { ...prev };
          if (previous) map[messageId] = previous;
          else delete map[messageId];
          window.localStorage.setItem(FEEDBACK_KEY, JSON.stringify(map));
          return map;
        });
        setFeedbackError("บันทึกฟีดแบ็กไม่สำเร็จ — ลองใหม่อีกครั้ง");
      }
    })();
  }

  // Load past thread when ?thread= is set — soft switch from cache first.
  useEffect(() => {
    if (!threadId) return;
    // Stand down only while this thread's OWN bubbles are the ones on screen.
    // Keying the guard on the send alone meant that leaving a streaming thread
    // and coming back never reloaded it — the list still held the other
    // conversation's messages, so you saw the wrong chat under this URL.
    if (
      sendingThreadRef.current === threadId &&
      messagesThreadRef.current === threadId
    ) {
      return;
    }
    let alive = true;
    messagesThreadRef.current = threadId;

    const cached = getCachedThread(threadId);
    if (cached?.messages?.length) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setMessages(cached.messages as Message[]);
      setThreadCategorySlug(cached.categorySlug ?? null);
      setThreadMode(cached.mode === "TRANSIT" ? "TRANSIT" : "NATAL");
      if (cached.mode === "TRANSIT" && cached.transitDate) {
        setThreadTransitLabel(
          formatTransitNowLabel(cached.transitDate) ??
            cached.transitTime ??
            null,
        );
      }
      setLoadingThread(false);
      setThreadLoadError(null);
      const pending = cached.messages.some(
        (m) => m.role === "assistant" && m.status === "PENDING",
      );
      setState(pending ? "processing" : "idle");
    } else {
      setLoadingThread(true);
      setThreadLoadError(null);
    }

    void prefetchThread(threadId).then((payload) => {
      if (!alive || !payload) {
        if (!alive) return;
        if (!cached) {
          setThreadLoadError(
            "โหลดประวัติการสนทนาไม่สำเร็จหรือใช้เวลานานเกินไป — กดลองใหม่หรือเริ่มสนทนาใหม่",
          );
          setMessages([]);
          setState("error");
          setLoadingThread(false);
        }
        return;
      }
      const loaded = payload.messages as Message[];
      setMessages(loaded);
      // The database is the record; localStorage was only ever a cache. Adopt
      // the server's verdicts so a thumb pressed on a phone shows on a laptop,
      // and clearing site data no longer silently un-votes everything.
      hydrateFeedback(loaded);
      setThreadCategorySlug(payload.categorySlug ?? null);
      setThreadMode(payload.mode === "TRANSIT" ? "TRANSIT" : "NATAL");
      if (payload.mode === "TRANSIT" && payload.transitDate) {
        setThreadTransitLabel(
          formatTransitNowLabel(payload.transitDate) ??
            payload.transitTime ??
            null,
        );
      } else {
        setThreadTransitLabel(null);
      }
      const msgs = payload.messages as Message[];
      const pending = msgs.some(
        (m) => m.role === "assistant" && m.status === "PENDING",
      );
      const failed = [...msgs]
        .reverse()
        .find((m) => m.role === "assistant" && m.status === "FAILED");
      if (pending) {
        setState("processing");
        setErrorText(null);
        setErrorCode(null);
      } else if (failed) {
        setState("error");
        setErrorText(failed.content || ERROR_MESSAGES.AI_PROVIDER_ERROR);
        setErrorCode("AI_PROVIDER_ERROR");
      } else {
        setState("idle");
        setErrorText(null);
        setErrorCode(null);
        setPendingRetry(null);
      }
      setLoadingThread(false);
    });

    return () => {
      alive = false;
    };
  }, [threadId]);

  // Keep cache warm while chatting.
  useEffect(() => {
    if (!threadId || messages.length === 0) return;
    setCachedThread(threadId, {
      messages: messages as CachedChatMessage[],
      categorySlug: threadCategorySlug,
      mode: threadMode,
    });
  }, [threadId, messages, threadCategorySlug, threadMode]);

  // Mirror for async callbacks (poll) that must compare against the current
  // list without re-subscribing on every message change.
  const messagesRef = useRef<Message[]>(messages);
  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  // Poll while a background reply is still PENDING (leave/return safe).
  const pendingAssistant = messages.find(
    (m) => m.role === "assistant" && m.status === "PENDING",
  );
  const pendingAssistantIds = messages
    .filter((m) => m.role === "assistant" && m.status === "PENDING")
    .map((m) => m.id)
    .join(",");

  // A reload loses `inFlight`, but the PENDING row carries its own key — so the
  // stop button keeps working on a thread the user came back to.
  const stopTarget: StopTarget | null =
    inFlight ??
    (threadId && pendingAssistant?.idempotencyKey
      ? { threadId, idempotencyKey: pendingAssistant.idempotencyKey }
      : null);

  const recoverStaleTurn = useCallback(
    (reason: string) => {
      processingStartedAtRef.current = null;
      lastDeltaAtRef.current = null;
      setInFlight(null);
      setThinkingPhase(null);
      setMessages((prev) =>
        prev.map((m) =>
          m.role === "assistant" && m.status === "PENDING" && !m.content.trim()
            ? {
                ...m,
                status: "FAILED" as const,
                content: reason,
              }
            : m,
        ),
      );
      setState("error");
      setErrorCode("AI_TIMEOUT");
      setErrorText(reason);
    },
    [],
  );

  // If a turn stalls with no text, unblock the composer and offer retry.
  useEffect(() => {
    if (state !== "processing" && state !== "streaming") {
      processingStartedAtRef.current = null;
      lastDeltaAtRef.current = null;
      return;
    }
    if (!processingStartedAtRef.current) {
      processingStartedAtRef.current = Date.now();
    }
    const id = window.setInterval(() => {
      const started = processingStartedAtRef.current;
      if (!started) return;
      const lastActivity = lastDeltaAtRef.current ?? started;
      if (Date.now() - lastActivity < STALE_TURN_MS) return;
      recoverStaleTurn(
        "ใช้เวลานานผิดปกติ — กดลองใหม่ (ยังไม่หัก usage ถ้ายังไม่มีคำตอบ)",
      );
    }, 3000);
    return () => window.clearInterval(id);
  }, [state, recoverStaleTurn]);

  useEffect(() => {
    if (!threadId || !pendingAssistantIds) return;
    // While this tab owns a live SSE turn, the stream is the source of truth.
    // Polling alongside it raced the accept: the server had no PENDING row yet,
    // so /poll returned the OLD message list and setMessages() wiped the user's
    // optimistic bubble and the streaming placeholder mid-answer.
    if (inFlight) return;

    let alive = true;
    const timer: { id: number | undefined } = { id: undefined };
    const pollStarted = Date.now();
    const timedOut = () => Date.now() - pollStarted > 120_000;
    const giveUp = () => {
      alive = false;
      if (timer.id !== undefined) window.clearInterval(timer.id);
      setState("error");
      setErrorCode("AI_TIMEOUT");
      setErrorText(
        "ใช้เวลานานเกินไป — ลองถามใหม่อีกครั้ง (ยังไม่หัก usage ถ้ายังไม่มีคำตอบ)",
      );
    };
    const tick = async () => {
      try {
        const res = await fetch(`/api/conversations/${threadId}/poll`);
        const json = await parseApiJson(res);
        if (!alive || !res.ok || !json?.ok) {
          // Only give up on the deadline if we could not even reach the server.
          // A reachable server that has finished is handled below — the old code
          // checked the clock FIRST and returned, so an answer that landed after
          // 120s stayed a false timeout (already charged) until a manual reload.
          if (timedOut() && alive) giveUp();
          return;
        }
        const poll = json.data as {
          hasPending: boolean;
          messages: Message[] | null;
        };

        if (poll.hasPending) {
          // Still generating after the deadline — genuinely stuck. Now it is a
          // real timeout, and we stop polling.
          if (timedOut()) {
            giveUp();
            return;
          }
          setState("processing");
          // A successful poll IS the heartbeat in poll-only mode (reload / return
          // to a live turn). The stale-turn watchdog is fed only by SSE frames,
          // so without this it force-failed a perfectly healthy reading at 45s.
          lastDeltaAtRef.current = nowMs();
          return;
        }

        // No PENDING on the server, but we are still waiting on a turn. If the
        // server list does not show that turn settled (a new assistant row, or
        // our PENDING row flipped to a final status), the accept simply hasn't
        // persisted yet — keep the optimistic bubbles and poll again instead of
        // replacing the list with a stale snapshot.
        const server = poll.messages ?? [];
        const prev = messagesRef.current;
        const localPending = prev.some(
          (m) => m.role === "assistant" && m.status === "PENDING",
        );
        const serverSettledOurTurn = server.some(
          (s) =>
            s.role === "assistant" &&
            (!prev.some((p) => p.id === s.id) ||
              prev.some(
                (p) =>
                  p.id === s.id &&
                  p.status === "PENDING" &&
                  s.status !== "PENDING",
              )),
        );
        if (localPending && !serverSettledOurTurn) return;

        if (poll.messages) {
          setMessages(poll.messages);
        }

        const lastFailed = [...(poll.messages ?? [])]
          .reverse()
          .find((m) => m.role === "assistant" && m.status === "FAILED");
        if (lastFailed) {
          setState("error");
          setErrorText(lastFailed.content || ERROR_MESSAGES.AI_PROVIDER_ERROR);
          setErrorCode("AI_PROVIDER_ERROR");
          return;
        }

        setState("idle");
        setErrorText(null);
        setErrorCode(null);
        setPendingRetry(null);
        void refreshLight();
        usageRefreshRef.current?.();
      } catch {
        /* keep polling */
      }
    };

    timer.id = window.setInterval(() => {
      void tick();
    }, 2000);
    const id = timer.id;
    void tick();
    return () => {
      alive = false;
      window.clearInterval(id);
    };
  }, [threadId, pendingAssistantIds, inFlight, refreshLight]);

  // New chat is a blank composer — no auto natal briefing, no category pick.
  useEffect(() => {
    if (threadId) return;
    if (streamTimer.current) window.clearInterval(streamTimer.current);
    conversationIdRef.current = null;
    messagesThreadRef.current = null;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setMessages([]);
    setThreadCategorySlug(null);
    setThreadMode(null);
    setThreadTransitLabel(null);
    setScopeForwardingLabel(null);
    setState(locked ? "locked" : "idle");
    // A question handed over by another page (the calendar's "ถามหมอดูเรื่อง
    // วันนี้") survives the blank-composer reset, once.
    let handed = "";
    try {
      handed = window.sessionStorage.getItem(ASK_HANDOFF_KEY) ?? "";
      window.sessionStorage.removeItem(ASK_HANDOFF_KEY);
    } catch {
      /* storage blocked — blank composer */
    }
    composerRef.current?.setValue(handed);
    if (handed) composerRef.current?.focus();
    setErrorText(null);
    setErrorCode(null);
    setPendingRetry(null);
    setThreadLoadError(null);
  }, [catSlug, locked, threadId]);

  // Natal auto-intro removed: home is ready to type, one chat covers every topic.

  /** Page offset where the composer sits at the bottom of the screen. The end
      of the DOCUMENT is the footer — landing there hides the composer and looks
      like the page jumped somewhere else entirely. */
  const conversationBottom = useCallback(() => {
    if (typeof window === "undefined") return 0;
    const max = Math.max(
      0,
      document.documentElement.scrollHeight - window.innerHeight,
    );
    const root = chatRootRef.current;
    if (!root) return max;
    const target =
      window.scrollY + root.getBoundingClientRect().bottom - window.innerHeight;
    return Math.max(0, Math.min(max, Math.round(target)));
  }, []);

  const scrollToBottom = useCallback(
    (behavior: ScrollBehavior = "smooth") => {
      if (typeof window === "undefined") return;
      window.scrollTo({ top: conversationBottom(), behavior });
      isNearBottomRef.current = true;
      setShowScrollFab(false);
    },
    [conversationBottom],
  );

  /** Park the newest question at the top of the viewport. */
  const pinTurnTop = useCallback((behavior: ScrollBehavior = "auto") => {
    const turn = turnTopRef.current;
    if (!turn || typeof window === "undefined") return;
    // Under the sticky mobile header, not behind it. scroll-margin on the row
    // tells the browser how much room that header needs.
    const delta = turn.getBoundingClientRect().top - stickyTopOffset() - TURN_TOP_GAP_PX;
    if (Math.abs(delta) < 2) return;
    window.scrollBy({ top: delta, behavior });
  }, []);

  /**
   * Room below the newest turn so it can actually reach the top.
   *
   * Measured twice per turn and never in between. Recomputing it as the answer
   * streamed changed the page height, which re-fired the observer that asked
   * for the measurement, which changed the height again — the loop showed up as
   * the page shivering up and down while the AI wrote.
   */
  const measureTurnSpacer = useCallback((mode: "start" | "trim") => {
    const list = listRef.current;
    const turn = turnTopRef.current;
    if (!list || typeof window === "undefined") return;
    if (!turn) {
      setTurnSpacer(0);
      return;
    }
    const below =
      list.getBoundingClientRect().bottom - turn.getBoundingClientRect().top;
    const composerH = composerBoxRef.current?.offsetHeight ?? 0;
    const room =
      window.innerHeight - stickyTopOffset() - composerH - TURN_TOP_GAP_PX;
    const next = Math.max(0, Math.round(room - below));
    setTurnSpacer((current) => {
      if (mode === "start") return next;
      if (next >= current) return current;
      // Trimming shortens the page. Only do it when the browser cannot be
      // forced to clamp the scroll position, which would yank the view.
      const shrinkBy = current - next;
      const maxAfter =
        document.documentElement.scrollHeight - shrinkBy - window.innerHeight;
      return window.scrollY <= maxAfter ? next : current;
    });
  }, []);

  const handleScroll = useCallback(() => {
    if (typeof window === "undefined") return;
    const nearBottom =
      conversationBottom() - window.scrollY < SCROLL_NEAR_BOTTOM_PX;
    isNearBottomRef.current = nearBottom;
    setShowScrollFab(!nearBottom);
  }, [conversationBottom]);

  // The page is the scroller now, so the listener lives on the window.
  useEffect(() => {
    window.addEventListener("scroll", handleScroll, { passive: true });
    window.addEventListener("resize", handleScroll);
    return () => {
      window.removeEventListener("scroll", handleScroll);
      window.removeEventListener("resize", handleScroll);
    };
  }, [handleScroll]);

  useEffect(() => {
    if (loadingThread || showingNatalChart) return;
    composerRef.current?.focus();
  }, [threadId, catSlug, loadingThread, showingNatalChart]);

  const isAnswering = state === "streaming" || state === "processing";
  let lastUserIdx = -1;
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    if (messages[i]?.role === "user") {
      lastUserIdx = i;
      break;
    }
  }

  // The turn we parked at the top. Kept after the answer finishes so nothing
  // yanks the reader to the end of a ทำนาย they have not read yet.
  const pinnedTurnRef = useRef<string | null>(null);
  /** Turns already parked / already tidied, so each happens exactly once. */
  const openedTurnRef = useRef<string | null>(null);
  const trimmedTurnRef = useRef<string | null>(null);
  const lastUserId = lastUserIdx >= 0 ? messages[lastUserIdx]?.id ?? null : null;

  useEffect(() => {
    // The question is parked at the top ONCE, when its turn opens. After that
    // the answer grows below a scroll position that nobody touches, so it stays
    // there on its own — scrolling on every chunk is what made the page shake.
    if (isAnswering) {
      if (openedTurnRef.current === lastUserId) return;
      openedTurnRef.current = lastUserId;
      pinnedTurnRef.current = lastUserId;
      trimmedTurnRef.current = null;
      measureTurnSpacer("start");
      const raf = requestAnimationFrame(() => pinTurnTop());
      pinTurnTop();
      return () => cancelAnimationFrame(raf);
    }
    if (pinnedTurnRef.current && pinnedTurnRef.current === lastUserId) {
      // Turn finished: take back the slack once, never mid-answer.
      if (trimmedTurnRef.current === lastUserId) return;
      trimmedTurnRef.current = lastUserId;
      measureTurnSpacer("trim");
      return;
    }
    if (!isNearBottomRef.current) return;
    scrollToBottom("smooth");
  }, [
    messages,
    isAnswering,
    lastUserId,
    scrollToBottom,
    pinTurnTop,
    measureTurnSpacer,
  ]);

  // Follow content that grows WITHOUT a messages change: the typewriter revealing
  // its tail after `done`, a chart/table/image finishing layout. The effect
  // above fires on message updates; this keeps the newest line in view between
  // them — but only while the reader is already at the bottom, so it never yanks
  // the view away from someone scrolling back through the answer.
  const pinObserver = useRef<ResizeObserver | null>(null);
  const answeringRef = useRef(false);
  useEffect(() => {
    answeringRef.current = isAnswering;
  }, [isAnswering]);

  function pinToBottomRef(el: HTMLDivElement | null) {
    pinObserver.current?.disconnect();
    listRef.current = el;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => {
      // Deliberately does nothing while a turn is being written: no measuring,
      // no scrolling. Growing content must not move the page under the reader.
      if (answeringRef.current) return;
      // A finished turn stays where the reader left it — including the tail the
      // typewriter is still revealing.
      if (pinnedTurnRef.current) return;
      if (!isNearBottomRef.current) return;
      window.scrollTo({ top: conversationBottom() });
    });
    ro.observe(el);
    pinObserver.current = ro;
  }

  useEffect(() => {
    const timer = streamTimer;
    return () => {
      if (timer.current) window.clearInterval(timer.current);
    };
  }, []);

  async function ensureConversation(
    categorySlug: string,
    content: string,
    idempotencyKey: string,
    purpose?: "category_intro",
  ): Promise<string | null> {
    const existing = threadId ?? conversationIdRef.current;
    if (existing) return existing;

    if (purpose === "category_intro") {
      const match = natalThreads.find((t) => t.categorySlug === categorySlug);
      if (match) {
        conversationIdRef.current = match.id;
        return match.id;
      }
    }

    const res = await fetch("/api/conversations", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        categorySlug: categorySlug || UNIFIED_CHAT_CATEGORY_SLUG,
        mode: "TRANSIT",
      }),
    });
    const json = await parseApiJson(res);
    if (!res.ok || !json?.ok) {
      const code: string = json?.error?.code ?? "INTERNAL";
      applyApiError(
        code,
        json?.error?.message,
        { setErrorCode, setErrorText, setState, setPendingRetry },
        { question: content, idempotencyKey },
        { hasPendingPayment },
      );
      return null;
    }

    const id = json.data.id as string;
    conversationIdRef.current = id;
    return id;
  }

  async function send(text: string, opts?: SendOpts | string) {
    const options: SendOpts =
      typeof opts === "string" ? { retryKey: opts } : (opts ?? {});
    const content = text.trim();
    if (!content) return;
    if (scopeForwardingLabel) return;

    const isIntro =
      options.purpose === "category_intro" || isCategoryIntroQuestion(content);
    const categorySlug =
      catSlug ?? threadCategorySlug ?? UNIFIED_CHAT_CATEGORY_SLUG;
    const introStamp =
      isIntro && (catSlug ?? threadCategorySlug)
        ? `${user?.email ?? "anon"}:${catSlug ?? threadCategorySlug}`
        : null;
    const releaseIntroStamp = () => {
      if (introStamp) natalIntroStarted.delete(introStamp);
    };

    // Composer locks on emailGate, but chips / 「เล่าต่อ」 call send() directly —
    // mirror the gate here so Free + unverified never hits the API.
    // Natal intros are free and skip this wall.
    if (!isIntro && user?.needsEmailVerification && user?.plan !== "PRO") {
      setErrorCode("EMAIL_NOT_VERIFIED");
      setErrorText(
        "ยืนยันอีเมลก่อนใช้คำถามทดลอง — เช็กกล่องจดหมาย หรือกดส่งใหม่ที่แถบด้านบน",
      );
      setState("error");
      setPendingRetry(null);
      return;
    }

    if (!isIntro && user?.plan !== "PRO") {
      const mentioned = detectMentionedCategories(content);
      const lockedCat = categories.find(
        (item) =>
          mentioned.includes(item.slug as (typeof mentioned)[number]) && isCategoryLocked(item, "FREE"),
      );
      if (lockedCat) {
        setScopeTarget({
          slug: lockedCat.slug,
          label: lockedCat.label,
          requiresPro: true,
        });
        setErrorCode("CATEGORY_LOCKED");
        setErrorText(
          `หมวด「${lockedCat.label}」ใช้ได้เมื่อซื้อแพ็กคำถาม — ซื้อแล้วถามเรื่องนี้ได้ทันที`,
        );
        setState("error");
        setPendingRetry(null);
        return;
      }
    }

    const hasLiveTurn = Boolean(inFlight) || Boolean(stopTarget);
    if (hasLiveTurn && (state === "processing" || state === "streaming")) {
      return;
    }
    // Stale processing/streaming with no live server handle — recover locally.
    if ((state === "processing" || state === "streaming") && !hasLiveTurn) {
      setState("idle");
      setMessages((prev) =>
        prev.filter(
          (m) =>
            !(
              m.role === "assistant" &&
              m.status === "PENDING" &&
              !m.content.trim()
            ),
        ),
      );
    }

    // Time phrases resolve to a day by themselves now (resolveTimeKeyword), so
    // the chat just answers instead of interrupting with a date picker. One
    // case still genuinely needs asking: "ช่วงนี้ / ตอนนี้" while a DIFFERENT
    // วันจร is pinned — today, or the pinned day?
    const pickedAnotherDay =
      Boolean(transitDateInput) && transitDateInput !== bangkokDateKey();
    const futureDateTrigger: FutureDatePromptTrigger | null =
      pickedAnotherDay && CURRENT_PERIOD_PATTERN.test(content)
        ? "current_period"
        : null;
    if (
      !isIntro &&
      !options.retryKey &&
      !options.regenerateAssistantMessageId &&
      !options.skipFutureDatePrompt &&
      futureDateTrigger
    ) {
      futureDateOutcomeHandledRef.current = false;
      setPendingFutureDate({
        question: content,
        options,
        // Start from the day already picked, not from a fresh guess.
        initialDate: transitDateInput || suggestedFutureDateKey(content),
        trigger: futureDateTrigger,
      });
      return;
    }

    // The edit target is addressed locally (React key) but must be sent to the
    // server by its DB row id.
    const editLocalId = options.editUserMessageId ?? editingMessageId ?? undefined;
    let editServerMessageId: string | undefined;
    if (editLocalId) {
      const idx = messages.findIndex((m) => m.id === editLocalId);
      const target = idx >= 0 ? messages[idx] : undefined;
      editServerMessageId = target ? serverIdOf(target) : undefined;
      if (!editServerMessageId) {
        // Not persisted yet — editing it would address a row that isn't there.
        setEditingMessageId(null);
        setErrorCode("VALIDATION");
        setErrorText("ข้อความนี้ยังบันทึกไม่เสร็จ รอสักครู่แล้วลองแก้ไขใหม่");
        setState("error");
        return;
      }
      if (idx >= 0) {
        setMessages((prev) => [
          ...prev.slice(0, idx),
          { ...prev[idx], content },
        ]);
      }
      setEditingMessageId(null);
      // The edit IS the send. Leaving the text in the composer made it look
      // unsent, so users pressed Enter again — a duplicate question and a
      // second credit charged.
      composerRef.current?.setValue("");
      window.localStorage.removeItem(DRAFT_KEY);
    }

    // No jump to the bottom here: the effect below parks this question at the
    // top of the viewport instead, so the answer is read from its first line.
    isNearBottomRef.current = true;

    if (!FEATURES.aiChat) {
      setErrorCode("FEATURE_DISABLED");
      setErrorText(ERROR_MESSAGES.FEATURE_DISABLED);
      setState("error");
      setPendingRetry(null);
      return;
    }
    if (locked) {
      setState("locked");
      setErrorCode("CATEGORY_LOCKED");
      setPendingRetry(null);
      return;
    }

    const isRetry = Boolean(options.retryKey);
    const isRegenerate = Boolean(options.regenerateAssistantMessageId);
    if (introStamp && !isRetry && !isRegenerate) {
      if (natalIntroStarted.has(introStamp)) return;
      natalIntroStarted.add(introStamp);
    }
    // Local id: the server row does not exist yet. `done` brings back the real
    // one and we bind it as serverId (see serverIdOf).
    let optimisticUserId: string | null = null;
    if (!isRetry && !isRegenerate && !editLocalId && !isIntro) {
      optimisticUserId = `local-${crypto.randomUUID()}`;
      const userMsg: Message = { id: optimisticUserId, role: "user", content };
      setMessages((m) => [...m, userMsg]);
      composerRef.current?.setValue("");
      window.localStorage.removeItem(DRAFT_KEY);
    }

    setErrorText(null);
    setErrorCode(null);
    setScopeTarget(null);
    setThinkingPhase(null);
    if (threadMode !== "NATAL") {
      const stamp = formatTransitNowLabel();
      if (stamp) setThreadTransitLabel(stamp);
    }
    setState("processing");
    // Event-handler timing (not render) — stamp wall-clock for stale-turn recovery.
    processingStartedAtRef.current = nowMs();
    setTurnStartedAt(nowMs());
    lastDeltaAtRef.current = null;

    const idempotencyKey = options.retryKey ?? crypto.randomUUID();
    if (!isRetry) {
      setPendingRetry({ question: content, idempotencyKey });
    }

    const assistantId = `stream-${idempotencyKey}`;
    // Stream text accumulates on the ref so the catch/stop paths can keep a
    // partial answer without a mutable local the React Compiler flags.
    let activeConversationId: string | null = null;
    // Set once the turn settles (done/error/stream-end) — a coalesced flush
    // that fires after that must not repaint stale streaming state.
    let turnSettled = false;
    // When the first character arrived — the number that says whether a slow
    // turn was slow to START or just a long answer being written. An object
    // property, not a let: it is read inside a setState updater, and the React
    // Compiler freezes plain captured variables there.
    const firstDelta = { atMs: null as number | null };
    // The user can switch threads or start a new chat mid-answer. This stream
    // belongs to the thread it started on; painting its deltas — or its errors
    // and spinners — into whatever happens to be on screen would graft one
    // conversation onto another. Declared out here so the catch/finally paths
    // can gate on it too, not just the read loop.
    const ownsView = () =>
      activeConversationId !== null &&
      conversationIdRef.current === activeConversationId;
    assembledRef.current = "";
    explicitStopRef.current = false;
    const abort = new AbortController();
    streamAbortRef.current?.abort();
    streamAbortRef.current = abort;
    const fetchTimeout = window.setTimeout(() => {
      abort.abort();
    }, FETCH_STREAM_TIMEOUT_MS);

    // Show the assistant placeholder immediately — don't wait on ensureConversation.
    setMessages((prev) => {
      if (prev.some((m) => m.id === assistantId)) return prev;
      return [
        ...prev,
        {
          id: assistantId,
          role: "assistant",
          content: "",
          status: "PENDING",
          idempotencyKey,
        },
      ];
    });

    try {
      activeConversationId = categorySlug
        ? await ensureConversation(
            categorySlug,
            content,
            idempotencyKey,
            options.purpose,
          )
        : (threadId ?? conversationIdRef.current);
      if (!activeConversationId) {
        // ensureConversation already surfaced the failure via applyApiError
        // (session expired, rate limit, disabled category, DB blip). Forcing
        // "idle" here clobbered that error state back off, so the user was left
        // staring at their own question with no reply, no message and no retry.
        // Keep the error; drop only the empty assistant placeholder so the
        // banner + retry render beneath the question.
        setMessages((prev) => prev.filter((m) => m.id !== assistantId));
        processingStartedAtRef.current = null;
        releaseIntroStamp();
        return;
      }

      // Claim it before the URL changes, so the loader never races this send.
      sendingThreadRef.current = activeConversationId;
      messagesThreadRef.current = activeConversationId;

      const syncCat = categorySlug ?? catSlug;
      if (!threadId && syncCat) {
        // The loader stands down for this thread, so seed what it would have set.
        setThreadCategorySlug(syncCat);
        setThreadMode("TRANSIT");
        setThreadLoadError(null);
        setLoadingThread(false);
        // Native history over router.replace: this only needs the URL to carry
        // the new thread id. router.replace would run a real navigation — a
        // fresh RSC request that re-renders the route mid-answer, which is the
        // "the page refreshed while it was typing" flash. softNavigate uses a
        // plain history state + horasard:soft-nav so useChatRouteSearchParams
        // picks up threadId without remounting.
        softNavigate(
          `/dashboard?thread=${activeConversationId}&cat=${syncCat}`,
          { replace: true },
        );
        conversationIdRef.current = activeConversationId;
      }

      // Placeholder already added above — ensure idempotency key is wired for stop.
      // Re-arming a RETRY reuses the failed bubble, so wipe what the last attempt
      // left in it. Without this the old error text ("ระบบทำนายขัดข้อง…") sat in
      // the answer with a blinking caret, as if the model were writing it.
      setMessages((prev) =>
        prev.map((m) =>
          m.id === assistantId
            ? {
                ...m,
                content: "",
                status: "PENDING" as const,
                idempotencyKey,
                summaryLine: undefined,
                followUps: undefined,
                elapsedMs: undefined,
              }
            : m,
        ),
      );

      setInFlight({ threadId: activeConversationId, idempotencyKey });

      // Free + ≤1 credit: never send detailed even if localStorage still has it.
      // One mode: length follows the question (direct → short), not a toggle.
      const effectiveAnswerMode: AnswerMode = "detailed";

      const res = await fetch(
        `/api/conversations/${activeConversationId}/messages`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Accept: "text/event-stream",
            "Idempotency-Key": idempotencyKey,
          },
          body: JSON.stringify({
            content,
            editUserMessageId: editServerMessageId,
            regenerateAssistantMessageId: options.regenerateAssistantMessageId,
            answerMode: isIntro ? "detailed" : effectiveAnswerMode,
            purpose: isIntro ? "category_intro" : undefined,
            transitDate:
              options.transitDateOverride || transitDateInput || undefined,
            companions:
              !isIntro && companionsInput.length ? companionsInput : undefined,
          }),
          signal: abort.signal,
        },
      );

      // Response headers arrived — the "no SSE at all" watchdog has done its
      // job. It must NOT keep running: it used to fire mid-stream and cut
      // every answer longer than 35s, freezing the text partway through.
      window.clearTimeout(fetchTimeout);

      // Non-SSE error JSON
      const contentType = res.headers.get("content-type") ?? "";
      if (!contentType.includes("text/event-stream")) {
        const json = await parseApiJson(res);
        if (!res.ok || !json?.ok) {
          const code: string = json?.error?.code ?? "INTERNAL";
          applyApiError(
            code,
            json?.error?.message,
            {
              setErrorCode,
              setErrorText,
              setState,
              setPendingRetry,
              setScopeTarget,
            },
            { question: content, idempotencyKey },
            { hasPendingPayment, details: json?.error?.details },
          );
          setMessages((prev) => prev.filter((m) => m.id !== assistantId));
          releaseIntroStamp();
          return;
        }
        // Legacy 202 pending — fall back to poll
        if (
          res.status === 202 ||
          (json.data as { status?: string } | undefined)?.status === "pending"
        ) {
          setState("processing");
          void refreshLight();
          return;
        }
        const reading = json.data as {
          responseText: string;
          modelId: string | null;
          chartSnapshot?: ChartJson | null;
          transitSnapshot?: ChartJson | null;
        };
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantId
              ? {
                  ...m,
                  content: reading.responseText,
                  modelId: reading.modelId ?? undefined,
                  status: "SUCCESS",
                  chartSnapshot: reading.chartSnapshot ?? null,
                  transitSnapshot: reading.transitSnapshot ?? null,
                }
              : m,
          ),
        );
        setState("idle");
        setPendingRetry(null);
        void refreshLight();
        usageRefreshRef.current?.();
        return;
      }

      if (!res.ok || !res.body) {
        setErrorCode("NETWORK");
        setErrorText("เชื่อมต่อเซิร์ฟเวอร์ไม่ได้ ลองใหม่อีกครั้ง");
        setState("error");
        setMessages((prev) => prev.filter((m) => m.id !== assistantId));
        return;
      }

      // Coalesce deltas: the read loop never blocks on paint. Accumulated text
      // flushes to React at most once per frame; a hidden tab uses a timer
      // because rAF doesn't fire there (awaiting rAF per chunk used to stall
      // the whole stream in a background tab until the turn was declared stuck).
      let flushScheduled = false;
      const flushAssembled = () => {
        flushScheduled = false;
        if (turnSettled || !ownsView()) return;
        const assembled = assembledRef.current;
        setThinkingPhase(null);
        setState("streaming");
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantId
              ? {
                  ...m,
                  content: assembled,
                  status: "PENDING" as const,
                  idempotencyKey,
                }
              : m,
          ),
        );
      };
      const scheduleFlush = () => {
        if (flushScheduled) return;
        flushScheduled = true;
        if (document.hidden) {
          window.setTimeout(flushAssembled, 80);
        } else {
          window.requestAnimationFrame(flushAssembled);
        }
      };

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let gotDelta = false;

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const parts = buffer.split("\n\n");
        buffer = parts.pop() ?? "";

        for (const block of parts) {
          const line = block
            .split("\n")
            .map((l) => l.trim())
            .find((l) => l.startsWith("data:"));
          if (!line) continue;
          const payload = line.slice(5).trim();
          if (!payload) continue;
          let event: {
            type?: string;
            text?: string;
            phase?: string;
            code?: string;
            message?: string;
            summaryLine?: string;
            followUps?: string[];
            messageIds?: {
              user?: string | null;
              assistant?: string | null;
            };
            elapsedMs?: number;
            threadTitle?: string;
            truncated?: boolean;
            chartSnapshot?: ChartJson | null;
            transitSnapshot?: ChartJson | null;
            transitAsOf?: {
              transitDate?: string;
              transitTime?: string;
              transitLabel?: string;
            } | null;
            details?: unknown;
            reading?: {
              responseText?: string | null;
              modelId?: string | null;
              chartSnapshot?: ChartJson | null;
              transitSnapshot?: ChartJson | null;
              basis?: string | null;
            };
          };
          try {
            event = JSON.parse(payload);
          } catch {
            continue;
          }

          // Any frame (ping/status/delta) proves the connection is alive —
          // feed the stale-turn watchdog so it only fires on genuine silence,
          // not on a model that is still preparing a long answer.
          lastDeltaAtRef.current = nowMs();

          if (event.type === "accepted") {
            // Real row ids, before a single token is generated — so a turn that
            // gets stopped or fails still keeps its actions.
            if (!ownsView()) continue;
            if (
              event.transitAsOf &&
              typeof event.transitAsOf === "object" &&
              typeof event.transitAsOf.transitLabel === "string"
            ) {
              setThreadTransitLabel(event.transitAsOf.transitLabel);
              if (threadId) {
                setCachedThread(threadId, {
                  transitDate:
                    typeof event.transitAsOf.transitDate === "string"
                      ? event.transitAsOf.transitDate
                      : undefined,
                  transitTime:
                    typeof event.transitAsOf.transitTime === "string"
                      ? event.transitAsOf.transitTime
                      : undefined,
                });
              }
            }
            const uid = event.messageIds?.user ?? undefined;
            const aid = event.messageIds?.assistant ?? undefined;
            if (!uid && !aid) continue;
            setMessages((prev) =>
              prev.map((m) => {
                if (aid && m.id === assistantId) {
                  return { ...m, serverId: aid };
                }
                if (uid && optimisticUserId && m.id === optimisticUserId) {
                  return { ...m, serverId: uid };
                }
                return m;
              }),
            );
          } else if (event.type === "status" && event.phase) {
            if (!ownsView()) continue;
            if (
              event.phase === "chart" ||
              event.phase === "memory" ||
              event.phase === "writing"
            ) {
              setThinkingPhase(event.phase);
            }
          } else if (
            event.type === "charts" &&
            (event.chartSnapshot || event.transitSnapshot)
          ) {
            // Charts are deterministic engine output, not model prose. Paint
            // them as soon as chart preparation finishes instead of waiting
            // for the final `done` frame after a potentially long generation.
            if (!ownsView()) continue;
            setMessages((prev) =>
              prev.map((message) =>
                message.id === assistantId
                  ? {
                      ...message,
                      chartSnapshot:
                        event.chartSnapshot ?? message.chartSnapshot,
                      transitSnapshot:
                        event.transitSnapshot ?? message.transitSnapshot ?? null,
                    }
                  : message,
              ),
            );
          } else if (event.type === "delta" && event.text) {
            if (!gotDelta) firstDelta.atMs = nowMs();
            gotDelta = true;
            assembledRef.current += event.text;
            if (!ownsView()) continue;
            scheduleFlush();
          } else if (event.type === "done") {
            turnSettled = true;
            if (!ownsView()) continue;
            const reading = event.reading;
            const assembled = assembledRef.current;
            const finalText = reading?.responseText || assembled;
            const followUps = Array.isArray(event.followUps)
              ? event.followUps
                  .filter((q): q is string => typeof q === "string")
                  .map((q) => q.trim())
                  .filter(Boolean)
                  .slice(0, 3)
              : [];
            const summaryLine =
              typeof event.summaryLine === "string"
                ? event.summaryLine.trim() || undefined
                : undefined;
            setThinkingPhase(null);
            // Bind the real row ids onto the optimistic bubbles (keys stay put,
            // so nothing remounts) — this is what makes edit/regenerate work on
            // a turn that was just streamed.
            const serverUserId = event.messageIds?.user ?? undefined;
            const serverAssistantId = event.messageIds?.assistant ?? undefined;
            // Read the START time from the ref, NOT the captured `turnStartedAt`
            // state. `send` is a per-render closure: on turn #2+ it captures the
            // PREVIOUS turn's `turnStartedAt` (state is never reset between
            // turns), so `nowMs() - turnStartedAt` measured from the last
            // question and showed "ใช้เวลา 5:08 นาที". The ref is stamped fresh
            // at the top of THIS send (processingStartedAtRef.current = nowMs()).
            const started = processingStartedAtRef.current;
            // Computed OUTSIDE the setMessages updater: the React Compiler
            // freezes captures inside state updaters, so the mutable tracking
            // object cannot be read in there.
            const ttftMs =
              firstDelta.atMs !== null && started !== null
                ? firstDelta.atMs - started
                : undefined;
            // Same clock for both numbers. The server's elapsedMs starts when
            // the ROUTE starts, the client's TTFT starts at SEND — mixing them
            // produced "ใช้เวลา 7 วิ (เริ่มตอบใน 18 วิ)", which reads as
            // nonsense. The user's clock is the one they experienced.
            const clientElapsedMs =
              started !== null ? nowMs() - started : undefined;
            setMessages((prev) =>
              prev.map((m) => {
                if (m.id === assistantId) {
                  return {
                    ...m,
                    serverId: serverAssistantId ?? m.serverId,
                    content: finalText,
                    modelId: reading?.modelId ?? DEFAULTS.defaultGeminiModelId,
                    status: "SUCCESS" as const,
                    chartSnapshot:
                      reading?.chartSnapshot ?? m.chartSnapshot ?? null,
                    transitSnapshot:
                      reading?.transitSnapshot ?? m.transitSnapshot ?? null,
                    basis: reading?.basis ?? m.basis,
                    summaryLine,
                    followUps,
                    elapsedMs:
                      clientElapsedMs ??
                      (typeof event.elapsedMs === "number"
                        ? event.elapsedMs
                        : m.elapsedMs),
                    firstTokenMs: ttftMs ?? m.firstTokenMs,
                  };
                }
                if (
                  serverUserId &&
                  optimisticUserId &&
                  m.id === optimisticUserId
                ) {
                  return { ...m, serverId: serverUserId };
                }
                return m;
              }),
            );
            setState("idle");
            setErrorText(null);
            setErrorCode(null);
            setPendingRetry(null);
            processingStartedAtRef.current = null;
            lastDeltaAtRef.current = null;
            if (ownsView()) setLiveAnnounce(finalText);
            void refreshLight();
            void usageRefreshRef.current?.();
          } else if (event.type === "meta") {
            // Follow-up chips + summary land after `done` — attach them to the
            // now-settled answer without touching its text or status.
            if (!ownsView()) continue;
            // The AI just named this thread; the sidebar is still showing the
            // truncated question. Refresh it.
            if (event.threadTitle) void refreshLight();
            const followUps = Array.isArray(event.followUps)
              ? event.followUps
                  .filter((q): q is string => typeof q === "string")
                  .map((q) => q.trim())
                  .filter(Boolean)
                  .slice(0, 3)
              : [];
            const summaryLine =
              typeof event.summaryLine === "string"
                ? event.summaryLine.trim() || undefined
                : undefined;
            if (!summaryLine && followUps.length === 0) continue;
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId
                  ? { ...m, summaryLine, followUps }
                  : m,
              ),
            );
          } else if (event.type === "error") {
            turnSettled = true;
            if (!ownsView()) continue;
            setThinkingPhase(null);
            const code = event.code ?? "AI_PROVIDER_ERROR";
            applyApiError(
              code,
              event.message,
              {
                setErrorCode,
                setErrorText,
                setState,
                setPendingRetry,
                setScopeTarget,
              },
              { question: content, idempotencyKey },
              { hasPendingPayment, details: event.details },
            );
            releaseIntroStamp();
            if (!gotDelta) {
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantId
                    ? {
                        ...m,
                        content:
                          event.message || ERROR_MESSAGES.AI_PROVIDER_ERROR,
                        status: "FAILED",
                      }
                    : m,
                ),
              );
            }
          }
        }
      }

      // Stream ended without done — recover via PENDING poll.
      if (!turnSettled) {
        const partial = assembledRef.current;
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantId
              ? {
                  ...m,
                  content: partial || m.content,
                  status: "PENDING" as const,
                  idempotencyKey,
                }
              : m,
          ),
        );
        // Message rows are keyed by assistantId so they are safe to touch, but
        // the chat-wide state belongs to whatever thread is on screen now.
        if (ownsView()) setState("processing");
      }
    } catch (err) {
      const partial = assembledRef.current;
      // User pressed Stop — UI already settled in stopStreaming().
      if (abort.signal.aborted || (err instanceof DOMException && err.name === "AbortError")) {
        // ...or this turn already finished and the abort came from the NEXT send
        // tearing down the (still-open) meta window. Recovering it as a timeout
        // reset the finished answer to an empty PENDING bubble — and `partial`
        // is now the new send's assembledRef, which it just cleared.
        if (explicitStopRef.current || turnSettled) return;
        // Timed out waiting for SSE — server may still be generating; poll it.
        const convId = activeConversationId ?? conversationIdRef.current;
        if (convId) {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantId
                ? {
                    ...m,
                    content: partial,
                    status: "PENDING" as const,
                    idempotencyKey,
                  }
                : m,
            ),
          );
          if (ownsView()) setState("processing");
          return;
        }
        return;
      }
      // The connection dropped, but the server keeps generating and finalizes
      // the message, so fall back to the PENDING poll rather than erroring out
      // over an answer that is still on its way.
      if (partial) {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantId
              ? {
                  ...m,
                  content: partial,
                  status: "PENDING",
                  idempotencyKey,
                }
              : m,
          ),
        );
        if (ownsView()) setState("processing");
        return;
      }
      // Never paint this stream's failure onto a conversation the user has
      // since switched to — it has nothing to do with the error.
      if (!ownsView()) return;
      setErrorCode("NETWORK");
      setErrorText("เชื่อมต่อเซิร์ฟเวอร์ไม่ได้ ลองใหม่อีกครั้ง");
      setState("error");
      releaseIntroStamp();
    } finally {
      // Whatever path we exited on, the turn is settled — a coalesced flush
      // still in flight must not repaint streaming state over the final one.
      turnSettled = true;
      window.clearTimeout(fetchTimeout);
      if (streamAbortRef.current === abort) {
        streamAbortRef.current = null;
      }
      setInFlight(null);
      sendingThreadRef.current = null;
    }
  }

  const showEmpty =
    messages.length === 0 &&
    !locked &&
    state !== "locked" &&
    !loadingThread &&
    !threadId;

  const isBusy = state === "processing" || state === "streaming";
  const emailGate =
    Boolean(user?.needsEmailVerification) && user?.plan !== "PRO";
  const availableCategories = categories.filter(
    (item) => !isCategoryLocked(item, user?.plan ?? "FREE"),
  );

  function startEditMessage(messageId: string, content: string) {
    setEditingMessageId(messageId);
    composerRef.current?.setValue(content);
    composerRef.current?.focus();
  }

  function regenerateAssistant(localId: string) {
    if (isBusy) return;
    const idx = messages.findIndex((m) => m.id === localId);
    if (idx <= 0) return;
    // The server drops the assistant row by its DB id — a local key won't do.
    const serverId = serverIdOf(messages[idx]);
    if (!serverId) return;
    const userMsg = messages[idx - 1];
    if (userMsg.role !== "user") return;
    setMessages((prev) => prev.slice(0, idx));
    setErrorText(null);
    setErrorCode(null);
    void send(userMsg.content, {
      regenerateAssistantMessageId: serverId,
      purpose: isCategoryIntroQuestion(userMsg.content)
        ? "category_intro"
        : undefined,
    });
  }

  function retryFailedAssistant(localId: string) {
    if (isBusy) return;
    const idx = messages.findIndex((m) => m.id === localId);
    if (idx <= 0) return;
    const serverId = serverIdOf(messages[idx]);
    if (!serverId) return;
    const userMsg = messages[idx - 1];
    if (userMsg.role !== "user") return;
    // Truncate, don't just drop this one row: the server (prepareRegenerateAssistant)
    // deletes this message AND everything after it. Filtering only the failed
    // bubble left the later turns on screen while they were gone from the DB —
    // silent data loss, and the retry answer landed under a stale question.
    setMessages((prev) => prev.slice(0, idx));
    void send(userMsg.content, {
      regenerateAssistantMessageId: serverId,
      purpose: isCategoryIntroQuestion(userMsg.content)
        ? "category_intro"
        : undefined,
    });
  }

  // Stable identity: it is a prop of the memoized evidence tables, and a fresh
  // closure per render would re-render every chart on every streaming frame.
  // The latest body lives in a ref (synced in an effect, never during render).
  const prefillFromChartRef = useRef((prompt: string) => {
    setEditingMessageId(null);
    composerRef.current?.setValue(prompt);
    window.localStorage.setItem(DRAFT_KEY, prompt);
    composerRef.current?.focus();
  });
  useEffect(() => {
    prefillFromChartRef.current = (prompt: string) => {
      setEditingMessageId(null);
      composerRef.current?.setValue(prompt);
      window.localStorage.setItem(DRAFT_KEY, prompt);
      composerRef.current?.focus();
    };
  });
  const prefillFromChart = useCallback(
    (prompt: string) => prefillFromChartRef.current(prompt),
    [],
  );

  const successfulAnswers = messages.filter((x) => x.role === "assistant" && x.status === "SUCCESS").length;
  // Which rows carry the charts — computed once per render, not per message.
  const firstNatalIdx = messages.findIndex((x) => x.chartSnapshot);
  let latestTransitIdx = -1;
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    if (messages[i]?.transitSnapshot) {
      latestTransitIdx = i;
      break;
    }
  }

  return (
    <div ref={chatRootRef} className="flex flex-1 flex-col">
      {/* Screen readers hear the finished answer here, once. */}
      <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">
        {liveAnnounce}
      </div>
      {messages.length > 0 && !showingNatalChart ? (
        <h1 className="sr-only">
          {threadMode === "TRANSIT" ? "แชทดวงจร" : "แชทพื้นดวง"}
          {category?.label ? ` · ${category.label}` : ""}
        </h1>
      ) : null}
      {showingNatalChart ? (
        <ReadingContextBar mode="reference" category={category?.label} />
      ) : threadMode === "TRANSIT" ? (
        <ReadingContextBar
          mode="transit"
          category={category?.label}
          detail={threadTransitLabel}
        />
      ) : category ? (
        <ReadingContextBar mode="natal" category={category.label} />
      ) : null}
      {/* No overflow box here: the page scrolls, which is what lets a phone
          browser shrink its address bar while reading. */}
      <div
        ref={scrollRef}
        data-testid="chat-scroller"
        className="relative flex-1 px-4 py-6 md:px-8"
      >
        {!FEATURES.aiChat && (
          <div className="animate-fade-in mx-auto mb-6 max-w-3xl rounded-2xl border border-[var(--primary)]/30 bg-[var(--surface-2)] px-4 py-3 text-center text-xs text-[var(--muted)]">
            ตัวอย่างระบบ (เฟสนี้) — ระบบดูดวงด้วย AI จะเปิดให้ใช้งานจริงในเฟสถัดไป
          </div>
        )}
        {showingNatalChart ? (
          <NatalChartReferenceView />
        ) : loadingThread ? (
          <ChatThreadSkeleton />
        ) : threadLoadError && messages.length === 0 ? (
          <div className="mx-auto flex max-w-md flex-col items-center pt-20 text-center">
            <p className="text-sm text-[var(--danger)]">{threadLoadError}</p>
            <a
              href="/dashboard"
              className="mt-4 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] px-4 py-2 text-xs font-semibold text-[var(--foreground)]"
            >
              เริ่มสนทนาใหม่
            </a>
          </div>
        ) : showEmpty ? (
          <div
            key={catSlug ?? "home"}
            className="page-enter mx-auto flex w-full max-w-2xl flex-col items-center"
          >
            <EmptyState
              categories={availableCategories}
              plan={user?.plan ?? "FREE"}
              onPick={send}
              emailGate={emailGate}
              pending={appLoading && !user}
              chatUi={chatUi}
            />
            {(state === "error" || state === "no-quota") && (
              <div className="mt-4 w-full max-w-md">
                <ErrorBanner
                  state={state}
                  errorCode={errorCode}
                  errorText={errorText}
                  scopeTarget={scopeTarget}
                  onRetry={
                    pendingRetry &&
                    errorCode &&
                    RETRYABLE_ERRORS.has(errorCode)
                      ? () =>
                          send(
                            pendingRetry.question,
                            pendingRetry.idempotencyKey,
                          )
                      : undefined
                  }
                />
              </div>
            )}
          </div>
        ) : state === "locked" && messages.length === 0 ? (
          <LockedState category={category?.label} />
        ) : (
          <div
            ref={pinToBottomRef}
            className="mx-auto flex w-full max-w-3xl flex-col gap-6 pb-6"
          >
            {messages.map((m, idx) => {
              // Natal never changes, so its wheel stays on the first answer.
              // Transit is live per turn — yesterday's wheel must not hide today's.
              const isFirstNatal = Boolean(m.chartSnapshot) && firstNatalIdx === idx;
              const isLatestTransit =
                Boolean(m.transitSnapshot) && latestTransitIdx === idx;
              const isStreamingTurn =
                (state === "streaming" || state === "processing") &&
                m.role === "assistant" &&
                idx === messages.length - 1 &&
                m.status === "PENDING";
              // Server-addressed actions (edit/regenerate/retry) only make sense
              // once the row exists — and feedback keys off it so a thumbs-up
              // survives the reload that swaps local ids for real ones.
              const sid = serverIdOf(m);
              if (m.role === "user" && isCategoryIntroQuestion(m.content)) {
                return null;
              }
              const actionsId = !isBusy ? sid : undefined;
              return m.role === "user" ? (
                <UserTurn
                  key={m.id}
                  m={m}
                  editing={editingMessageId === m.id}
                  anchorRef={idx === lastUserIdx ? turnTopRef : undefined}
                  actionsId={actionsId}
                  onEdit={() => startEditMessage(m.id, m.content)}
                />
              ) : (
                <AssistantTurn
                  key={m.id}
                  m={m}
                  isFirstNatal={isFirstNatal}
                  isLatestTransit={isLatestTransit}
                  isStreamingTurn={isStreamingTurn}
                  isLatest={idx === messages.length - 1}
                  actionsId={actionsId}
                  showSuggestions={!isBusy}
                  offerSummary={successfulAnswers >= 2}
                  canRegenerate={
                    m.status !== "PENDING" &&
                    (threadMode === "TRANSIT" ||
                      isCategoryIntroQuestion(messages[idx - 1]?.content ?? ""))
                  }
                  thinkingPhase={thinkingPhase}
                  turnStartedAt={turnStartedAt}
                  emailGate={emailGate}
                  feedback={sid ? (feedbackById[sid] ?? null) : null}
                  onRowAsk={threadMode === "TRANSIT" ? prefillFromChart : undefined}
                  onRegenerate={() => regenerateAssistant(m.id)}
                  onRetry={() => retryFailedAssistant(m.id)}
                  onFeedback={(value) => {
                    if (sid) setMessageFeedback(sid, value);
                  }}
                  onAsk={(q) => void send(q)}
                />
              );
            })}
            {state === "processing" &&
              !(
                messages[messages.length - 1]?.role === "assistant" &&
                messages[messages.length - 1]?.status === "PENDING"
              ) && (
                <ThinkingIndicator
                  phase={thinkingPhase}
                  startedAt={turnStartedAt ?? undefined}
                />
              )}
            {(state === "error" || state === "no-quota") && (
              <ErrorBanner
                state={state}
                errorCode={errorCode}
                errorText={errorText}
                scopeTarget={scopeTarget}
                onRetry={
                  pendingRetry &&
                  errorCode &&
                  RETRYABLE_ERRORS.has(errorCode)
                    ? () => send(pendingRetry.question, pendingRetry.idempotencyKey)
                    : undefined
                }
              />
            )}
            {/* Lets the newest question reach the top of the viewport even when
                the answer under it is short. Collapses to nothing once the turn
                is taller than the screen. */}
            <div aria-hidden style={{ minHeight: turnSpacer }} />
          </div>
        )}
        {/* Feedback lives on one message, so its failure belongs next to the
            thread, not in the chat-wide ErrorBanner (which would read as if the
            ANSWER failed). Silent was the worst option: a thumb that lights up
            and pops back off is indistinguishable from a dead button. */}
        {feedbackError ? (
          <div
            role="status"
            className="animate-fade-in absolute bottom-3 left-1/2 z-20 -translate-x-1/2 rounded-full border border-[var(--danger)]/40 bg-[var(--surface)]/95 px-3.5 py-1.5 text-xs text-[var(--danger)] shadow-md backdrop-blur"
          >
            {feedbackError}
            <button
              type="button"
              onClick={() => setFeedbackError(null)}
              className="ml-2 text-[var(--muted-2)] hover:text-[var(--foreground)]"
              aria-label="ปิด"
            >
              ✕
            </button>
          </div>
        ) : null}
        {showScrollFab ? (
          <button
            type="button"
            onClick={() => scrollToBottom("smooth")}
            className="press-scale absolute bottom-3 right-3 z-20 flex size-9 items-center justify-center rounded-full border border-[var(--border)] bg-[var(--surface)]/95 text-[var(--foreground)] shadow-md backdrop-blur transition hover:border-[var(--primary)] md:bottom-4 md:right-4"
            aria-label="เลื่อนลงล่างสุด"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden>
              <path
                d="M12 5v14M6 13l6 6 6-6"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </button>
        ) : null}
      </div>

      {showingNatalChart ? null : (
      <div
        ref={composerBoxRef}
        className="sticky bottom-0 z-20 shrink-0 bg-[var(--background)] pb-[max(0.25rem,env(safe-area-inset-bottom))] before:pointer-events-none before:absolute before:inset-x-0 before:-top-6 before:h-6 before:bg-gradient-to-t before:from-[var(--background)] before:to-transparent"
      >
          {editingMessageId ? (
            <div className="mx-auto flex max-w-3xl items-center justify-between gap-2 px-4 pb-2 md:px-8">
              <p className="text-xs text-[var(--muted)]">
                กำลังแก้ไขข้อความ — ส่งเพื่อถามใหม่จากจุดนี้
              </p>
              <button
                type="button"
                onClick={() => {
                  setEditingMessageId(null);
                  composerRef.current?.setValue("");
                }}
                className="text-xs text-[var(--muted-2)] underline hover:text-[var(--foreground)]"
              >
                ยกเลิก
              </button>
            </div>
          ) : null}
          {scopeForwardingLabel ? (
            <div
              role="status"
              aria-live="polite"
              className="mx-auto mb-2 flex w-[calc(100%-2rem)] max-w-3xl items-center gap-3 rounded-xl border border-[var(--primary)]/30 bg-[var(--primary)]/10 px-4 py-3 text-sm text-[var(--foreground)]"
            >
              <span
                className="h-4 w-4 shrink-0 animate-spin rounded-full border-2 border-[var(--primary)]/30 border-t-[var(--primary)]"
                aria-hidden
              />
              กำลังย้ายคำถามไปหมวด「{scopeForwardingLabel}」และส่งให้ AI…
            </div>
          ) : null}
          <Composer
              ref={composerRef}
              draftKey={editingMessageId ? null : DRAFT_KEY}
              onSend={(text) =>
                send(
                  text,
                  editingMessageId
                    ? { editUserMessageId: editingMessageId }
                    : undefined,
                )
              }
              onStop={() => void stopStreaming(stopTarget)}
              streaming={
                (state === "processing" || state === "streaming") &&
                Boolean(stopTarget) &&
                !stopping
              }
              disabled={
                locked ||
                state === "locked" ||
                Boolean(scopeForwardingLabel)
              }
              aiEnabled={FEATURES.aiChat}
              categoryLocked={locked}
              usageRemainingPercent={usageRemainingPercent}
              usageRemainingQuestions={usageRemainingQuestions}
              accountPending={appLoading && !user}
              plan={user?.plan === "PRO" ? "PRO" : "FREE"}
              needsEmailVerification={Boolean(user?.needsEmailVerification)}
              transitDate={transitDateInput}
              onTransitDateChange={setTransitDateInput}
              companions={companionsInput}
              onCompanionsChange={setCompanionsInput}
              compactDisclaimer={chatUi.compactDisclaimer}
            />
        </div>
      )}
      {pendingFutureDate ? (
        <FutureDateModal
          question={pendingFutureDate.question}
          initialDate={pendingFutureDate.initialDate}
          onCancel={() => {
            if (futureDateOutcomeHandledRef.current) return;
            futureDateOutcomeHandledRef.current = true;
            recordFutureDatePromptOutcome(
              pendingFutureDate.trigger,
              "CANCELLED",
            );
            setPendingFutureDate(null);
          }}
          onConfirm={(date) => {
            if (futureDateOutcomeHandledRef.current) return;
            futureDateOutcomeHandledRef.current = true;
            const pending = pendingFutureDate;
            recordFutureDatePromptOutcome(pending.trigger, "CONFIRMED");
            setPendingFutureDate(null);
            setTransitDateInput(date);
            void send(pending.question, {
              ...pending.options,
              skipFutureDatePrompt: true,
              transitDateOverride: date,
            });
          }}
        />
      ) : null}
    </div>
  );
}
