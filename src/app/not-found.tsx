import Link from "next/link";

export const metadata = { title: "الصفحة مش موجودة", robots: { index: false, follow: false } };

export default function NotFound() {
  return (
    <main className="grid min-h-screen place-items-center bg-sand-50 px-4 text-center">
      <div className="max-w-sm">
        <p className="text-5xl font-extrabold text-brand-600">404</p>
        <h1 className="mt-3 text-xl font-extrabold text-ink">الصفحة دي مش موجودة</h1>
        <p className="mt-2 text-sm leading-7 text-ink-soft">ممكن الرابط اتغيّر أو اتكتب غلط. ارجع للرئيسية وكمّل من هناك.</p>
        <Link href="/" className="mt-5 inline-block rounded-xl bg-brand-600 px-5 py-2.5 text-sm font-bold text-white hover:bg-brand-700">
          الصفحة الرئيسية
        </Link>
      </div>
    </main>
  );
}
