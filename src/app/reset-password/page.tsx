import { redirect } from "next/navigation";

// Resetting by link is gone: the code flow lives on the forgot-password page.
export default function ResetPasswordPage() {
  redirect("/forgot-password");
}
