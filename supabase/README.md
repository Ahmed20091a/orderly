# إعداد Supabase لـ Orderly

1. أنشئ مشروع جديد على [supabase.com](https://supabase.com) (الخطة المجانية كافية).
2. من **SQL Editor** نفّذ ملف `migrations/0001_init.sql` بالكامل.
3. نفّذ `migrations/0002_seed.sql` بعد ما تفتح السطر الأخير وتحط بريد حساب الإدارة بدل `you@example.com`.
   بعدها نفّذ `migrations/0003_security_hardening.sql` ثم `migrations/0004_round2_hardening.sql` ثم `0005_round3_hardening.sql` بالترتيب.
4. من **Authentication → Providers** فعّل Email. لو عايز تسجيل فوري بدون تفعيل بريد، اقفل
   **Confirm email** (مناسب للتجربة، والأفضل تفتحه في الإنتاج).
5. من **Project Settings → API** خد:
   - `Project URL` → `NEXT_PUBLIC_SUPABASE_URL`
   - `anon public key` → `NEXT_PUBLIC_SUPABASE_ANON_KEY`
   - `service_role key` → `SUPABASE_SERVICE_ROLE_KEY` (سيرفر فقط، عمره ما يوصل للمتصفح)
6. حط القيم في `.env.local` وشغّل المشروع. التطبيق بيحوّل تلقائيًا من وضع التجربة لوضع Supabase
   أول ما المتغيرين العامين يبقوا موجودين.

## ملاحظات أمنية

- جدول `admins` مفيهوش أي policy، فالوصول ليه من `service_role` فقط، وبالتالي مفيش أي طريقة
  لمستخدم عادي يمنح نفسه صلاحية إدارة من الواجهة أو من الـ API.
- `public_id` لرابط العميل 192 بت عشوائي (48 خانة hex)، ومحمي من التعديل بـ trigger. صفحة التتبع بتقرا عن طريق دالة `get_public_order` المحددة بقائمة حقول، ومتاحة لـ `service_role` فقط.
- حدود الخطة المجانية وإيقاف الحساب بيتطبقوا في الداتابيز نفسها (`orders_before_insert`).
- `audit_log` append-only للأدوار التطبيقية (authenticated/anon/service_role). مالك الداتابيز (صاحب الجدول) لسه يقدر يغيّره؛ فمش محمي ضد تلاعب مالك الداتابيز. الحذف الوحيد عن طريق `audit_log_purge` للمالك فقط ولسجلات أقدم من 90 يوم.
- كل عمليات الإدارة RPCs بتتحقق داخل الداتابيز من `admins` ومن AAL2 (`assert_admin_aal2`) وبتشتغل بجلسة المستخدم؛ مفيش `service_role` فيها. `service_role` بيستعمل 3 دوال فقط (قائمة سماح في `src/lib/supabase/server.ts`).
- 0007_storefront_customers.sql: public store, products, customers, pending-review orders (see SECURITY.md round 5).
- 0008_store_pricing_leads.sql: store settings, delivery price and discount on orders, abandoned checkouts.
- 0009_pgcrypto_search_path.sql: lets the order trigger find pgcrypto on the hosted database.
