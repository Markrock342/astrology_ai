"use client";

import { useEffect, useState } from "react";
import { BrandMark } from "@/components/brand-logo";
import { CMS_DEFAULTS, CMS_KEYS, type CmsChatStarter, type CmsChatUi } from "@/lib/cms-keys";

export const GUIDE_SEEN_KEY = "horasard.firstVisitGuide.v1";

/**
 * How the chat works, folded into one line under the welcome. It used to open
 * as a four-step card above the example questions on every first visit and
 * pushed them below the fold on phones. "เข้าใจแล้ว" hides it on this device.
 */
export function FirstVisitGuide({ copy }: { copy: CmsChatUi }) {
  const [show, setShow] = useState(false);
  useEffect(() => {
    try {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- localStorage hydrate
      setShow(window.localStorage.getItem(GUIDE_SEEN_KEY) !== "1");
    } catch {
      setShow(false);
    }
  }, []);
  if (!show) return null;
  const close = () => {
    setShow(false);
    try {
      window.localStorage.setItem(GUIDE_SEEN_KEY, "1");
    } catch {
      /* private mode: shows again next time, harmless */
    }
  };
  return (
    <details className="group/guide animate-fade-up stagger-3 mt-6 w-full max-w-xl text-left">
      <summary className="mx-auto flex w-fit cursor-pointer list-none items-center gap-1.5 rounded-full px-3 py-1.5 text-[13px] text-[var(--muted)] transition hover:bg-[var(--surface-2)] hover:text-[var(--foreground)] [&::-webkit-details-marker]:hidden">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden className="text-[var(--primary)]">
          <circle cx="12" cy="12" r="9" />
          <path d="M12 16v-4M12 8h.01" />
        </svg>
        {copy.guideTitle}
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden className="transition group-open/guide:rotate-180">
          <path d="M6 9l6 6 6-6" />
        </svg>
      </summary>
      <div className="mt-2 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 shadow-sm">
        <ol className="space-y-2 text-[14px] leading-6 text-[var(--foreground)]">
          {copy.guideSteps.map((step, i) => (
            <li key={`${step.title}-${i}`} className="flex gap-2.5">
              <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--primary-fill)] text-[11px] font-semibold text-[var(--primary-fill-foreground)]">
                {i + 1}
              </span>
              <span>
                <b className="font-semibold">{step.title}</b>{" "}
                <span className="text-[var(--muted)]">{step.body}</span>
              </span>
            </li>
          ))}
        </ol>
        <div className="mt-3 flex justify-end">
          <button
            type="button"
            onClick={close}
            className="rounded-lg px-3 py-1.5 text-[13px] font-medium text-[var(--primary)] transition hover:bg-[var(--surface-2)]"
          >
            เข้าใจแล้ว
          </button>
        </div>
      </div>
    </details>
  );
}

/**
 * Four starter cards, each with a subject AND a period — a broad question
 * gets a broad answer, and new users didn't know how to ask. One card per
 * topic first, in the admin's order, then topped up with the rest.
 */
export function starterCards(
  plan: "FREE" | "PRO",
  starters: CmsChatStarter[] = (CMS_DEFAULTS[CMS_KEYS.chatUi] as CmsChatUi).starters ?? [],
): Array<{ topic: string; question: string }> {
  const open = starters.filter((s) => plan === "PRO" || !s.pro);
  const seen = new Set<string>();
  const firsts: CmsChatStarter[] = [];
  const rest: CmsChatStarter[] = [];
  for (const s of open) {
    if (seen.has(s.topic)) rest.push(s);
    else {
      seen.add(s.topic);
      firsts.push(s);
    }
  }
  return [...firsts, ...rest].slice(0, 4).map(({ topic, question }) => ({ topic, question }));
}

/** Plain text with **bold** runs, for the admin-edited welcome line. */
function withBold(text: string) {
  return text.split("**").map((part, i) =>
    i % 2 === 1 ? (
      <b key={i} className="font-semibold text-[var(--foreground)]">
        {part}
      </b>
    ) : (
      part
    ),
  );
}

/**
 * The new-chat screen, after assistant-ui's ThreadWelcome (MIT): a centred
 * welcome and a 2×2 grid of example questions, each card naming its topic.
 * Was a row of pills per topic under a tutorial card, pinned to the top.
 */
