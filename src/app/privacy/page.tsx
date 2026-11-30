import type { Metadata } from "next";
import { LegalPage, Section } from "@/components/site/legal-page";

export const metadata: Metadata = {
  title: "سياسة الخصوصية",
  description: "إزاي Orderly بتتعامل مع بيانات التجار والعملاء.",
  alternates: { canonical: "/privacy" },
  openGraph: { title: "سياسة الخصوصية | Orderly", description: "إزاي Orderly بتتعامل مع بيانات التجار والعملاء.", url: "/privacy", type: "website", locale: "ar_EG", siteName: "Orderly", images: ["/og.png"] },
};

export default function PrivacyPage() {
  return (
    <LegalPage title="سياسة الخصوصية" updated="نوفمبر 2026">
      <Section title="البيانات اللي بنحفظها">
        <p>للتاجر: اسم المتجر والاسم ورقم الموبايل والبريد وكلمة السر (محفوظة بشكل مشفر ومش بنقدر نقراها).</p>
        <p>للطلبات: اسم العميل ورقمه وعنوانه وتفاصيل الطلب اللي التاجر أو العميل بيكتبها.</p>
        <p>للتتبع: رابط التتبع بيعرض حالة الطلب بس، مش بيعرض رقم العميل ولا عنوانه.</p>
      </Section>
      <Section title="ليه بنستخدمها">
        <p>لتشغيل الحساب والطلبات وإرسال رسائل الحساب (تأكيد البريد واسترجاع كلمة السر). مبنبيعش البيانات ومبنستخدمهاش في إعلانات.</p>
      </Section>
      <Section title="مين بيشوفها">
        <p>التاجر بيشوف طلباته وبيانات عملائه بس. بنستخدم مزودي خدمة لاستضافة الموقع وقاعدة البيانات وإرسال البريد، وبيتعاملوا مع البيانات لتشغيل الخدمة بس.</p>
      </Section>
      <Section title="الكوكيز">
        <p>بنستخدم ملفات ضرورية لتسجيل الدخول وحفظ اختيار الوضع الليلي والنهاري. مفيش كوكيز تتبع إعلاني.</p>
      </Section>
      <Section title="حقوقك">
        <p>تقدر تطلب تعديل بياناتك أو مسح حسابك من صفحة التواصل، وهننفذ الطلب بعد التأكد إنك صاحب الحساب.</p>
      </Section>
    </LegalPage>
  );
}
