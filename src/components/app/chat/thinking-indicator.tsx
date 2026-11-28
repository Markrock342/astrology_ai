"use client";

import { useEffect, useState } from "react";
import { type ThinkingPhase } from "./chat-model";

export const THINKING_PHASE_LABEL: Record<ThinkingPhase, string> = {
  chart: "กำลังคำนวณพื้นดวง…",
  memory: "กำลังวิเคราะห์เรือนและดาว…",
  writing: "กำลังเขียนคำทำนาย…",
};

export function formatElapsed(seconds: number): string {
  if (seconds < 60) return `${seconds} วินาที`;
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}:${String(s).padStart(2, "0")} นาที`;
}

/**
 * @param startedAt epoch ms the turn actually began (the PENDING row's
 *   createdAt, or the send timestamp). Timing off mount instead reset the
 *   counter to zero every time this remounted — switch chats and come back and
 *   a 90-second turn claimed it had been running for 2.
 */
export function ThinkingIndicator({
  phase,
  startedAt,
}: {
  phase?: ThinkingPhase | null;
  startedAt?: number;
}) {
  const [elapsed, setElapsed] = useState(0);
  const label =
    phase && THINKING_PHASE_LABEL[phase]
      ? THINKING_PHASE_LABEL[phase]
      : "กำลังเพ่งดวงดาว…";

  useEffect(() => {
    const started = startedAt ?? Date.now();
    const tick = () =>
      setElapsed(Math.max(0, Math.floor((Date.now() - started) / 1000)));
    tick();
    const id = window.setInterval(tick, 250);
    return () => window.clearInterval(id);
  }, [startedAt]);

  return (
    <div className="animate-fade-in flex flex-col gap-1.5">
      <div className="flex items-center gap-3">
        <div className="flex items-end gap-1.5">
          {[0, 1, 2, 3, 4].map((i) => (
            <span
              key={i}
              className="wave-dot inline-block h-1.5 w-1.5 rounded-full bg-[var(--primary)]"
              style={{ animationDelay: `${i * 0.12}s` }}
            />
          ))}
        </div>
        <span className="text-xs font-medium text-[var(--primary)]">{label}</span>
      </div>
      <p className="pl-0 text-[11px] tabular-nums text-[var(--muted-2)]">
        ใช้เวลาไปแล้ว{" "}
        <span className="font-medium text-[var(--muted)]">
          {formatElapsed(elapsed)}
        </span>
        {elapsed >= 20 ? (
          <span className="ml-1 opacity-80">· นานกว่าปกติ แต่ยังทำงานอยู่</span>
        ) : null}
      </p>
    </div>
  );
}
