/**
 * A row named as a backup but left on อัตโนมัติ can still answer: with no
 * ตัวตอบหลัก set, routing picks 3.7 / 3.6 Flash by model name (router.ts) —
 * A's "Pro — Gemini 3.7 Flash (fallback)" took most answers (Dec 2026).
 */
export function looksLikeUnmarkedBackup(cfg: { displayName: string; role: string | null }): boolean {
  return !cfg.role && /fallback|backup|สำรอง/i.test(cfg.displayName);
}
