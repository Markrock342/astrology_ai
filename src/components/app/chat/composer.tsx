"use client";

import { formatRemainingUsage, remainingUsageState } from "@/lib/usage-budget-display";
import { useEffect, useImperativeHandle, useRef, useState, forwardRef } from "react";
import { TransitDatePicker } from "../transit-date-picker";
import { CompanionPicker } from "../companion-picker";
import { COMPANION_QUESTION_PATTERN, type Companion } from "@/lib/companions";
import { SocialFollowLinks } from "../social-follow-links";

export type ComposerHandle = {
  focus: () => void;
  setValue: (value: string) => void;
  getValue: () => string;
};

export const Composer = forwardRef<
  ComposerHandle,
  {
    /** localStorage key to persist the draft under; null while editing a message. */
    draftKey: string | null;
    onSend: (text: string) => void;
    onStop: () => void;
    streaming: boolean;
    disabled: boolean;
    aiEnabled: boolean;
    categoryLocked?: boolean;
    usageRemainingPercent?: number;
    usageRemainingQuestions?: number;
    /** Plan and balance not here yet: hold the box, without a word about usage. */
    accountPending?: boolean;
    plan?: "FREE" | "PRO";
    needsEmailVerification?: boolean;
    transitDate?: string;
    onTransitDateChange?: (value: string) => void;
    companions?: Companion[];
    onCompanionsChange?: (value: Companion[]) => void;
    compactDisclaimer: string;
  }
