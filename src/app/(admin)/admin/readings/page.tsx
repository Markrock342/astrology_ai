import { redirect } from "next/navigation";
import { FEATURES } from "@/config/features";
import { ReadingTracePanel } from "@/components/admin/reading-trace-panel";

export default async function AdminReadingsPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  if (!FEATURES.aiAdmin) redirect("/admin/dashboard");
  // ?id=… opens one reading — the feedback page links misses here.
  const id = (await searchParams).id;
  return <ReadingTracePanel initialOpenId={typeof id === "string" ? id : undefined} />;
}
