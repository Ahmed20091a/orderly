import Link from "next/link";
import { FlaskConical } from "lucide-react";

/**
 * The one banner every /demo page carries. It is deliberately impossible to miss:
 * the demo must never be mistaken for a real store or a real order.
 */
export function DemoBar() {
  return (
    <div className="relative z-40 border-b border-dashed border-amber-300 bg-amber-50 sm:sticky sm:top-0">
      <div className="mx-auto flex w-full max-w-4xl flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-2.5">
        <p className="flex items-center gap-1.5 text-[12px] font-semibold leading-5 text-amber-800">
          <FlaskConical className="h-3.5 w-3.5 shrink-0" />
          بيانات تجريبية — المتجر والطلبات وهمية، وأي حاجة تعملها هنا مش بتتحفظ ومش بتتبعت لحد.
        </p>
        <Link
          href="/register?from=demo"
          className="text-[12px] font-extrabold text-amber-800 underline decoration-amber-400 underline-offset-4 hover:text-amber-700"
        >
          اعمل متجرك الحقيقي مجانًا
        </Link>
      </div>
    </div>
  );
}

export function DemoChip() {
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-1 text-[11px] font-bold text-amber-900 ring-1 ring-inset ring-amber-300">
      بيانات تجريبية
    </span>
  );
}
