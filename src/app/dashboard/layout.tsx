import { redirect } from "next/navigation";
import { IS_DEMO } from "@/lib/config";
import { getSessionAction } from "@/app/actions/auth";
import { DashboardShell } from "@/components/dashboard/shell";

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  let session = null;
  if (!IS_DEMO) {
    session = await getSessionAction();
    if (!session) redirect("/login");
  }
  return <DashboardShell initialSession={session}>{children}</DashboardShell>;
}
