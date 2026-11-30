"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { getSourceStateAction } from "@/app/actions/sources";

const SEEN = "orderly_setup_seen";

/**
 * Setup lives on its own page, not on the daily summary. A merchant who has not finished it is sent there once per
 * browser session after signing in; "later" keeps them on the summary.
 */
export function SetupRedirect() {
  const router = useRouter();
  useEffect(() => {
    let live = true;
    getSourceStateAction().then((r) => {
      if (!live || !r.ok) return;
      if (r.data === null) {
        router.replace("/dashboard/connections?welcome=1");
        return;
      }
      if (r.data.done || r.data.skipped) return;
      try {
        if (sessionStorage.getItem(SEEN)) return;
        sessionStorage.setItem(SEEN, "1");
      } catch {
        return;
      }
      router.replace("/dashboard/setup");
    });
    return () => {
      live = false;
    };
  }, [router]);
  return null;
}
