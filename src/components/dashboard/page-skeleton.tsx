/** Shown while a dashboard page loads its code or data, so a click answers at once even on a slow connection. */
export function PageSkeleton() {
  return (
    <div className="space-y-4" aria-busy="true" aria-label="جاري التحميل">
      <div className="h-7 w-48 animate-pulse rounded-lg bg-slate-100" />
      <div className="surface space-y-3 p-4">
        {[0, 1, 2, 3].map((index) => (
          <div key={index} className="h-12 animate-pulse rounded-xl bg-slate-100" />
        ))}
      </div>
    </div>
  );
}
