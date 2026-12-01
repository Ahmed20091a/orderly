import { createHash } from "node:crypto";
import type { GatewayId, GatewayMode } from "./catalog";

export interface PayRequest {
  gateway: GatewayId;
  mode: GatewayMode;
  fields: Record<string, string>;
  secrets: Record<string, string>;
  amount: number;
  orderRef: string;
  returnUrl: string;
  customer: { name: string; phone: string };
  notifyUrl?: string;
}

export type PayResult = { ok: true; url?: string; reference?: string } | { ok: false; error: string };
type Fetcher = (url: string, init: RequestInit) => Promise<Response>;

const money = (n: number) => n.toFixed(2);

export function fawrySignature(a: { merchantCode: string; merchantRefNum: string; profileId: string; method: string; amount: number; securityKey: string }) {
  return createHash("sha256")
    .update(a.merchantCode + a.merchantRefNum + a.profileId + a.method + money(a.amount) + a.securityKey)
    .digest("hex");
}

/** Paymob wants the phone in international format; Egyptian local numbers (01...) become +20... */
export function egyptianPhone(raw: string): string {
  const kept = raw.replace(/[^0-9+]/g, "");
  if (kept.startsWith("+")) return kept;
  const digits = kept.replace(/\D/g, "");
  if (digits.startsWith("0020")) return `+${digits.slice(2)}`;
  if (digits.startsWith("20")) return `+${digits}`;
  if (digits.startsWith("0")) return `+20${digits.slice(1)}`;
  return `+20${digits}`;
}

export function paymobRequest(r: PayRequest) {
  const [first, ...rest] = r.customer.name.trim().split(/\s+/);
  const amountCents = Math.round(r.amount * 100);
  return {
    url: "https://accept.paymob.com/v1/intention/",
    init: {
      method: "POST",
      headers: { Authorization: `Token ${r.secrets.secretKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        amount: amountCents,
        currency: "EGP",
        payment_methods: r.fields.integrationId.split(",").map(Number),
        items: [{ name: `Order ${r.orderRef.slice(0, 32)}`, amount: amountCents, description: "Order", quantity: 1 }],
        billing_data: {
          first_name: first || "Customer",
          last_name: rest.join(" ") || "NA",
          phone_number: egyptianPhone(r.customer.phone),
          email: "customer@orderly.invalid",
          street: "NA",
          building: "NA",
          floor: "NA",
          apartment: "NA",
          city: "NA",
          state: "NA",
          country: "EGY",
        },
        special_reference: r.orderRef.slice(0, 32),
        redirection_url: r.returnUrl,
        ...(r.notifyUrl ? { notification_url: r.notifyUrl } : {}),
      }),
    } satisfies RequestInit,
  };
}

export function kashierRequest(r: PayRequest) {
  const host = r.mode === "live" ? "https://api.kashier.io" : "https://test-api.kashier.io";
  return {
    url: `${host}/v3/payment/sessions`,
    init: {
      method: "POST",
      headers: { Authorization: r.secrets.secretKey, "api-key": r.secrets.apiKey, "Content-Type": "application/json" },
      body: JSON.stringify({
        paymentType: "credit",
        amount: money(r.amount),
        currency: "EGP",
        order: r.orderRef.slice(0, 32),
        merchantId: r.fields.merchantId,
        merchantRedirect: r.returnUrl,
        display: "ar",
        type: "one-time",
        allowedMethods: "card,wallet",
        description: `Order ${r.orderRef.slice(0, 32)}`,
        expireAt: new Date(Date.now() + 3600_000).toISOString(),
      }),
    } satisfies RequestInit,
  };
}

export function fawryRequest(r: PayRequest) {
  const base = r.mode === "live" ? "https://www.atfawry.com" : "https://atfawry.fawrystaging.com";
  const profileId = r.customer.phone.replace(/\D/g, "").slice(-15);
  return {
    url: `${base}/ECommerceWeb/Fawry/payments/charge`,
    init: {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        merchantCode: r.fields.merchantCode,
        merchantRefNum: r.orderRef.slice(0, 32),
        customerName: r.customer.name,
        customerMobile: r.customer.phone,
        customerProfileId: profileId,
        paymentMethod: "PAYATFAWRY",
        amount: Number(money(r.amount)),
        currencyCode: "EGP",
        description: `Order ${r.orderRef.slice(0, 32)}`,
        paymentExpiry: Date.now() + 48 * 3600_000,
        chargeItems: [{ itemId: r.orderRef.slice(0, 32), description: "Order", price: Number(money(r.amount)), quantity: 1 }],
        signature: fawrySignature({ merchantCode: r.fields.merchantCode, merchantRefNum: r.orderRef.slice(0, 32), profileId, method: "PAYATFAWRY", amount: r.amount, securityKey: r.secrets.securityKey }),
      }),
    } satisfies RequestInit,
  };
}

const failure = (): PayResult => ({ ok: false, error: "بوابة الدفع رفضت الطلب، راجع بيانات الربط" });

export async function createPayment(r: PayRequest, fetcher: Fetcher = fetch as Fetcher): Promise<PayResult> {
  const built = r.gateway === "paymob" ? paymobRequest(r) : r.gateway === "kashier" ? kashierRequest(r) : fawryRequest(r);
  let res: Response;
  try {
    res = await fetcher(built.url, { ...built.init, signal: AbortSignal.timeout(15000), redirect: "error" });
  } catch {
    return { ok: false, error: "تعذر الوصول لبوابة الدفع" };
  }
  let body: Record<string, unknown> | null = null;
  try {
    body = (await res.json()) as Record<string, unknown>;
  } catch {
    return failure();
  }
  if (!res.ok || !body) return failure();
  if (r.gateway === "paymob") {
    const secret = typeof body.client_secret === "string" ? body.client_secret : "";
    if (!secret) return failure();
    const url = new URL("https://eg.checkout.paymob.com/");
    url.searchParams.set("publicKey", r.fields.publicKey);
    url.searchParams.set("clientSecret", secret);
    // the intention's Paymob order id is stored on the order, so a later callback is bound to this intention
    const orderId = body.intention_order_id;
    const reference = typeof orderId === "number" || typeof orderId === "string" ? String(orderId) : undefined;
    return { ok: true, url: url.toString(), reference };
  }
  if (r.gateway === "kashier") {
    const nested = body.data && typeof body.data === "object" ? (body.data as Record<string, unknown>) : {};
    const raw = body.sessionUrl ?? nested.sessionUrl;
    if (typeof raw !== "string") return failure();
    try {
      const u = new URL(raw);
      if (u.protocol !== "https:" || !u.hostname.endsWith(".kashier.io")) return failure();
      return { ok: true, url: u.toString() };
    } catch {
      return failure();
    }
  }
  const ref = body.referenceNumber;
  if (body.statusCode !== 200 || (typeof ref !== "string" && typeof ref !== "number")) return failure();
  return { ok: true, reference: String(ref) };
}
