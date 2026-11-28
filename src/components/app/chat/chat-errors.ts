import { type ChatState, type PendingRetry, type ScopeTarget } from "./chat-model";

/** Errors where retry reuses the same Idempotency-Key (no double charge). */
export const RETRYABLE_ERRORS = new Set([
  "AI_TIMEOUT",
  "AI_PROVIDER_ERROR",
  "AI_CAPACITY",
  "RATE_LIMITED",
  "NETWORK",
  "INTERNAL",
]);

/** Errors that should offer upgrade / account CTA (not retry). */
export const UPGRADE_ERRORS = new Set([
  "CHAT_REQUIRES_PRO",
  "TRANSIT_REQUIRES_PRO",
  "FOLLOWUP_REQUIRES_PRO",
  "CATEGORY_LOCKED",
  "QUOTA_EXCEEDED",
]);

/** Map API error codes (lib/errors.ts) to friendly Thai messages. */
export const ERROR_MESSAGES: Record<string, string> = {
  // The team's wording (Sep 2026); the box adds the button to buy more.
  NO_QUOTA: "คำถามของคุณหมดแล้ว — ซื้อแพ็กคำถามเพื่อถามต่อได้ที่นี่",
  CATEGORY_LOCKED:
    "หมวดนี้ใช้ได้เมื่อซื้อแพ็กคำถาม — แพ็ก Free ถามได้เฉพาะหมวดฟรี",
  CHAT_REQUIRES_PRO: "ซื้อแพ็กคำถามก่อนจึงจะสนทนากับ AI ได้",
  CHAT_REQUIRES_PRO_PENDING:
    "สลิปของคุณอยู่ระหว่างตรวจสอบ ปกติภายใน 1–2 วันทำการ — หลังอนุมัติจะแชทได้ทันที",
  TRANSIT_REQUIRES_PRO:
    "ดวงจรใช้ได้เมื่อซื้อแพ็กคำถาม — ซื้อแล้วถามได้ทุกหมวด",
  FOLLOWUP_REQUIRES_PRO:
    "ถามต่อในบทสนทนาเดิมได้เมื่อซื้อแพ็กคำถาม — เริ่มคำถามใหม่ได้ตราบใดที่ยังมีคำถามเหลือ",
  EMAIL_NOT_VERIFIED:
    "ยืนยันอีเมลก่อนใช้คำถามทดลอง — เช็กกล่องจดหมายของคุณได้เลย",
  CHART_NOT_READY:
    "ยังคำนวณพื้นดวงไม่สำเร็จ กรุณาตรวจสอบข้อมูลวันเกิดแล้วลองใหม่",
  AI_TIMEOUT: "หมอดูใช้เวลานานเกินไป ลองถามใหม่อีกครั้ง (ไม่ถูกหัก usage)",
  AI_PROVIDER_ERROR: "ระบบทำนายขัดข้องชั่วคราว ลองใหม่อีกครั้ง (ไม่ถูกหัก usage)",
  // The bubble above already says why (the site is busy); this line only adds
  // that nothing was charged, instead of repeating the paragraph.
  AI_CAPACITY: "ไม่ถูกหัก usage · ลองใหม่อีกครั้งภายหลังได้เลย",
  VALIDATION: "กรุณากรอกข้อมูลวันเกิดก่อนเริ่มดูดวง",
  RATE_LIMITED: "ถามถี่เกินไป รอสักครู่แล้วลองใหม่",
  QUOTA_EXCEEDED:
    "ถึงเพดานป้องกันการใช้งานของรอบนี้แล้ว กรุณารอรีเซ็ตหรือติดต่อแอดมิน",
  UNAUTHENTICATED: "เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่",
  USER_DISABLED: "บัญชีนี้ถูกระงับการใช้งาน กรุณาติดต่อแอดมิน",
  FEATURE_DISABLED: "ระบบดูดวงด้วย AI กำลังอยู่ระหว่างพัฒนา",
  NATAL_QA_DISABLED:
    "ถามต่อในแชทนี้ได้เลย",
  MAINTENANCE: "ไม่ถูกหัก usage · ลองใหม่เมื่อระบบเปิดอีกครั้ง",
};

export async function parseApiJson(res: Response) {
  try {
    return await res.json();
  } catch {
    return null;
  }
}

export function localizeApiError(message: string | undefined, fallback: string): string {
  if (!message?.trim()) return fallback;
  const trimmed = message.trim();
  if (/myhora|scrap(?:e|ed|ing)?|formula-pipeline/i.test(trimmed)) {
    return fallback;
  }
  if (
    trimmed === "Something went wrong" ||
    trimmed.includes("connection pool") ||
    trimmed.includes("Timed out fetching a new connection")
  ) {
    return "ระบบฐานข้อมูลไม่ว่างชั่วคราว กรุณารอสักครู่แล้วลองใหม่";
  }
  return trimmed;
}

export function applyApiError(
  code: string,
  message: string | undefined,
  setters: {
    setErrorCode: (code: string | null) => void;
    setErrorText: (text: string | null) => void;
    setState: (state: ChatState) => void;
    setPendingRetry: (retry: PendingRetry | null) => void;
    setScopeTarget?: (target: ScopeTarget | null) => void;
  },
  retry: PendingRetry | null,
  opts?: { hasPendingPayment?: boolean; details?: unknown },
) {
  setters.setErrorCode(code);
  const details = opts?.details as
    | (Partial<ScopeTarget> & {
        targetSlug?: string;
        targetLabel?: string;
      })
    | undefined;
  const detailSlug = details?.slug ?? details?.targetSlug;
  const detailLabel = details?.label ?? details?.targetLabel;
  setters.setScopeTarget?.(
    code === "CATEGORY_SCOPE_MISMATCH" &&
      typeof detailSlug === "string" &&
      typeof detailLabel === "string"
      ? {
          slug: detailSlug,
          label: detailLabel,
          requiresPro: Boolean(details?.requiresPro),
        }
      : null,
  );
  if (code === "CATEGORY_LOCKED") {
    setters.setState("locked");
    setters.setPendingRetry(null);
    return;
  }
  const pendingChatMsg =
    code === "CHAT_REQUIRES_PRO" && opts?.hasPendingPayment
      ? ERROR_MESSAGES.CHAT_REQUIRES_PRO_PENDING
      : null;
  // For a KNOWN code, the curated Thai message wins — the raw server string
  // (often English, e.g. "AI request failed") was shadowing it. Fall back to the
  // localized server message only for codes we have no copy for.
  const curated = ERROR_MESSAGES[code];
  setters.setErrorText(
    pendingChatMsg ??
      curated ??
      localizeApiError(message, "เกิดข้อผิดพลาด ลองใหม่อีกครั้ง"),
  );
  setters.setState(
    code === "NO_QUOTA" || code === "QUOTA_EXCEEDED" ? "no-quota" : "error",
  );
  if (!RETRYABLE_ERRORS.has(code)) {
    setters.setPendingRetry(null);
  } else if (retry) {
    setters.setPendingRetry(retry);
  }
}
