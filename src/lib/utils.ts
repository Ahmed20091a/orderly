import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";
import type {
  DeliveryStatus,
  OrderChannel,
  OrderStatus,
  PaymentMethod,
  PaymentStatus,
  SellerStatus,
} from "./types";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export const ORDER_STATUS_LABEL: Record<OrderStatus, string> = {
  new: "جديد",
  confirmed: "مؤكد",
  preparing: "قيد التحضير",
  shipped: "تم الشحن",
  delivered: "تم التسليم",
  cancelled: "ملغي",
  returned: "مرتجع",
};

export const ORDER_STATUS_TONE: Record<OrderStatus, string> = {
  new: "bg-sky-50 text-sky-700 ring-sky-200",
  confirmed: "bg-indigo-50 text-indigo-700 ring-indigo-200",
  preparing: "bg-amber-50 text-amber-700 ring-amber-200",
  shipped: "bg-violet-50 text-violet-700 ring-violet-200",
  delivered: "bg-brand-50 text-brand-700 ring-brand-200",
  cancelled: "bg-rose-50 text-rose-700 ring-rose-200",
  returned: "bg-slate-100 text-slate-600 ring-slate-200",
};

export const PAYMENT_STATUS_LABEL: Record<PaymentStatus, string> = {
  unpaid: "غير مدفوع",
  partial: "مدفوع جزئيًا",
  paid: "مدفوع",
  refunded: "تسجيل استرداد",
};

export const PAYMENT_METHOD_LABEL: Record<PaymentMethod, string> = {
  cash: "كاش عند الاستلام",
  instapay: "إنستاباي",
  vodafone_cash: "فودافون كاش",
  other: "أخرى",
};

export const DELIVERY_STATUS_LABEL: Record<DeliveryStatus, string> = {
  pending: "بانتظار التوصيل",
  out_for_delivery: "في الطريق",
  delivered: "تم التوصيل",
  failed: "فشل التوصيل",
};

export const CHANNEL_LABEL: Record<OrderChannel, string> = {
  whatsapp: "واتساب",
  facebook: "فيسبوك",
  instagram: "إنستجرام",
  other: "أخرى",
};

export const SELLER_STATUS_LABEL: Record<SellerStatus, string> = {
  active: "نشط",
  pending: "قيد المراجعة",
  suspended: "موقوف",
};

export const ORDER_STATUS_FLOW: OrderStatus[] = [
  "new",
  "confirmed",
  "preparing",
  "shipped",
  "delivered",
];

export function formatMoney(amount: number, currency = "EGP") {
  const value = new Intl.NumberFormat("ar-EG-u-nu-latn", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(Number.isFinite(amount) ? amount : 0);
  return `${value} ${currency === "EGP" ? "ج.م" : currency}`;
}

export function formatNumber(value: number) {
  return new Intl.NumberFormat("ar-EG").format(Number.isFinite(value) ? value : 0);
}

export function formatDate(iso: string) {
  return new Intl.DateTimeFormat("ar-EG-u-nu-latn", {
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(new Date(iso));
}

export function formatDateTime(iso: string) {
  return new Intl.DateTimeFormat("ar-EG-u-nu-latn", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(iso));
}

export function timeAgo(iso: string) {
  const diff = Date.now() - new Date(iso).getTime();
  const minutes = Math.round(diff / 60000);
  if (minutes < 1) return "الآن";
  if (minutes < 60) return `قبل ${minutes} دقيقة`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `قبل ${hours} ساعة`;
  const days = Math.round(hours / 24);
  if (days < 30) return `قبل ${days} يوم`;
  return formatDate(iso);
}

/** Long, unguessable public order token. Never a sequential number. */
/**
 * Public tracking only ever shows a reduced customer name: the first word plus
 * the first letter of the family name. Full names, phones and addresses stay
 * behind the seller's login.
 */
export function maskCustomerName(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "عميل";
  if (parts.length === 1) return parts[0];
  return `${parts[0]} ${parts[1][0]}.`;
}

export function createPublicId() {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export function createId() {
  return crypto.randomUUID();
}

export function normalizePhone(input: string) {
  return input.replace(/[^\d+]/g, "");
}

export function whatsappShareLink(phone: string, text: string) {
  const digits = normalizePhone(phone).replace(/^\+/, "");
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
}
