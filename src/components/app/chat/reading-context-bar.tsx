"use client";


export function ReadingContextBar({
  mode,
  category,
  detail,
}: {
  mode: "natal" | "transit" | "reference";
  category?: string;
  detail?: string | null;
}) {
  const label = mode === "reference" ? "กำลังดู" : "กำลังสนทนา";
  const hint =
    mode === "transit"
      ? "แต่ละคำตอบบอกไว้ว่าอ่านจากอะไร"
      : mode === "reference"
        ? "ข้อมูลพื้นดวงที่ระบบใช้"
        : "สรุปอัตโนมัติ ไม่หัก usage";

  return (
    <div className="shrink-0 border-b border-[var(--border)] bg-[var(--surface)] px-4 py-2.5 md:px-8">
      <div className="mx-auto flex max-w-5xl items-center justify-between gap-3">
        <p className="min-w-0 text-sm text-[var(--foreground)]">
          <span className="font-semibold text-[var(--primary)]">{label}:</span>
          {/* Say WHAT is being read, not which admin category the thread
              belongs to — both buttons opened the same category and users
              read the label as the reading type. */}
          {/* A chat thread is not one mode: each answer picks พื้นดวงเดิม,
              ดวงจร or a timeline and says so above itself. "ดวงจร" here sat
              over a birth-chart answer and read as a contradiction. */}
          <span> {mode === "transit" ? "ดูดวงตามคำถาม" : (category ?? "พื้นดวงเดิม")}</span>
          {detail ? (
            <span className="hidden text-[var(--muted)] sm:inline"> · ดวงจรล่าสุด {detail}</span>
          ) : null}
        </p>
        <span className="hidden shrink-0 text-[11px] text-[var(--muted-2)] sm:inline">{hint}</span>
      </div>
    </div>
  );
}
