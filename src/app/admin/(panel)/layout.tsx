import { redirect } from "next/navigation";
import { IS_DEMO } from "@/lib/config";
import { getSessionAction, isAdminAction } from "@/app/actions/auth";
import { AdminShell } from "@/components/admin/shell";

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  let session = null;
  if (!IS_DEMO) {
    const [access, current] = await Promise.all([isAdminAction(), getSessionAction()]);
    if (!access.admin || !current) redirect("/admin/login");
    session = current;
    if (access.mfa === "enroll") redirect("/admin/mfa?mode=enroll");
    if (access.mfa === "required") redirect("/admin/mfa?mode=verify");
  }
  return <AdminShell initialSession={session}>{children}</AdminShell>;
}
