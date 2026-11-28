"use client";

import { softNavigate, isPlainLeftClick } from "../chat-nav";
import { type ScopeTarget } from "./chat-model";
import { UPGRADE_ERRORS, ERROR_MESSAGES } from "./chat-errors";

export function ErrorBanner({
  state,
  errorCode,
  errorText,
  scopeTarget,
  onRetry,
}: {
  state: "error" | "no-quota";
  errorCode: string | null;
  errorText: string | null;
  scopeTarget?: ScopeTarget | null;
  onRetry?: () => void;
}) {
  const showUpgrade =
    state === "no-quota" ||
    (errorCode != null && UPGRADE_ERRORS.has(errorCode));
  const quotaExceeded = errorCode === "QUOTA_EXCEEDED";
  const showBirthProfile =
    errorCode === "VALIDATION" && errorText === ERROR_MESSAGES.VALIDATION;

  return (
    <div className="animate-fade-in flex flex-col items-start gap-2">
      <p className="text-sm text-[var(--danger)]">
        {errorText ?? "เกิดข้อผิดพลาด ลองใหม่อีกครั้ง"}
      </p>
      <div className="flex flex-wrap gap-2">
        {errorCode === "CATEGORY_SCOPE_MISMATCH" && scopeTarget ? (
          <a
            href={
              scopeTarget.requiresPro
                ? "/account"
                : `/dashboard?cat=${scopeTarget.slug}`
            }
            onClick={(event) => {
              if (scopeTarget.requiresPro) return;
              if (
                isPlainLeftClick(event) &&
                softNavigate(`/dashboard?cat=${scopeTarget.slug}`)
              ) {
                event.preventDefault();
              }
            }}
            className="press-scale rounded-xl bg-[var(--primary-fill)] px-4 py-2 text-xs font-semibold text-[var(--primary-fill-foreground)] transition hover:bg-[var(--primary-fill-hover)]"
          >
            {scopeTarget.requiresPro
              ? `ปลดล็อกหมวด${scopeTarget.label}`
              : `เปิดหมวด${scopeTarget.label}`}
          </a>
        ) : null}
        {onRetry && (
          <button
            type="button"
            onClick={onRetry}
            className="press-scale rounded-xl border border-[var(--border)] bg-[var(--surface-2)] px-4 py-2 text-xs font-semibold text-[var(--foreground)] transition hover:border-[var(--primary)]"
          >
            ลองใหม่
          </button>
        )}
        {showUpgrade && (
          <a
            href={
              state === "no-quota" && !quotaExceeded
                ? // Question packs: everyone buys the same way. The old
                  // monthly Pro page still has a #payment anchor.
                  "/account#payment"
                : "/account"
            }
            className="press-scale rounded-xl bg-[var(--primary-fill)] px-4 py-2 text-xs font-semibold text-[var(--primary-fill-foreground)] transition hover:bg-[var(--primary-fill-hover)]"
          >
            {quotaExceeded
              ? "ดูแพ็กเกจ / รอวันใหม่"
              : state === "no-quota"
                ? "ซื้อแพ็กคำถาม"
                : "ซื้อแพ็กคำถาม"}
          </a>
        )}
        {showBirthProfile && (
          <a
            href="/onboarding"
            className="press-scale rounded-xl border border-[var(--border)] bg-[var(--surface-2)] px-4 py-2 text-xs font-semibold text-[var(--foreground)] transition hover:border-[var(--primary)]"
          >
            กรอกข้อมูลวันเกิด
          </a>
        )}
      </div>
    </div>
  );
}
