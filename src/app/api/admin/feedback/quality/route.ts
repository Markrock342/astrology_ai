import { handle, ok } from "@/lib/http";
import { requireAdmin } from "@/server/auth/rbac";
import { getFeedbackQuality } from "@/server/admin/feedback-quality-service";

/** GET /api/admin/feedback/quality — ตรง / ไม่ตรง broken down, with the misses. */
export async function GET() {
  return handle(async () => {
    await requireAdmin();
    return ok(await getFeedbackQuality(), { headers: { "Cache-Control": "private, no-store" } });
  });
}
