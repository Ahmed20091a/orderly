import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { loginWithReturn } from "@/lib/safe-next";
import { IS_DEMO } from "@/lib/config";
import { getSessionAction } from "@/app/actions/auth";
import { DashboardShell } from "@/components/dashboard/shell";

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  let session = null;
  if (!IS_DEMO) {
    session = await getSessionAction();
    if (!session) redirect(loginWithReturn((await headers()).get("x-pathname") ?? ""));
    // The dashboard is the merchant area: customers go to their account area, and an
    // admin without a store uses the admin panel's own path. The DB already denies
    // non-sellers via seller_is_active() RLS policies; this keeps the UI honest too.
    if (session.isCustomer) redirect("/account");
    if (session.hasStore === false && session.isAdmin) redirect("/admin");
  }
  return <DashboardShell initialSession={session}>{children}</DashboardShell>;
}
