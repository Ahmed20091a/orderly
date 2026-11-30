"use client";

/** Last resort when the root layout itself fails. Plain markup, no dependency on site styles. */
export default function GlobalError() {
  return (
    <html lang="ar" dir="rtl">
      <body>
        <main>
          <h1>حصلت مشكلة في تحميل الصفحة</h1>
          <p>جرّب تحدّث الصفحة.</p>
          <button type="button" onClick={() => window.location.reload()}>
            تحديث الصفحة
          </button>
        </main>
      </body>
    </html>
  );
}
