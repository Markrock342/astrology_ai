import type { LagnaEdge } from "@/types/chart";

/** Within this many minutes of birth time, the lagna hangs on the time. */
export const LAGNA_EDGE_WARN_MINUTES = 15;

export type NearLagnaEdge = { minutes: number; sign: string; earlier: boolean };

/** The nearer side, when it is within the warning window. */
export function nearLagnaEdge(edge: LagnaEdge | null | undefined): NearLagnaEdge | null {
  if (!edge) return null;
  const sides: NearLagnaEdge[] = [];
  if (edge.earlierMinutes != null && edge.earlierSign) sides.push({ minutes: edge.earlierMinutes, sign: edge.earlierSign, earlier: true });
  if (edge.laterMinutes != null && edge.laterSign) sides.push({ minutes: edge.laterMinutes, sign: edge.laterSign, earlier: false });
  const nearest = sides.sort((a, b) => a.minutes - b.minutes)[0];
  return nearest && nearest.minutes <= LAGNA_EDGE_WARN_MINUTES ? nearest : null;
}

/** One line for the chart page. */
export function lagnaEdgeNotice(edge: LagnaEdge | null | undefined): string | null {
  const near = nearLagnaEdge(edge);
  if (!near || !edge) return null;
  return (
    `ลัคนา${edge.lagna}ของคุณอยู่ใกล้รอยต่อราศี ถ้าเวลาเกิดจริง${near.earlier ? "เร็วกว่า" : "ช้ากว่า"}ที่กรอกไว้ ${near.minutes} นาที ` +
    `ลัคนาจะเป็นราศี${near.sign} และภพเรือนทั้งดวงจะเปลี่ยนตาม — ถ้ามีสูติบัตร ลองตรวจเวลาเกิดอีกครั้ง`
  );
}
