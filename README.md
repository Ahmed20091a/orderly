# Orderly — منصة عربية لإدارة طلبات البائعين

Orderly بتساعد البائع اللي بيبيع من واتساب وفيسبوك وإنستجرام إنه يسجّل الطلبات، يتابع حالتها
(الطلب / الدفع / التوصيل)، ويبعت للعميل رابط خاص يتابع منه طلبه بدون حساب.

**نسخة تجريبية مباشرة:** {{PREVIEW_URL}}
**مشروع مستقل:** اتبنى من الصفر، ومش معتمد على أي نسخة تانية.

---

## التشغيل السريع

```bash
npm install
npm run dev      # http://localhost:3000
```

من غير أي إعداد، المشروع بيشتغل في **وضع تجريبي**: نفس الشاشات والتفاعلات، والبيانات بتتخزن في
متصفحك فقط (`localStorage`). ده الوضع اللي بيشتغل في النسخة المنشورة للمعاينة.

بيانات الدخول التجريبية:

| الدور | البريد | كلمة السر |
| --- | --- | --- |
| بائع | `demo@orderly.app` | `demo1234` |
| إدارة | `admin@orderly.app` | `admin1234` |

## التشغيل على Supabase (الوضع الحقيقي)

1. نفّذ ملفات المايجريشن بالترتيب في مشروع Supabase: `0001_init.sql` ثم `0002_seed.sql` ثم
   `0003_security_hardening.sql` ثم `0004_round2_hardening.sql` ثم `0005_round3_hardening.sql` ثم `0006_round4_audit_nonempty.sql` ثم `0007_storefront_customers.sql` (التفاصيل في `supabase/README.md`).
2. انسخ `.env.example` إلى `.env.local` وحط:
   ```
   NEXT_PUBLIC_SUPABASE_URL=...
   NEXT_PUBLIC_SUPABASE_ANON_KEY=...
   SUPABASE_SERVICE_ROLE_KEY=...   # سيرفر فقط
   ```
3. شغّل المشروع. أول ما المتغيرين العامين يبقوا موجودين، التطبيق بيحوّل تلقائيًا لـ Supabase
   (تسجيل حقيقي، قاعدة بيانات حقيقية، RLS).

## المكدس التقني

- **Next.js 15 (App Router) + React 19 + TypeScript** — صفحات وServer Actions.
- **Tailwind CSS 3** — تصميم RTL عربي متجاوب، مع `lucide-react` للأيقونات.
- **Zod** — تحقق من البيانات على العميل والسيرفر بنفس المخططات.
- **React Hook Form + @hookform/resolvers** — إدارة فورم الطلب.
- **Supabase** — Auth + PostgreSQL + RLS (`@supabase/ssr` للجلسات على السيرفر).
- **Vitest** — اختبارات وحدة للتحقق والصلاحيات والحدود.

قرارات اتشالت عن قصد: مفيش Framer Motion (الأنيميشن بـ CSS)، مفيش طبقة API زيادة (Server Actions
مباشرة)، مفيش Playwright في النسخة الأولى.

## بنية المشروع

```
src/
  app/
    page.tsx                 الصفحة التعريفية
    login|register|forgot-password|reset-password
    dashboard/               لوحة البائع (نظرة عامة، طلبات، طلب جديد، تفاصيل، إعدادات)
    admin/                   لوحة إدارة المنصة (منفصلة تمامًا)
    track/[publicId]/        صفحة متابعة الطلب للعميل (بدون تسجيل)
    actions/                 Server Actions: auth, orders, seller, admin
  components/                مكوّنات واجهة (ui) ولوحات (dashboard/admin) والموقع
  lib/
    api/                     واجهة بيانات واحدة + تنفيذين: تجريبي وSupabase
    demo/store.ts            مخزن النسخة التجريبية
    supabase/                عملاء Supabase (browser / server / service role)
    validation.ts            مخططات Zod
    types.ts, utils.ts, config.ts
supabase/migrations/         SQL: الجداول، RLS، الحمايات، الفهارس
src/tests/                   اختبارات Vitest
```

## نموذج الأمان

| الخطر | الإجراء |
| --- | --- |
| بائع يشوف طلبات غيره | RLS على `orders` و`order_items` بـ `seller_id = auth.uid()` |
| مستخدم يمنح نفسه إدارة | جدول `admins` منفصل بدون أي policy؛ الكتابة من الداتابيز أو `service_role` فقط |
| أدمن مزيف عبر الواجهة | كل عملية إدارية بتتحقق من العضوية في `admins` على السيرفر قبل أي تنفيذ |
| تسريب `service_role` | مستخدم في `src/lib/supabase/server.ts` فقط، ومفيش أي `NEXT_PUBLIC_` ليه |
| تخمين رابط العميل | `public_id` = 192 بت عشوائي (`gen_random_bytes(24)`, 48 هيكس)، ومحمي من التعديل بـ trigger |
| تعديل حالة الحساب من البائع | صلاحيات أعمدة: البائع يقدر يعدّل بيانات المتجر فقط، مش `status` |
| تجاوز حد الخطة أو الحساب الموقوف | Trigger `orders_before_insert` بيرفض الطلب في الداتابيز |
| تعديل/حذف سجل العمليات | `audit_log` append-only + trigger بيرمي exception على أي تعديل أو حذف |
| الأدمن يشوف بيانات العملاء | لوحة الإدارة بتقرأ عدّادات وحالات فقط، مش تفاصيل الطلبات أو أرقام العملاء |

## الأمان — المرحلة الثانية

