"use client";

import { useEffect, useId, useRef, useState } from "react";
import { CopyMessageButton } from "./copy-message-button";

type FeedbackValue = "up" | "down";

type MessageActionsProps = {
  role: "user" | "assistant";
  content: string;
  messageId?: string;
  canEdit?: boolean;
  canRegenerate?: boolean;
  onEdit?: () => void;
  onRegenerate?: () => void;
  onRetry?: () => void;
  failed?: boolean;
  /** Local thumbs until BE feedback API ships. */
  feedback?: FeedbackValue | null;
  onFeedback?: (value: FeedbackValue) => void;
  /** Always visible on desktop (the newest answer), as ChatGPT and Claude do. */
  pinned?: boolean;
};

/** ChatGPT-style hover actions; collapses to ⋯ on small screens. */
export function MessageActions({
  role,
  content,
  messageId,
  canEdit,
  canRegenerate,
  onEdit,
  onRegenerate,
  onRetry,
  failed,
  feedback,
  onFeedback,
  pinned = false,
}: MessageActionsProps) {
  if (!content.trim() && !failed) return null;

  const canRate = role === "assistant" && Boolean(onFeedback) && !failed;
  // The newest answer asks in words; older ones keep the two small icons.
  const askInWords = canRate && pinned;
  const showThumbs = canRate && !pinned;

  return (
    <>
      {/* Desktop / tablet — inline actions.
          data-testid: these buttons only render once the message carries a real
          server id, so E2E asserts on them to prove the id was bound. Several
          labels (ลองใหม่) also appear on the chat-wide ErrorBanner — the testid
          is what tells the two apart. */}
      <div
        data-testid="message-actions"
        className={`mt-2 hidden flex-wrap items-center gap-0.5 opacity-100 transition md:flex ${pinned ? "" : "md:opacity-0 md:group-hover:opacity-100 md:group-focus-within:opacity-100"}`}
      >
        <CopyMessageButton text={content} />
        {role === "user" && canEdit && onEdit ? (
          <ActionButton label="แก้ไข" onClick={onEdit} />
        ) : null}
        {role === "assistant" && canRegenerate && onRegenerate ? (
          <ActionButton label="สร้างใหม่" onClick={onRegenerate} />
        ) : null}
        {failed && onRetry ? (
          <ActionButton label="ลองใหม่" onClick={onRetry} />
        ) : null}
        {showThumbs ? (
          <ThumbsButtons
            feedback={feedback ?? null}
            onFeedback={onFeedback!}
          />
        ) : null}
      </div>

      {/* Mobile — overflow menu so the thread stays clean */}
      <div className="mt-2 flex items-center gap-1 md:hidden">
        <CopyMessageButton text={content} />
        {showThumbs ? (
          <ThumbsButtons
            feedback={feedback ?? null}
            onFeedback={onFeedback!}
          />
        ) : null}
        <MobileOverflowMenu
          messageId={messageId}
          canEdit={Boolean(role === "user" && canEdit && onEdit)}
          canRegenerate={Boolean(
            role === "assistant" && canRegenerate && onRegenerate,
          )}
          canRetry={Boolean(failed && onRetry)}
          onEdit={onEdit}
          onRegenerate={onRegenerate}
          onRetry={onRetry}
        />
      </div>
      {askInWords ? (
        <AccuracyPrompt feedback={feedback ?? null} onFeedback={onFeedback!} />
      ) : null}
      {canRate && feedback === "down" && messageId ? (
        <FeedbackReason key={messageId} messageId={messageId} />
      ) : null}
    </>
  );
}

/**
 * After "ไม่ตรง": what was off, in the person's words (optional). It lands
 * on the admin's feedback page next to the answer — a thumb alone does not
 * say whether the reading missed or the birth time was wrong.
 */
