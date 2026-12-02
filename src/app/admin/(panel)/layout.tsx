import { redirect } from "next/navigation";
import { IS_DEMO } from "@/lib/config";
import { adminTotpEnrolledAction, getSessionAction, isAdminAction } from "@/app/actions/auth";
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
  // reminder only (round-8 reviewer item): enrollment stays optional until the owner
  // approves the proposed enforcement date; a lookup failure never nags
  const totpEnrolled = IS_DEMO ? true : await adminTotpEnrolledAction().catch(() => true);
  return <AdminShell initialSession={session} mfaReminder={!totpEnrolled}>{children}</AdminShell>;
}
