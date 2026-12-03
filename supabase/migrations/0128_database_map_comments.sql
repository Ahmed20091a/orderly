-- 0128 Database map: every table gets a one-line comment that starts with its group, e.g. [3-ORDERS].
-- Comments are metadata only: no table, column, data, grant or policy changes, safe in both directions.
-- Rollback: comment on table public.<name> is null; (for each table).

comment on table public.sellers is '[1-SELLERS] بيانات البائع وحسابه';
comment on table public.store_configs is '[1-SELLERS] إعدادات متجر كل بائع (الاسم والرابط والمظهر)';
comment on table public.seller_plans is '[1-SELLERS] باقة البائع وحد الطلبات الشهري';
comment on table public.seller_sources is '[1-SELLERS] خطوات تجهيز مصادر الطلبات للبائع (أونبوردينج)';
comment on table public.admins is '[1-SELLERS] حسابات الأدمن';
comment on table public.products is '[2-CATALOG] منتجات كل بائع';
comment on table public.orders is '[3-ORDERS] الطلبات';
comment on table public.order_items is '[3-ORDERS] بنود كل طلب';
comment on table public.customers is '[3-ORDERS] العملاء';
comment on table public.leads is '[3-ORDERS] زوار بدأوا طلب ولم يكملوه';
comment on table public.coupon_uses is '[3-ORDERS] استخدامات الكوبونات';
comment on table public.order_payments is '[4-PAYMENTS] مدفوعات الطلبات';
comment on table public.order_refunds is '[4-PAYMENTS] سجل الاسترداد (تسجيل يدوي فقط)';
comment on table public.payment_exception_notifications is '[4-PAYMENTS] إشعارات حالات الدفع الشاذة';
comment on table public.seller_gateways is '[4-PAYMENTS] بوابات الدفع للبائع (مفاتيح مشفرة)';
comment on table public.platform_connections is '[5-INTEGRATIONS] ربط البائع بمنصة (ويب هوك)';
comment on table public.platform_pull is '[5-INTEGRATIONS] سحب الطلبات من المنصة وآخر حالة وسبب الفشل';
comment on table public.platform_events is '[5-INTEGRATIONS] طلبات المنصات المستوردة (منع التكرار)';
comment on table public.platform_requests is '[5-INTEGRATIONS] طلبات البائعين لربط منصات جديدة';
comment on table public.signup_codes is '[6-EMAIL-CODES] أكواد تأكيد التسجيل';
comment on table public.password_reset_codes is '[6-EMAIL-CODES] أكواد استرجاع الحساب';
comment on table public.admin_email_codes is '[6-EMAIL-CODES] أكواد دخول الأدمن بالإيميل';
comment on table public.admin_email_code_log is '[6-EMAIL-CODES] سجل إرسال أكواد الأدمن';
comment on table public.admin_security is '[7-SECURITY] إعدادات أمان الأدمن (require_totp)';
comment on table public.audit_log is '[7-SECURITY] سجل تدقيق كل التغييرات الحساسة';
comment on table public.csp_reports is '[7-SECURITY] تقارير سياسة أمان المتصفح';
comment on table public.rate_limits is '[7-SECURITY] عدادات الحد من الطلبات';
comment on table public.google_nonces is '[7-SECURITY] رموز لمرة واحدة لدخول جوجل';
comment on table public.google_rotation_marker is '[7-SECURITY] علامات تدوير ربط جوجل';
comment on table public.help_tickets is '[8-SUPPORT] تذاكر الدعم';
comment on table public.help_messages is '[8-SUPPORT] رسائل كل تذكرة';
comment on table public.feedback is '[8-SUPPORT] ملاحظات وتقييمات الزوار';
comment on table public.platform_settings is '[9-SETTINGS] إعدادات المنصة العامة (لا تعدل مباشرة)';
comment on view public.platform_settings_public is '[9-SETTINGS] عرض الإعدادات العامة (view)';
comment on table public.push_subscriptions is '[9-SETTINGS] اشتراكات إشعارات الأدمن';
