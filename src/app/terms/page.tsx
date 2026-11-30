import type { Metadata } from "next";
import { LegalPage, Section } from "@/components/site/legal-page";

export const metadata: Metadata = {
  title: "شروط الاستخدام",
  description: "شروط استخدام Orderly لتجار السوشيال ميديا وعملائهم.",
  alternates: { canonical: "/terms" },
  openGraph: { title: "شروط الاستخدام | Orderly", description: "شروط استخدام Orderly لتجار السوشيال ميديا وعملائهم.", url: "/terms", type: "website", locale: "ar_EG", siteName: "Orderly", images: ["/og.png"] },
};

export default function TermsPage() {
  return (
    <LegalPage title="شروط الاستخدام" updated="نوفمبر 2026">
      <Section title="إيه هي Orderly">
        <p>Orderly أداة لإدارة الطلبات. التاجر بيسجل طلباته ويتابع حالتها، والعميل بيشوف حالة طلبه من رابط تتبع. Orderly مش طرف في البيع، والعلاقة بين التاجر والعميل بينهم هم.</p>
      </Section>
      <Section title="حساب التاجر">
        <p>التاجر مسؤول عن صحة بياناته وعن الحفاظ على كلمة السر. ممنوع استخدام المنصة في بيع منتجات ممنوعة قانونًا أو في أي نشاط احتيالي.</p>
        <p>ممكن نوقف أي حساب بيخالف الشروط أو بيضر بباقي المستخدمين.</p>
      </Section>
      <Section title="الطلبات والدفع">
        <p>التاجر هو اللي بيحدد الأسعار والشحن وطرق الدفع، وهو المسؤول عن تنفيذ الطلب. Orderly بتحسب الإجمالي من أسعار المتجر وقت الطلب. الدفع الإلكتروني، لو التاجر فعّله، بيتم عن طريق بوابة الدفع نفسها، ومبنمسكش فلوس العملاء.</p>
      </Section>
      <Section title="الباقة المجانية">
        <p>فيه حد شهري لعدد الطلبات المقبولة في الباقة المجانية. التفاصيل الحالية ظاهرة في الصفحة الرئيسية وفي لوحة التاجر.</p>
      </Section>
      <Section title="المسؤولية">
        <p>بنحاول نحافظ على الخدمة شغالة، لكن مفيش ضمان إنها تشتغل بدون انقطاع. التاجر مسؤول عن مراجعة طلباته قبل التنفيذ.</p>
      </Section>
      <Section title="التواصل">
        <p>لأي سؤال عن الشروط، تواصل معانا من صفحة التواصل.</p>
      </Section>
    </LegalPage>
  );
}
