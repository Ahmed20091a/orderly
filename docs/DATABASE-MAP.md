# خريطة قاعدة بيانات Orderly / Database map

كل جدول له تعليق في Supabase يبدأ باسم المجموعة. اقرأه بـ: `select relname, obj_description(oid) from pg_class where relnamespace='public'::regnamespace and relkind in ('r','v') order by 2;`

للتوثيق فقط: لم يتم نقل أو إعادة تسمية أي جدول (ده كان هيكسر الموقع).

## [1-SELLERS] حسابات البائعين والمتاجر / Sellers & stores

| الجدول | الوظيفة |
|---|---|
| `sellers` | بيانات البائع وحسابه |
| `store_configs` | إعدادات متجر كل بائع (الاسم والرابط والمظهر) |
| `seller_plans` | باقة البائع وحد الطلبات الشهري |
| `seller_sources` | خطوات تجهيز مصادر الطلبات للبائع (أونبوردينج) |
| `admins` | حسابات الأدمن |

## [2-CATALOG] المنتجات / Catalog

| الجدول | الوظيفة |
|---|---|
| `products` | منتجات كل بائع |

## [3-ORDERS] الطلبات والعملاء / Orders & customers

| الجدول | الوظيفة |
|---|---|
| `orders` | الطلبات |
| `order_items` | بنود كل طلب |
| `customers` | العملاء |
| `leads` | زوار بدأوا طلب ولم يكملوه |
| `coupon_uses` | استخدامات الكوبونات |

## [4-PAYMENTS] المدفوعات / Payments

| الجدول | الوظيفة |
|---|---|
| `order_payments` | مدفوعات الطلبات |
| `order_refunds` | سجل الاسترداد (تسجيل يدوي فقط) |
| `payment_exception_notifications` | إشعارات حالات الدفع الشاذة |
| `seller_gateways` | بوابات الدفع للبائع (مفاتيح مشفرة) |

## [5-INTEGRATIONS] الربط مع المنصات (شوبيفاي وغيره) / Platform integrations

| الجدول | الوظيفة |
|---|---|
| `platform_connections` | ربط البائع بمنصة (ويب هوك) |
| `platform_pull` | سحب الطلبات من المنصة وآخر حالة وسبب الفشل |
| `platform_events` | طلبات المنصات المستوردة (منع التكرار) |
| `platform_requests` | طلبات البائعين لربط منصات جديدة |

## [6-EMAIL-CODES] الأكواد المرسلة بالإيميل / Email codes

| الجدول | الوظيفة |
|---|---|
| `signup_codes` | أكواد تأكيد التسجيل |
| `password_reset_codes` | أكواد استرجاع الحساب |
| `admin_email_codes` | أكواد دخول الأدمن بالإيميل |
| `admin_email_code_log` | سجل إرسال أكواد الأدمن |

## [7-SECURITY] الأمان / Security

| الجدول | الوظيفة |
|---|---|
| `admin_security` | إعدادات أمان الأدمن (require_totp) |
| `audit_log` | سجل تدقيق كل التغييرات الحساسة |
| `csp_reports` | تقارير سياسة أمان المتصفح |
| `rate_limits` | عدادات الحد من الطلبات |
| `google_nonces` | رموز لمرة واحدة لدخول جوجل |
| `google_rotation_marker` | علامات تدوير ربط جوجل |

## [8-SUPPORT] الدعم والتقييمات / Support & feedback

| الجدول | الوظيفة |
|---|---|
| `help_tickets` | تذاكر الدعم |
| `help_messages` | رسائل كل تذكرة |
| `feedback` | ملاحظات وتقييمات الزوار |

## [9-SETTINGS] الإعدادات والإشعارات / Settings & notifications

| الجدول | الوظيفة |
|---|---|
| `platform_settings` | إعدادات المنصة العامة (لا تعدل مباشرة) |
| `platform_settings_public` | عرض الإعدادات العامة (view) |
| `push_subscriptions` | اشتراكات إشعارات الأدمن |
