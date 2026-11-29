import { redirect } from "next/navigation";
import { IS_DEMO } from "@/lib/config";
import { isAdminAction } from "@/app/actions/auth";
import { AdminShell } from "@/components/admin/shell";

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  if (!IS_DEMO) {
    const access = await isAdminAction();
    if (!access.admin) redirect("/admin/login");
    if (access.mfa === "enroll") redirect("/admin/mfa?mode=enroll");
    if (access.mfa === "required") redirect("/admin/mfa?mode=verify");
  }
  return <AdminShell>{children}</AdminShell>;
}
