import { GATEWAY_IDS, type GatewayId } from "@/lib/gateways/catalog";
import { toCents } from "@/lib/limits";

export const GOVERNORATES = [
  "القاهرة", "الجيزة", "الإسكندرية", "القليوبية", "الشرقية", "الدقهلية", "الغربية", "المنوفية", "البحيرة",
  "كفر الشيخ", "دمياط", "بورسعيد", "الإسماعيلية", "السويس", "الفيوم", "بني سويف", "المنيا", "أسيوط",
  "سوهاج", "قنا", "الأقصر", "أسوان", "البحر الأحمر", "الوادي الجديد", "مطروح", "شمال سيناء", "جنوب سيناء",
] as const;

export type PayOption = "cash" | "instapay" | "vodafone_cash" | GatewayId;
export const isTransferOption = (o: PayOption) => o === "instapay" || o === "vodafone_cash";

/** Arabic-Indic digits to ASCII, so fields accept both keyboards. */
export const arDigits = (value: string) => value.replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)));

/** Per-method transfer details the merchant fills in. Each method keeps its own value. */
export interface PayDetails {
  instapay: string;
  vodafone_cash: string;
  /** optional note shown with cash on delivery (e.g. where or how to pay) */
  cash: string;
}

/** Vodafone Cash is a mobile wallet: Egyptian mobile, 11 digits starting 01. */
export const VODAFONE_RE = /^01[0125]\d{8}$/;
/** Cash note is free text: strip unsafe chars and cap length. */
export const cleanCashNote = (value: unknown) => String(value ?? "").replace(/[<>"'`\u0000-\u001f]/g, "").trim().slice(0, 120);
/** InstaPay accepts a handle (name@instapay) or an instapay.link URL: safe chars only, no spaces, length-capped. */
export const INSTAPAY_RE = /^[A-Za-z0-9@._~:/&=+\-?]{3,120}$/;

export function cleanTransferDetail(value: unknown, kind: "instapay" | "vodafone_cash"): string {
  const text = arDigits(String(value ?? "")).replace(/[<>"'`\u0000-\u001f]/g, "").trim().slice(0, 120);
  return kind === "vodafone_cash" ? text.replace(/\D/g, "").slice(0, 11) : text;
}

/** Server-side rules for payment methods. Returns an Arabic error or null. */
export function validatePayRules(config: StoreConfig): string | null {
  if (config.payOptions.length === 0) return "لازم طريقة دفع واحدة على الأقل تفضل شغالة";
  if (config.payOptions.includes("instapay") && !INSTAPAY_RE.test(config.payDetails.instapay)) return "اكتب عنوان أو لينك إنستاباي صحيح قبل ما تفعّله";
  if (config.payOptions.includes("vodafone_cash") && !VODAFONE_RE.test(config.payDetails.vodafone_cash)) return "اكتب رقم محفظة فودافون كاش صحيح (11 رقم يبدأ بـ 01)";
  return null;
}

export interface Coupon {
  code: string;
  kind: "percent" | "fixed";
  value: number;
  minSubtotal: number;
  active: boolean;
  /** total uses allowed, 0 = no limit */
  maxUses: number;
  /** uses allowed per customer phone, 0 = no limit */
  perPhone: number;
  /** last valid day, YYYY-MM-DD in Cairo time, empty = no expiry */
  expiresAt: string;
}

/** End of the coupon's last day in Cairo time. The offset (+02:00 or +03:00) is picked by the Cairo calendar, so DST is honoured. */
export function couponExpiryInstant(expiresAt: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(expiresAt)) return null;
  const fmt = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" });
  for (const offset of ["+02:00", "+03:00"]) {
    const instant = new Date(`${expiresAt}T23:59:59${offset}`);
    if (Number.isNaN(instant.getTime())) return null;
    const p = Object.fromEntries(fmt.formatToParts(instant).map((x) => [x.type, x.value]));
    if (`${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:${p.second}` === `${expiresAt}T23:59:59`) return `${expiresAt}T23:59:59${offset}`;
  }
  return null;
}

export interface StoreConfig {
  defaultFee: number;
  fees: Record<string, number>;
  freeAbove: number;
  qtyOffer: { minQty: number; percent: number };
  coupons: Coupon[];
  payOptions: PayOption[];
  transferHandle: string;
  payDetails: PayDetails;
}

export const DEFAULT_STORE_CONFIG: StoreConfig = {
  defaultFee: 60,
  fees: {},
  freeAbove: 0,
  qtyOffer: { minQty: 0, percent: 0 },
  coupons: [],
  payOptions: ["cash"],
  transferHandle: "",
  payDetails: { instapay: "", vodafone_cash: "", cash: "" },
};

export interface PublicStoreConfig {
  defaultFee: number;
  fees: Record<string, number>;
  freeAbove: number;
  qtyOffer: { minQty: number; percent: number };
  payOptions: PayOption[];
  transferHandle: string;
  payDetails: PayDetails;
  hasCoupons: boolean;
}

export type CouponState = "none" | "applied" | "invalid" | "minimum";

export interface Quote {
  subtotal: number;
  qtyDiscount: number;
  couponDiscount: number;
  discount: number;
  shipping: number;
  total: number;
  couponState: CouponState;
  couponMinimum: number;
  freeShippingGap: number;
  freeShipping: boolean;
}

export const normalizeCode = (value: string) => value.trim().toUpperCase().replace(/\s+/g, "");

const c = (money: number) => toCents(money) ?? 0;
const m = (cents: number) => cents / 100;

export function sanitizeConfig(input: Partial<StoreConfig> | undefined | null): StoreConfig {
  const base = DEFAULT_STORE_CONFIG;
  const src = input ?? {};
  const money = (v: unknown, max = 100000) => {
    const n = Number(v);
    return Number.isFinite(n) && n >= 0 && n <= max && toCents(n) !== null ? n : 0;
  };
  const fees: Record<string, number> = {};
  for (const [gov, fee] of Object.entries(src.fees ?? {})) {
    if ((GOVERNORATES as readonly string[]).includes(gov)) fees[gov] = money(fee, 5000);
  }
  const seen = new Set<string>();
  const coupons: Coupon[] = [];
  for (const raw of src.coupons ?? []) {
    const code = normalizeCode(String(raw?.code ?? ""));
    if (!/^[A-Z0-9_-]{3,20}$/.test(code) || seen.has(code) || coupons.length >= 20) continue;
    const kind = raw.kind === "fixed" ? "fixed" : "percent";
    const value = kind === "percent" ? Math.min(90, Math.max(1, Math.round(Number(raw.value) || 0))) : money(raw.value, 100000);
    if (value <= 0) continue;
    seen.add(code);
    const rawExpiry = String(raw.expiresAt ?? "").trim();
    // empty = no expiry. A date that is written but is not a real calendar day fails closed (treated as already expired).
    const expiresAt = rawExpiry === "" ? "" : couponExpiryInstant(rawExpiry) !== null ? rawExpiry : "1970-01-01";
    coupons.push({
      code,
      kind,
      value,
      minSubtotal: money(raw.minSubtotal),
      active: raw.active !== false,
      maxUses: Math.min(1000000, Math.max(0, Math.trunc(Number(raw.maxUses) || 0))),
      perPhone: Math.min(1000, Math.max(0, Math.trunc(Number(raw.perPhone) || 0))),
      expiresAt,
    });
  }
  // cash is on by default for new stores via DEFAULT_STORE_CONFIG, but the merchant can switch any method off as long as one stays on (validatePayRules enforces that)
  const opts = new Set<PayOption>();
  for (const o of src.payOptions ?? base.payOptions) if (o === "cash" || o === "instapay" || o === "vodafone_cash" || (GATEWAY_IDS as readonly string[]).includes(o)) opts.add(o);
  const legacyHandle = String(src.transferHandle ?? "").trim().slice(0, 40);
  const payDetails: PayDetails = {
    instapay: cleanTransferDetail(src.payDetails?.instapay ?? (opts.has("instapay") ? legacyHandle : ""), "instapay"),
    vodafone_cash: cleanTransferDetail(src.payDetails?.vodafone_cash ?? (opts.has("vodafone_cash") ? legacyHandle : ""), "vodafone_cash"),
    cash: cleanCashNote(src.payDetails?.cash),
  };
  const minQty = Math.min(50, Math.max(0, Math.trunc(Number(src.qtyOffer?.minQty) || 0)));
  const percent = Math.min(50, Math.max(0, Math.trunc(Number(src.qtyOffer?.percent) || 0)));
  return {
    defaultFee: src.defaultFee === undefined ? base.defaultFee : money(src.defaultFee, 5000),
    fees,
    freeAbove: money(src.freeAbove),
    qtyOffer: minQty >= 2 && percent >= 1 ? { minQty, percent } : { minQty: 0, percent: 0 },
    coupons,
    payOptions: [...opts],
    transferHandle: legacyHandle,
    payDetails,
  };
}

export function toPublicConfig(config: StoreConfig): PublicStoreConfig {
  return {
    defaultFee: config.defaultFee,
    fees: config.fees,
    freeAbove: config.freeAbove,
    qtyOffer: config.qtyOffer,
    payOptions: config.payOptions,
    transferHandle: config.payOptions.some(isTransferOption) ? config.transferHandle : "",
    payDetails: {
      instapay: config.payOptions.includes("instapay") ? config.payDetails.instapay : "",
      vodafone_cash: config.payOptions.includes("vodafone_cash") ? config.payDetails.vodafone_cash : "",
      cash: config.payOptions.includes("cash") ? config.payDetails.cash : "",
    },
    hasCoupons: config.coupons.some((x) => x.active),
  };
}

export function computeQuote(args: {
  lines: { price: number; quantity: number }[];
  governorate: string | null;
  couponCode?: string;
  config: StoreConfig;
}): Quote {
  const { lines, governorate, config } = args;
  let subtotal = 0;
  let qty = 0;
  for (const line of lines) {
    subtotal += c(line.price) * line.quantity;
    qty += line.quantity;
  }
  let qtyDiscount = 0;
  if (config.qtyOffer.minQty >= 2 && qty >= config.qtyOffer.minQty) {
    qtyDiscount = Math.floor((subtotal * config.qtyOffer.percent) / 100);
  }
  let couponDiscount = 0;
  let couponState: CouponState = "none";
  let couponMinimum = 0;
  const code = normalizeCode(args.couponCode ?? "");
  if (code) {
    const coupon = config.coupons.find((x) => x.active && x.code === code);
    const until = coupon ? couponExpiryInstant(coupon.expiresAt) : null;
    if (!coupon || (coupon.expiresAt !== "" && (!until || Date.now() > Date.parse(until)))) couponState = "invalid";
    else if (subtotal - qtyDiscount < c(coupon.minSubtotal)) {
      couponState = "minimum";
      couponMinimum = coupon.minSubtotal;
    } else {
      const base = subtotal - qtyDiscount;
      couponDiscount = coupon.kind === "percent" ? Math.floor((base * coupon.value) / 100) : Math.min(base, c(coupon.value));
      couponState = "applied";
    }
  }
  const discount = Math.min(subtotal, qtyDiscount + couponDiscount);
  const afterDiscount = subtotal - discount;
  const baseFee = governorate && governorate in config.fees ? config.fees[governorate] : config.defaultFee;
  const freeAboveCents = c(config.freeAbove);
  const freeShipping = freeAboveCents > 0 && afterDiscount >= freeAboveCents;
  const shipping = freeShipping || !governorate ? 0 : c(baseFee);
  const gap = freeAboveCents > 0 && !freeShipping ? freeAboveCents - afterDiscount : 0;
  return {
    subtotal: m(subtotal),
    qtyDiscount: m(qtyDiscount),
    couponDiscount: m(couponDiscount),
    discount: m(discount),
    shipping: m(shipping),
    total: m(afterDiscount + shipping),
    couponState,
    couponMinimum,
    freeShippingGap: m(gap),
    freeShipping,
  };
}