export function EmptyState({
  plan,
  onPick,
  emailGate = false,
  pending = false,
  chatUi,
}: {
  categories: Array<{
    slug: string;
    label: string;
    suggestedQuestions?: string[];
  }>;
  plan: "FREE" | "PRO";
  onPick: (q: string) => void;
  emailGate?: boolean;
  /** Plan not known yet: hold the cards' places instead of showing the Free set. */
  pending?: boolean;
  chatUi: CmsChatUi;
}) {
  const cards = starterCards(plan, chatUi.starters);

  return (
    <div className="mx-auto flex min-h-[calc(100dvh-17rem)] w-full max-w-2xl flex-col items-center justify-center py-6 text-center">
      <div className="animate-fade-up flex h-14 w-14 items-center justify-center rounded-2xl border border-[var(--border)] bg-[var(--surface)] shadow-sm">
        <BrandMark size={30} />
      </div>
      <h1 className="animate-fade-up stagger-1 mt-5 text-[1.625rem] font-semibold leading-snug text-[var(--foreground)]">
        {chatUi.welcomeTitle || "ถามดวงได้เลย"}
      </h1>
      {chatUi.welcomeHint ? (
        <p className="animate-fade-up stagger-1 mt-2 max-w-md text-[15px] leading-relaxed text-[var(--muted)]">
          {withBold(chatUi.welcomeHint)}
        </p>
      ) : null}
      <div className="mt-8 grid w-full grid-cols-1 gap-2.5 sm:grid-cols-2">
        {pending
          ? cards.map((c) => (
              <div
                key={c.question}
                aria-hidden
                className="min-h-[4.5rem] rounded-[1rem] border border-[var(--border)] bg-[var(--surface)] shadow-sm"
              />
            ))
          : cards.map((c, i) => (
          <button
            key={c.question}
            type="button"
            disabled={emailGate}
            onClick={() => {
              if (emailGate) return;
              onPick(c.question);
            }}
            className={`animate-fade-up stagger-${Math.min(i + 2, 6)} press-scale group/card flex min-h-[4.5rem] flex-col items-start justify-center rounded-[1rem] border border-[var(--border)] bg-[var(--surface)] px-4 py-3 text-left shadow-sm transition hover:border-[var(--primary)]/60 hover:bg-[var(--surface-2)] disabled:cursor-not-allowed disabled:opacity-40`}
          >
            <span className="text-[12px] font-semibold text-[var(--primary)]">{c.topic}</span>
            <span className="mt-0.5 text-[15px] leading-snug text-[var(--foreground)]">{c.question}</span>
          </button>
        ))}
      </div>
      <FirstVisitGuide copy={chatUi} />
    </div>
  );
}

export function LockedState({ category }: { category?: string }) {
  return (
    <div className="mx-auto flex max-w-md flex-col items-center pt-20 text-center">
      <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-full border border-[var(--primary)]/40 text-[var(--primary)]">
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none">
          <rect x="5" y="11" width="14" height="9" rx="2" stroke="currentColor" strokeWidth="2" />
          <path d="M8 11V8a4 4 0 0 1 8 0v3" stroke="currentColor" strokeWidth="2" />
        </svg>
      </div>
      <p className="mb-2 rounded-full border border-[var(--primary)]/35 bg-[var(--primary)]/10 px-3 py-1 text-[11px] font-medium text-[var(--primary)]">
        สำหรับแพ็กคำถาม
      </p>
      <h2 className="text-lg font-semibold text-[var(--foreground)]">
        หมวด{category ? `“${category}”` : "นี้"}ยังไม่รวมใน Free
      </h2>
      <p className="mt-2 text-sm leading-relaxed text-[var(--muted)]">
        แพ็ก Free ถามได้เฉพาะหมวดฟรี · หมวดอื่นและโหมดดวงจรเปิดเมื่อซื้อแพ็กคำถาม
      </p>
      <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
        <a
          href="/account#payment"
          className="rounded-xl bg-[var(--primary-fill)] px-5 py-2.5 text-sm font-semibold text-[var(--primary-fill-foreground)] transition hover:bg-[var(--primary-fill-hover)]"
        >
          ซื้อแพ็กคำถาม
        </a>
      </div>
    </div>
  );
}