| الخطر | الإجراء الجديد |
| --- | --- |
| ملاحظات داخلية تظهر للعميل | صفحة التتبع بتقرأ أعمدة محددة فقط؛ `notes` مش موجود في نوع `PublicOrder` أصلًا |
| إنشاء أول أدمن بشكل غير آمن | `claimAdminAction` برمز `ADMIN_BOOTSTRAP_TOKEN`، جدول `admins` لازم يكون فاضي، مقارنة ثابتة الزمن، Rate limit 5/ساعة |
| أدمن بدون تحقق تاني | `requireAdmin()` بترفض أي عملية لو حساب الأدمن مش مفعّل TOTP |
| XSS / حقن سكربت | CSP بـ nonce لكل طلب + `strict-dynamic` + `frame-ancestors 'none'` في `src/middleware.ts` |
| تخمين كلمة السر / إغراق الطلبات | دخول 8/دقيقة، تسجيل 5/ساعة، إنشاء طلب 30/دقيقة، تتبع عام 30/دقيقة |
| مدخلات غير موثوقة | Zod على كل حقل وكل معرف |
| تعديل طلب بائع تاني | تحقق ملكية صريح + `.eq("seller_id", user.id)` + RLS + صلاحيات أعمدة |
| تعديل سجل التدقيق | `revoke update, delete, truncate on audit_log` حتى لـ service_role + trigger بيرفض أي تعديل، ومسار صيانة بعلم GUC |
| تخطي فحص الأدمن في السيرفر | كل عملية إدارية معدّلة بتمر عبر RPC في الداتابيز بيتحقق من العضوية وAAL2 بنفسه |
| تكرار العدّاد مع كل instance | Rate limiting في الداتابيز (`consume_rate_limit`) بمفتاح SHA-256، مع fallback للذاكرة |
| بائع بدون صف في الداتابيز | Trigger `handle_new_user` بينشئ الصف من بيانات التسجيل |
| سباق حد الخطة المجانية | قفل استشاري لكل بائع داخل معاملة الإدخال |

### إعداد التهيئة والتحقق بخطوتين (Supabase)

1. حط في `.env.local`: `ADMIN_BOOTSTRAP_TOKEN=` قيمة عشوائية طويلة (32 حرف على الأقل).
2. سجّل حساب عادي بالبريد اللي هيبقى أدمن.
3. افتح `/admin/bootstrap` واكتب نفس الرمز (شرط: جدول `admins` فاضي).
4. هيتحوّل بك لـ `/admin/mfa?mode=enroll` — امسح الـ QR بتطبيق مصادقة واكتب الكود.
5. بعد كده أي عملية إدارية بتطلب جلسة AAL2. امسح `ADMIN_BOOTSTRAP_TOKEN` من السيرفر.

## الاختبارات

```bash
npm run typecheck   # TypeScript
npm run lint        # ESLint
npm test            # Vitest (وحدات + حراس المصدر + الوثائق)
npm run build       # Next build
npm run test:db     # 6 سكربتات على PostgreSQL حقيقي (embedded-postgres)
npm run test:e2e    # متصفح حقيقي على build إنتاج بوضع التجربة (يحتاج Chrome)
```

سكربتات الداتابيز بتشغّل المايجريشن 0001 → 0004 على PostgreSQL حقيقي (embedded-postgres، مع pgcrypto)
وبتبدّل الأدوار فعليًا (`authenticated` / `anon` / `service_role`): `test:rls` و`test:admin`
(مستخدم عادي / أدمن AAL1 / أدمن AAL2) و`test:concurrency` (اتصالات متعددة حقيقية، مع تجربة ضابطة
بدون القفل) و`test:privacy` (حقول صفحة التتبع) و`test:signup` و`test:orders` (تعديل ذري + وضع الصيانة).
كل سكربت بيكتب نتيجته في `reports/*.json`.

**غير مُشغَّل هنا (PENDING):** أي اختبار على مشروع Supabase حقيقي (GoTrue / PostgREST / MFA الحقيقي)،
وعلى Vercel، لأنه محتاج بيانات خارجية.

### متغيرات البيئة للأمان

- `TRUSTED_PROXY` = `none` (افتراضي) أو `vercel` أو `cloudflare` أو `hops` (مع `TRUSTED_PROXY_HOPS`).
  الـ `x-forwarded-for` اللي العميل بيبعته مش بيتصدّق أبدًا. لو العنوان مش موثوق كل العملاء بيشاركوا
  حاوية واحدة بسقف أعلى بعشر مرات بدل ما نفتح الباب.
- `RATE_LIMIT_SALT`: ملح لتشفير هوية الـ rate limit. إجباري في الإنتاج (وضع Supabase): 32 حرف عشوائي على الأقل، والتطبيق يرفض التشغيل لو ناقص أو ضعيف. ولّده بـ `openssl rand -hex 32`.
- الـ rate limiting بيتخزّن في Postgres فقط، ولو الداتابيز مش متاحة العمليات الحساسة بتترفض (fail closed).

## اللي لسه محتاج شغل

راجع `FEATURES.md` — فيه قائمة صريحة بالمنفَّذ والمؤجل.

## التبادل مع ChatGPT

المستودع ده كمان فيه نظام تبادل الشغل مع ChatGPT (حزمة واحدة رايحة، رد واحد جاي).

- ابدأ من هنا: [`docs/START-HERE.md`](docs/START-HERE.md)
- طريقة الشغل: [`docs/WORKFLOW.md`](docs/WORKFLOW.md)
- القواعد التقنية: [`docs/PROTOCOL.md`](docs/PROTOCOL.md)
- سجل التبادلات: [`exchange/LEDGER.md`](exchange/LEDGER.md)
