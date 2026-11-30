"use client";

import { useEffect, useState } from "react";

/** Shown only with ?debug=1 on the login pages: why the 3D robot does or does not appear on this device. */
export function BotDebug() {
  const [on, setOn] = useState(false);
  const [line, setLine] = useState("");
  useEffect(() => {
    if (!new URLSearchParams(window.location.search).has("debug")) return;
    setOn(true);
    const nav = navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string }; deviceMemory?: number };
    let gl = "لا";
    try {
      const c = document.createElement("canvas");
      gl = c.getContext("webgl2") ? "webgl2" : c.getContext("webgl") ? "webgl1" : "لا";
    } catch {
      gl = "خطأ";
    }
    const base = [
      `عرض الشاشة ${window.innerWidth}px (لازم 1024+)`,
      `WebGL: ${gl}`,
      `تقليل الحركة: ${window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "نعم" : "لا"}`,
      `توفير بيانات: ${nav.connection?.saveData ? "نعم" : "لا"}`,
      `شبكة: ${nav.connection?.effectiveType ?? "؟"}`,
      `ذاكرة/أنوية: ${nav.deviceMemory ?? "؟"}/${nav.hardwareConcurrency ?? "؟"}`,
    ].join(" | ");
    const t0 = performance.now();
    let dl = "الملف: جاري الفحص";
    fetch("/models/robot.glb", { cache: "no-store" })
      .then(async (r) => {
        const buf = await r.arrayBuffer();
        dl = `الملف: ${r.status} ${(buf.byteLength / 1024).toFixed(0)}KB في ${((performance.now() - t0) / 1000).toFixed(1)}ث`;
      })
      .catch(() => {
        dl = "الملف: فشل التحميل";
      });
    const id = setInterval(() => {
      const st = (window as unknown as { __botStatus?: string }).__botStatus ?? "لم يبدأ";
      setLine(`الروبوت: ${st}\n${dl}\n${base}`);
    }, 500);
    return () => clearInterval(id);
  }, []);
  if (!on) return null;
  return (
    <p dir="rtl" className="fixed inset-x-2 bottom-2 z-50 whitespace-pre-line rounded-lg bg-black/85 p-2 text-[11px] leading-5 text-white" role="status">
      {line}
    </p>
  );
}