function FeedbackReason({ messageId }: { messageId: string }) {
  const [text, setText] = useState("");
  const [state, setState] = useState<"idle" | "sending" | "sent" | "error" | "closed">("idle");
  const inputId = useId();
  if (state === "closed") return null;
  if (state === "sent") {
    return <p className="basis-full pt-1 text-xs text-[var(--muted)]">ขอบคุณที่บอกเรา ทีมจะนำไปปรับคำทำนายให้ตรงขึ้น</p>;
  }
  const send = async () => {
    const reason = text.trim();
    if (!reason) return;
    setState("sending");
    try {
      const res = await fetch(`/api/messages/${messageId}/feedback`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ value: "DOWN", reason }),
      });
      setState(res.ok ? "sent" : "error");
    } catch {
      setState("error");
    }
  };
  return (
    <form
      aria-label="เหตุผลที่ไม่ตรง"
      className="basis-full pt-2"
      onSubmit={(e) => {
        e.preventDefault();
        void send();
      }}
    >
      <label htmlFor={inputId} className="text-xs text-[var(--muted)]">
        ไม่ตรงตรงไหน? บอกเราสั้น ๆ ได้ (ไม่บังคับ)
      </label>
      <div className="mt-1 flex max-w-xl gap-2">
        <input
          id={inputId}
          value={text}
          maxLength={500}
          onChange={(e) => setText(e.target.value)}
          placeholder="เช่น นิสัยไม่ใช่ หรือเรื่องงานไม่ตรงกับที่เป็นอยู่"
          className="min-w-0 flex-1 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 text-sm text-[var(--foreground)] placeholder:text-[var(--muted-2)] focus:border-[var(--primary)] focus:outline-none"
        />
        <button
          type="submit"
          disabled={!text.trim() || state === "sending"}
          className="press-scale rounded-lg bg-[var(--primary-fill)] px-3 py-1.5 text-xs font-semibold text-[var(--primary-fill-foreground)] disabled:opacity-50"
        >
          {state === "sending" ? "กำลังส่ง…" : "ส่ง"}
        </button>
        <button
          type="button"
          onClick={() => setState("closed")}
          className="rounded-lg px-2 text-xs text-[var(--muted-2)] hover:text-[var(--foreground)]"
        >
          ข้าม
        </button>
      </div>
      {state === "error" ? <p role="alert" className="mt-1 text-xs text-[var(--danger)]">ส่งไม่สำเร็จ ลองอีกครั้ง</p> : null}
    </form>
  );
}

/**
 * "คำทำนายนี้ตรงไหม?" with worded buttons. Bare grey thumbs drew 15 votes on
 * some 2,800 answers. Layout after Fumadocs' Feedback component (MIT).
 */
function AccuracyPrompt({
  feedback,
  onFeedback,
}: {
  feedback: FeedbackValue | null;
  onFeedback: (value: FeedbackValue) => void;
}) {
  const base =
    "press-scale inline-flex min-h-11 items-center gap-1.5 rounded-full border px-3.5 text-[13px] font-medium transition md:min-h-9";
  const idle =
    "border-[var(--border)] bg-[var(--surface)] text-[var(--foreground)] hover:border-[var(--primary)]/60 hover:bg-[var(--surface-2)]";
  return (
    <div
      role="group"
      aria-label="คำทำนายนี้ตรงไหม"
      className="mt-2 flex basis-full flex-wrap items-center gap-2"
    >
      <span className="pr-1 text-[13px] text-[var(--foreground)]">คำทำนายนี้ตรงไหม?</span>
      <button
        type="button"
        onClick={() => onFeedback("up")}
        className={`${base} ${
          feedback === "up"
            ? "border-[var(--primary)] bg-[var(--primary)]/10 text-[var(--primary)]"
            : idle
        }`}
        aria-label="คำทำนายตรง"
        aria-pressed={feedback === "up"}
      >
        <ThumbIcon up />
        ตรง
      </button>
      <button
        type="button"
        onClick={() => onFeedback("down")}
        className={`${base} ${
          feedback === "down"
            ? "border-[var(--danger)] bg-[var(--danger)]/10 text-[var(--danger)]"
            : idle
        }`}
        aria-label="คำทำนายไม่ตรง"
        aria-pressed={feedback === "down"}
      >
        <ThumbIcon up={false} />
        ไม่ตรง
      </button>
    </div>
  );
}

