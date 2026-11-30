import type { Metadata } from "next";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { pepperAvailable } from "@/lib/admin-code";
import { RESET_TICKET_COOKIE, readResetTicket } from "@/lib/reset-code";
import { NewPasswordForm } from "./new-password-form";

export const metadata: Metadata = {
  title: "كلمة سر جديدة",
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

export default async function NewPasswordPage() {
  const ticket = (await cookies()).get(RESET_TICKET_COOKIE)?.value;
  if (!pepperAvailable() || !readResetTicket(ticket, process.env.ADMIN_CODE_PEPPER as string)) redirect("/forgot-password");
  return <NewPasswordForm />;
}
