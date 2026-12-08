"use client";

import { useEffect, useState } from "react";
import type { FeedbackQuality, QualityRow } from "@/server/admin/feedback-quality-service";
import { Badge, Card, TableShell, Td, Th, adminFetch } from "./ui";
import { adminDay } from "@/lib/admin-dates";

const pct = (row: { up: number; down: number }) =>
  row.up + row.down > 0 ? `${Math.round((row.up / (row.up + row.down)) * 100)}%` : "—";

function Breakdown({ title, rows }: { title: string; rows: QualityRow[] }) {
  return (
    <Card>
      <h3 className="text-sm font-semibold">{title}</h3>
      {rows.length === 0 ? (
        <p className="mt-3 text-sm text-[var(--muted)]">ยังไม่มีผู้ใช้กดตรงหรือไม่ตรง</p>
      ) : (
        <table className="mt-3 w-full text-sm">
          <thead>
            <tr className="text-left text-[11px] text-[var(--muted)]">
              <th className="pb-2 font-medium">กลุ่ม</th>
              <th className="pb-2 text-right font-medium">ตรง</th>
              <th className="pb-2 text-right font-medium">ไม่ตรง</th>
              <th className="pb-2 text-right font-medium">ตรง %</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.key} className="border-t border-[var(--border)]/60">
                <td className="py-2 pr-2">{row.label}</td>
                <td className="py-2 text-right tabular-nums text-[var(--secondary-active)]">{row.up}</td>
                <td className="py-2 text-right tabular-nums text-[var(--danger)]">{row.down}</td>
                <td className="py-2 text-right tabular-nums">{pct(row)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Card>
  );
}

/** Where answers miss: ตรง / ไม่ตรง by topic, plan, model and lagna edge. */
export function FeedbackQualitySection() {
  const [data, setData] = useState<FeedbackQuality | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    adminFetch<FeedbackQuality>("/api/admin/feedback/quality")
      .then((result) => active && setData(result))
      .catch((e) => active && setError(e instanceof Error ? e.message : "โหลดข้อมูลไม่สำเร็จ"));
    return () => {
      active = false;
    };
  }, []);

  if (error) return <p role="alert" className="mt-4 text-sm text-[var(--danger)]">{error}</p>;
  if (!data) return <p className="mt-4 text-sm text-[var(--muted)]">กำลังโหลดผลตรง / ไม่ตรง…</p>;

  return (
    <section className="mt-6">
      <h2 className="text-base font-semibold">คำทำนายตรงไหม — แยกตามกลุ่ม</h2>
      <p className="mt-1 text-xs leading-5 text-[var(--muted)]">
        จากการกดตรง / ไม่ตรงล่าสุด {data.considered.toLocaleString()} ครั้ง · กลุ่มที่ไม่ตรงมากอยู่บนสุด ·
        ถ้ากลุ่ม「ลัคนาใกล้รอยต่อ」ไม่ตรงมากกว่ากลุ่มอื่นชัดเจน แปลว่าปัญหาน่าจะมาจากเวลาเกิด ไม่ใช่การตีความ
      </p>
      <div className="mt-3 grid gap-4 lg:grid-cols-2">
        <Breakdown title="ตามหมวด" rows={data.byCategory} />
        <Breakdown title="ตามลัคนาใกล้รอยต่อ" rows={data.byLagnaEdge} />
        <Breakdown title="ตามโมเดล AI" rows={data.byModel} />
        <Breakdown title="ตามแพ็กเกจ" rows={data.byPlan} />
      </div>

      <h2 className="mt-6 text-base font-semibold">คำตอบที่ถูกกดว่าไม่ตรง (ล่าสุด {data.misses.length})</h2>
      {data.misses.length === 0 ? (
        <p className="mt-2 text-sm text-[var(--muted)]">ยังไม่มีคำตอบที่ถูกกดว่าไม่ตรง</p>
      ) : (
        <div className="mt-3">
          <TableShell>
            <thead>
              <tr>
                <Th>วันที่</Th>
                <Th>คำถาม / คำตอบ</Th>
                <Th>เหตุผลจากผู้ใช้</Th>
                <Th>ข้อมูลดวง</Th>
                <Th>{""}</Th>
              </tr>
            </thead>
            <tbody>
              {data.misses.map((m) => (
                <tr key={m.feedbackId} className="align-top">
                  <Td className="whitespace-nowrap text-xs text-[var(--muted)]">{adminDay(m.createdAt)}</Td>
                  <Td className="max-w-[28rem]">
                    <p className="font-medium">{m.question ?? "—"}</p>
                    <p className="mt-1 line-clamp-3 text-xs leading-5 text-[var(--muted)]">{m.answerExcerpt}</p>
                  </Td>
                  <Td className="max-w-[16rem] text-sm">{m.reason ?? <span className="text-[var(--muted-2)]">—</span>}</Td>
                  <Td>
                    <div className="flex max-w-[14rem] flex-wrap gap-1">
                      {m.category && <Badge>{m.category}</Badge>}
                      {m.plan && <Badge>{m.plan}</Badge>}
                      {m.modelId && <Badge>{m.modelId}</Badge>}
                      {m.lagna && <Badge>ลัคนา{m.lagna}</Badge>}
                      {m.lagnaEdge && (
                        <Badge tone="red">
                          ใกล้รอยต่อ: {m.lagnaEdge.earlier ? "เร็วกว่า" : "ช้ากว่า"} {m.lagnaEdge.minutes} นาที = {m.lagnaEdge.sign}
                        </Badge>
                      )}
                    </div>
                  </Td>
                  <Td className="whitespace-nowrap">
                    {m.readingId ? (
                      <a className="text-xs font-semibold text-[var(--primary)] hover:underline" href={`/admin/readings?id=${m.readingId}`}>
                        ดูที่มาคำตอบ
                      </a>
                    ) : null}
                  </Td>
                </tr>
              ))}
            </tbody>
          </TableShell>
        </div>
      )}
    </section>
  );
}
