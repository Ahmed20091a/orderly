import { redirect } from "next/navigation";

// Accounts are confirmed with a code typed on the sign-up page, not by a link.
export default function ConfirmEmailPage() {
  redirect("/login");
}
