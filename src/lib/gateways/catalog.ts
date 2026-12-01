export const GATEWAY_IDS = ["paymob", "kashier", "fawry"] as const;
export type GatewayId = (typeof GATEWAY_IDS)[number];
/** Gateways with a complete payment cycle (start, webhook, database). Only these are offered in the dashboard. */
export const AVAILABLE_GATEWAY_IDS: readonly GatewayId[] = ["paymob"];
export type GatewayMode = "test" | "live";

export interface GatewayField {
  key: string;
  label: string;
  hint: string;
  pattern: RegExp;
  secret: boolean;
}

export interface GatewayInfo {
  id: GatewayId;
  label: string;
  summary: string;
  flow: string;
  docs: string;
  /** What the merchant does, so the external documentation is optional. */
  steps: string[];
  fields: GatewayField[];
}

const token = /^[\x21-\x7E]{8,300}$/;

export const GATEWAYS: Record<GatewayId, GatewayInfo> = {
  paymob: {
    id: "paymob",
    label: "Paymob",
    summary: "بطاقات ومحافظ إلكترونية عبر صفحة دفع Paymob الموحدة",
    flow: "العميل يتحول لصفحة Paymob ويرجع لصفحة تتبع الطلب",
    docs: "https://developers.paymob.com/paymob-docs/intention-apis/create-intention",
    steps: [
      "اعمل حساب تاجر على Paymob وفعّل وضع التجربة (Test).",
      "من لوحة Paymob انسخ المفتاح العام والمفتاح السري ورقم الربط (Integration ID) ومفتاح HMAC. رقم الربط لازم يكون تكامل أونلاين على نفس الحساب ونفس الوضع (تجربة أو لايف).",
      "الصقهم هنا واحفظ، وبعدين فعّل البوابة في المتجر.",
      "مش محتاج تضيف رابط إشعارات في لوحة Paymob: التطبيق بيبعت رابط الإشعارات مع كل عملية دفع، وحالة الدفع بتتحدث لوحدها.",
    ],
    fields: [
      { key: "publicKey", label: "المفتاح العام (Public key)", hint: "من لوحة Paymob، قسم المطورين", pattern: /^[A-Za-z0-9_-]{10,200}$/, secret: false },
      { key: "integrationId", label: "رقم الربط (Integration ID)", hint: "رقم واحد أو أكثر مفصولين بفاصلة", pattern: /^\d{1,10}(,\d{1,10}){0,4}$/, secret: false },
      { key: "secretKey", label: "المفتاح السري (Secret key)", hint: "يتخزن مشفر ولا يظهر بعد الحفظ", pattern: token, secret: true },
      { key: "hmacSecret", label: "مفتاح التحقق من الإشعارات (HMAC)", hint: "من لوحة Paymob، يتخزن مشفر ولا يظهر بعد الحفظ", pattern: /^[A-Za-z0-9]{16,200}$/, secret: true },
    ],
  },
  kashier: {
    id: "kashier",
    label: "Kashier",
    summary: "بطاقات ومحافظ عبر جلسة دفع Kashier",
    flow: "العميل يتحول لصفحة Kashier ويرجع لصفحة تتبع الطلب",
    docs: "https://developers.kashier.io/docs/accept-payments/payment-sessions",
    steps: [
      "اعمل حساب تاجر على Kashier وابدأ بوضع التجربة (Test).",
      "من لوحة Kashier انسخ رقم التاجر (يبدأ بـ MID-) ومفتاح الدفع والمفتاح السري.",
      "الصقهم هنا واحفظ، وبعدين فعّل البوابة في المتجر.",
      "الدفع بيتأكد من لوحة Kashier، وغيّر حالة الدفع في صفحة الطلب بعد ما تتأكد.",
    ],
    fields: [
      { key: "merchantId", label: "رقم التاجر (Merchant ID)", hint: "يبدأ بـ MID-", pattern: /^MID-[A-Za-z0-9-]{3,40}$/, secret: false },
      { key: "apiKey", label: "مفتاح الدفع (Payment API key)", hint: "يتخزن مشفر ولا يظهر بعد الحفظ", pattern: token, secret: true },
      { key: "secretKey", label: "المفتاح السري (Secret key)", hint: "يتخزن مشفر ولا يظهر بعد الحفظ", pattern: token, secret: true },
    ],
  },
  fawry: {
    id: "fawry",
    label: "Fawry",
    summary: "الدفع بالرقم المرجعي من أي منفذ فوري",
    flow: "العميل يستلم رقم مرجعي يدفعه في أي منفذ فوري",
    docs: "https://developer.fawrystaging.com/docs/server-apis/create-payment-refno-apis",
    steps: [
      "اطلب تفعيل حساب تاجر من فوري (FawryPay) واحصل على كود التاجر ومفتاح الأمان.",
      "الصقهم هنا واحفظ، وبعدين فعّل البوابة في المتجر.",
      "العميل بياخد رقم مرجعي يدفعه في أي منفذ فوري.",
      "بعد ما العميل يدفع، أكد الدفع من لوحة فوري وغيّر حالة الدفع في صفحة الطلب.",
    ],
    fields: [
      { key: "merchantCode", label: "كود التاجر (Merchant code)", hint: "من فوري عند تفعيل الحساب", pattern: /^[A-Za-z0-9=+/_-]{6,80}$/, secret: false },
      { key: "securityKey", label: "مفتاح الأمان (Security key)", hint: "يتخزن مشفر ولا يظهر بعد الحفظ", pattern: token, secret: true },
    ],
  },
};

export const isGatewayId = (v: unknown): v is GatewayId => typeof v === "string" && (GATEWAY_IDS as readonly string[]).includes(v);

export function splitFields(id: GatewayId, input: Record<string, unknown>): { ok: true; pub: Record<string, string>; secret: Record<string, string> } | { ok: false; error: string } {
  const pub: Record<string, string> = {};
  const secret: Record<string, string> = {};
  for (const f of GATEWAYS[id].fields) {
    const raw = typeof input[f.key] === "string" ? (input[f.key] as string).trim() : "";
    if (!f.pattern.test(raw)) return { ok: false, error: `قيمة غير صالحة: ${f.label}` };
    (f.secret ? secret : pub)[f.key] = raw;
  }
  return { ok: true, pub, secret };
}

export interface GatewayState {
  enabled: boolean;
  mode: GatewayMode;
  fields: Record<string, string>;
  hasSecret: boolean;
}

export const EMPTY_GATEWAY: GatewayState = { enabled: false, mode: "test", fields: {}, hasSecret: false };
