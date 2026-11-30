import { redirect } from "next/navigation";

// Old confirmation links land here: nothing to confirm by link any more.
export default function AuthConfirmPage() {
  redirect("/login");
}