function ThumbsButtons({
  feedback,
  onFeedback,
}: {
  feedback: FeedbackValue | null;
  onFeedback: (value: FeedbackValue) => void;
}) {
  return (
    <span className="inline-flex items-center gap-0.5">
      <button
        type="button"
        onClick={() => onFeedback("up")}
        className={`press-scale inline-flex min-h-11 items-center rounded-lg px-2.5 py-1 text-[11px] transition hover:bg-[var(--surface-2)] md:min-h-0 md:px-2 ${
          feedback === "up"
            ? "text-[var(--primary)]"
            : "text-[var(--muted-2)] hover:text-[var(--foreground)]"
        }`}
        aria-label="คำทำนายตรง"
        aria-pressed={feedback === "up"}
        title="ตรง"
      >
        <ThumbIcon up />
      </button>
      <button
        type="button"
        onClick={() => onFeedback("down")}
        className={`press-scale inline-flex min-h-11 items-center rounded-lg px-2.5 py-1 text-[11px] transition hover:bg-[var(--surface-2)] md:min-h-0 md:px-2 ${
          feedback === "down"
            ? "text-[var(--danger)]"
            : "text-[var(--muted-2)] hover:text-[var(--foreground)]"
        }`}
        aria-label="คำทำนายไม่ตรง"
        aria-pressed={feedback === "down"}
        title="ไม่ตรง"
      >
        <ThumbIcon up={false} />
      </button>
    </span>
  );
}

function MobileOverflowMenu({
  messageId,
  canEdit,
  canRegenerate,
  canRetry,
  onEdit,
  onRegenerate,
  onRetry,
}: {
  messageId?: string;
  canEdit: boolean;
  canRegenerate: boolean;
  canRetry: boolean;
  onEdit?: () => void;
  onRegenerate?: () => void;
  onRetry?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const menuId = useId();

  useEffect(() => {
    if (!open) return;
    const onPointer = (e: MouseEvent | TouchEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onPointer);
    document.addEventListener("touchstart", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointer);
      document.removeEventListener("touchstart", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  if (!canEdit && !canRegenerate && !canRetry) return null;

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="press-scale inline-flex size-11 items-center justify-center rounded-lg text-[var(--muted-2)] transition hover:bg-[var(--surface-2)] hover:text-[var(--foreground)] sm:size-8"
        aria-label="เมนูข้อความ"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={menuId}
        data-message-id={messageId}
      >
        <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
          <circle cx="5" cy="12" r="1.8" />
          <circle cx="12" cy="12" r="1.8" />
          <circle cx="19" cy="12" r="1.8" />
        </svg>
      </button>
      {open ? (
        <div
          id={menuId}
          role="menu"
          className="absolute left-0 z-30 mt-1 min-w-[9.5rem] overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--surface)] py-1 shadow-lg"
        >
          {canEdit && onEdit ? (
            <MenuItem
              label="แก้ไข"
              onClick={() => {
                setOpen(false);
                onEdit();
              }}
            />
          ) : null}
          {canRegenerate && onRegenerate ? (
            <MenuItem
              label="สร้างใหม่"
              onClick={() => {
                setOpen(false);
                onRegenerate();
              }}
            />
          ) : null}
          {canRetry && onRetry ? (
            <MenuItem
              label="ลองใหม่"
              onClick={() => {
                setOpen(false);
                onRetry();
              }}
            />
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function MenuItem({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      role="menuitem"
      onClick={onClick}
      className="block w-full px-3 py-2 text-left text-xs text-[var(--foreground)] transition hover:bg-[var(--surface-2)]"
    >
      {label}
    </button>
  );
}

function ActionButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="press-scale inline-flex min-h-11 items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] text-[var(--muted-2)] transition hover:bg-[var(--surface-2)] hover:text-[var(--foreground)] md:min-h-0 md:px-2"
    >
      {label}
    </button>
  );
}

function ThumbIcon({ up }: { up: boolean }) {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden
      className={up ? undefined : "rotate-180"}
    >
      <path
        d="M7 22H4a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2h3m0 11V11m0 11h7.5a2.5 2.5 0 0 0 2.45-2l1.3-8A2 2 0 0 0 16.3 9H14l.8-3.2A2 2 0 0 0 12.9 3.2L9 8v14"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
