/**
 * Temporary mirror banner. Only rendered when NEXT_PUBLIC_MIRROR_BANNER is "1",
 * which is set on the temporary Cloudflare copy and nowhere else. It exists so
 * nobody mistakes the mirror for the real site.
 */
export function MirrorBanner() {
  return (
    <div
      dir="rtl"
      role="status"
      className="w-full bg-amber-400 px-3 py-1.5 text-center text-[12px] font-semibold leading-5 text-amber-950"
    >
      نسخة تجريبية مؤقتة (مرآة) — الموقع الرسمي: orderly-eg.vercel.app
    </div>
  );
}