>(function Composer(
  {
    draftKey,
    onSend,
    onStop,
    streaming,
    disabled,
    aiEnabled,
    categoryLocked,
    usageRemainingPercent,
    usageRemainingQuestions,
    accountPending = false,
    plan = "FREE",
    needsEmailVerification = false,
    transitDate = "",
    onTransitDateChange,
    companions = [],
    onCompanionsChange,
    compactDisclaimer,
  },
  ref,
) {
  // Text lives here, not in ChatView: a keystroke used to re-render the whole
  // thread (every chart, every markdown tree) — see ComposerHandle.
  const [value, setValue] = useState("");
  const dirtyRef = useRef(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  // The textarea is controlled, so its DOM value IS the state — reading it
  // from the handle avoids mirroring state into a ref during render.
  const readValue = () => textareaRef.current?.value ?? "";

  useImperativeHandle(
    ref,
    () => ({
      focus: () => textareaRef.current?.focus(),
      setValue: (next) => {
        dirtyRef.current = true;
        setValue(next);
      },
      getValue: readValue,
    }),
    [],
  );

  // Restore a saved draft on mount (effect, not initial state — the server
  // renders an empty textarea and a differing initial value would mismatch).
  useEffect(() => {
    if (!draftKey || dirtyRef.current) return;
    let draft = "";
    try {
      draft = window.localStorage.getItem(draftKey) ?? "";
    } catch {
      return;
    }
    if (!draft) return;
    dirtyRef.current = true;
    setValue(draft);
  }, [draftKey]);

  // Persist the draft once the user (or a prefill) has touched it. Skipping the
  // pristine mount matters: writing "" there would wipe a stored draft before
  // it was restored.
  useEffect(() => {
    if (!dirtyRef.current || !draftKey) return;
    if (value.trim()) {
      window.localStorage.setItem(draftKey, value);
    } else {
      window.localStorage.removeItem(draftKey);
    }
  }, [value, draftKey]);

  const remaining = usageRemainingPercent ?? 0;
  const { low: lowUsage, exhausted: usageExhausted } = remainingUsageState(
    usageRemainingPercent,
    usageRemainingQuestions,
  );
  const emailGate = needsEmailVerification && plan === "FREE";
  const placeholder = !aiEnabled
    ? "เปิดให้ใช้งานในเฟสถัดไป"
    : emailGate
      ? "ยืนยันอีเมลก่อนใช้คำถามทดลอง"
      : categoryLocked
        ? "หมวดนี้ใช้ได้เมื่อซื้อแพ็กคำถาม"
        : "ถามเรื่องดวงของคุณได้เลย";

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    // One measure per keystroke, batched into the next frame so it never
    // forces layout in the middle of React's commit.
    const raf = requestAnimationFrame(() => {
      el.style.height = "auto";
      const next = Math.min(el.scrollHeight, 200);
      el.style.height = `${Math.max(next, 24)}px`;
    });
    return () => cancelAnimationFrame(raf);
  }, [value]);

  const submit = () => onSend(readValue());

  return (
    <div className="px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-4 md:px-8">
      {emailGate ? (
        <div className="mx-auto mb-2 flex max-w-3xl flex-wrap items-center justify-between gap-2 rounded-2xl border border-[var(--danger)]/35 bg-[var(--danger)]/10 px-3 py-2 text-xs text-[var(--foreground)]">
          <span>
            ยืนยันอีเมลก่อนใช้คำถามทดลอง — เช็กกล่องจดหมาย หรือกดส่งใหม่ที่แถบด้านบน
          </span>
        </div>
      ) : null}
      {lowUsage && !categoryLocked && !emailGate ? (
        <div className="mx-auto mb-2 flex max-w-3xl flex-wrap items-center justify-between gap-2 rounded-2xl border border-[var(--primary)]/30 bg-[var(--primary)]/10 px-3 py-2 text-xs text-[var(--foreground)]">
          <span>
            {usageExhausted
              ? "usage หมดแล้ว — เติม usage หรือเริ่มรอบแพ็กเกจใหม่เพื่อถามต่อ"
              : `เหลือ ${formatRemainingUsage(remaining, usageRemainingQuestions)} — เติม usage เพื่อถามต่อได้ไม่สะดุด`}
          </span>
          <a
            href="/account"
            className="shrink-0 font-semibold text-[var(--primary)] underline"
          >
            ดูแพ็กเกจ
          </a>
        </div>
      ) : null}
      {aiEnabled && !companions.length && COMPANION_QUESTION_PATTERN.test(value) ? (
        <p className="mx-auto mb-1 max-w-3xl text-[11px] text-[var(--muted)]">
          ถามเรื่องดวงคู่? กด <span className="text-[var(--primary)]">♡ ดูดวงสมพงษ์ (ดวงคู่)</span>{" "}
          แล้วใส่วันเกิดอีกฝ่าย จะได้วิเคราะห์จากดวงของทั้งสองคนจริง ๆ
        </p>
      ) : null}
      {/* One card, the way ChatGPT / Claude / assistant-ui lay it out: the
          question on top, its tools and the send button on a row inside the
          card. The tools used to sit in a separate row above it, which took a
          quarter of a phone screen before the user typed anything. */}
      <div className="mx-auto max-w-3xl rounded-[1.5rem] border border-[var(--border)] bg-[var(--surface)] shadow-[0_6px_24px_-12px_var(--shadow-color,rgba(0,0,0,0.5))] transition-colors duration-200 focus-within:border-[var(--primary)]/60">
        <textarea
          ref={textareaRef}
          value={value}
          rows={1}
          aria-label="ข้อความคำถาม"
          onChange={(e) => {
            dirtyRef.current = true;
            setValue(e.target.value);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              if (!emailGate && !disabled) submit();
            }
          }}
          disabled={!aiEnabled || emailGate || disabled || accountPending || usageExhausted}
          placeholder={placeholder}
          className="block max-h-[200px] min-h-6 w-full resize-none bg-transparent px-4 pt-3.5 pb-1 text-base leading-6 text-[var(--foreground)] antialiased outline-none placeholder:text-[var(--muted)] disabled:cursor-not-allowed"
        />
        <div className="flex items-center gap-1 px-2 pb-2 pt-1">
          {/* Wraps instead of clipping with a large system font. */}
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1">
            {/* The กระชับ / ละเอียด toggle is gone: one mode, length set by the question. */}
            <TransitDatePicker
              inline
              value={transitDate}
              onChange={(next) => onTransitDateChange?.(next)}
              disabled={!aiEnabled || emailGate}
            />
            <CompanionPicker
              inline
              value={companions}
              onChange={(next) => onCompanionsChange?.(next)}
              disabled={!aiEnabled || emailGate}
            />
          </div>
          {aiEnabled ? (
            <p className="hidden shrink-0 whitespace-nowrap px-1 text-[12px] text-[var(--muted)] sm:block">
              เหลือ{" "}
              <span
                className="font-semibold tabular-nums text-[var(--foreground)]"
                title="ประมาณจากคำถามทั่วไป คำถามยาว แชทยาว หรือโหมดละเอียดอาจใช้มากกว่านี้"
              >
                {usageRemainingPercent == null && usageRemainingQuestions == null
                  ? "…"
                  : formatRemainingUsage(remaining, usageRemainingQuestions)}
              </span>
            </p>
          ) : null}
          {streaming ? (
            <button
              type="button"
              onClick={onStop}
              className="press-scale flex size-10 shrink-0 items-center justify-center rounded-full bg-[var(--foreground)] text-[var(--background)] transition hover:opacity-80 md:size-9"
              aria-label="หยุดคำตอบ"
              title="หยุดคำตอบ"
            >
              <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor">
                <rect x="5" y="5" width="14" height="14" rx="2.5" />
              </svg>
            </button>
          ) : (
            <button
              type="button"
              onClick={submit}
              disabled={
                disabled ||
                accountPending ||
                !aiEnabled ||
                categoryLocked ||
                emailGate ||
                usageExhausted ||
                !value.trim()
              }
              className="press-scale flex size-10 shrink-0 items-center justify-center rounded-full bg-[var(--primary-fill)] text-[var(--primary-fill-foreground)] shadow-sm transition hover:bg-[var(--primary-fill-hover)] disabled:bg-[var(--surface-3)] disabled:text-[var(--muted-2)] disabled:shadow-none md:size-9"
              aria-label="ส่ง"
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                <path d="M12 19V5M5 12l7-7 7 7" />
              </svg>
            </button>
          )}
        </div>
      </div>
      {/* The one disclaimer on the chat screen. It also used to sit under every
          answer and again in a dismissible banner — four copies on one screen. */}
      <p
        data-compact-hide
        className="mx-auto mt-2 max-w-3xl text-balance text-center text-[11px] leading-4 text-[var(--muted-2)] sm:text-[12px]"
      >
        {compactDisclaimer} ·{" "}
        <a href="/disclaimer" className="underline hover:text-[var(--muted)]">
          ข้อจำกัดความรับผิด
        </a>
      </p>
      <SocialFollowLinks />
    </div>
  );
});
