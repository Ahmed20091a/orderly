"use client";

import { useEffect, useState } from "react";

/** Shown on the sign-in pages right after a password was changed with a code. */
export function ResetNotice() {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    setShown(new URLSearchParams(window.location.search).get("reset") === "1");
  }, []);
  if (!shown) return null;
  return (
    <p role="status" className="rounded-xl bg-brand-50 p-3 text-[12.5px] leading-6 text-brand-800">
      اتغيرت كلمة السر. سجّل دخول بالكلمة الجديدة.
    </p>
  );
}
