import type { PublicStoreConfig } from "@/lib/pricing";

export type OrderStatus =
  | "new"
  | "confirmed"
  | "preparing"
  | "shipped"
  | "delivered"
  | "cancelled"
  | "returned";

export type PaymentStatus = "unpaid" | "partial" | "paid" | "refunded";
export type PaymentMethod = "cash" | "instapay" | "vodafone_cash" | "other";
export type DeliveryStatus = "pending" | "out_for_delivery" | "delivered" | "failed";
export type OrderChannel = "whatsapp" | "facebook" | "instagram" | "other";
export type SellerStatus = "active" | "pending" | "suspended";
export type ReviewStatus = "pending" | "accepted" | "rejected";
export type OrderSource = "manual" | "storefront" | "replacement";

export interface OrderItem {
  id: string;
  name: string;
  quantity: number;
  price: number;
}

export interface Order {
  id: string;
  publicId: string;
  customerName: string;
  customerPhone: string;
  customerAddress: string | null;
  channel: OrderChannel;
  notes: string | null;
  status: OrderStatus;
  paymentStatus: PaymentStatus;
  /** Refund record state (0108). Absent on a refunded order means a legacy refund: treated as completed. */
  refundState?: "pending" | "completed" | "failed" | null;
  paymentMethod: PaymentMethod;
  deliveryStatus: DeliveryStatus;
  /** Orders from the public store start as pending until the seller accepts or rejects them. */
  reviewStatus: ReviewStatus;
  source: OrderSource;
  /** Store orders only (demo build): where it goes, delivery price, discount and coupon used. */
  governorate?: string | null;
  shippingFee?: number;
  discount?: number;
  couponCode?: string | null;
  /** Set on free replacement orders created by an admin: the first 8 characters of the original tracking code. */
  replacesCode?: string;
  items: OrderItem[];
  total: number;
  createdAt: string;
  updatedAt: string;
}

/** What an anonymous visitor may see on /track/[publicId]. */
export interface PublicOrder {
  publicId: string;
  storeName: string;
  storePhone: string | null;
  customerName: string;
  status: OrderStatus;
  reviewStatus: ReviewStatus;
  deliveryStatus: DeliveryStatus;
  paymentStatus: PaymentStatus;
  /** Names and quantities only. Item prices are not part of the public contract. */
  items: { name: string; quantity: number }[];
  total: number;
  currency: string;
  createdAt: string;
  updatedAt: string;
}

export interface Seller {
  id: string;
  email: string;
  storeName: string;
  ownerName: string;
  phone: string;
  whatsapp: string;
  currency: string;
  /** Seller opt-in: show a contact number on the public tracking page. Default off. */
  showContactOnTracking: boolean;
  status: SellerStatus;
  createdAt: string;
}

export type AdminAccess = { admin: boolean; mfa: "ok" | "enroll" | "required" };

export interface Session {
  userId: string;
  email: string;
  storeName: string;
  isAdmin: boolean;
  pendingConfirmation?: boolean;
  /** The merchant account is suspended by the platform: nothing in the dashboard is available. */
  suspended?: boolean;
  /** New merchant waiting for admin approval: can build the store, cannot publish or enable payment gateways yet. */
  pending?: boolean;
  codeSent?: boolean;
  /** Preview build only: the confirmation link token, because no mail is sent. */
  confirmToken?: string;
  /** Customer account (store buyer), not a seller. */
  isCustomer?: boolean;
  /** The user has a seller row (merchant). Absent means false. */
  hasStore?: boolean;
}

export interface Product {
  id: string;
  name: string;
  price: number;
  /** What the item costs the seller. Used only for the profit view, never shown to customers. */
  cost?: number;
  active: boolean;
}

export interface StoreSettings {
  slug: string | null;
  open: boolean;
}

/** What an anonymous visitor sees on /s/[slug]. */
export interface PublicStore {
  slug: string;
  storeName: string;
  currency: string;
  products: { id: string; name: string; price: number }[];
  config?: PublicStoreConfig;
  /** Only when the seller allowed showing a contact number. */
  contactWhatsapp?: string | null;
}

export interface StoreOrderInput {
  customerName: string;
  customerPhone: string;
  customerAddress: string;
  notes: string;
  lines: { productId: string; quantity: number }[];
  governorate?: string;
  couponCode?: string;
  paymentMethod?: "cash" | "instapay" | "vodafone_cash" | "paymob" | "kashier" | "fawry";
  /** Honeypot: real people never fill it. */
  website?: string;
  idempotencyKey?: string;
}

/** A visitor who typed a phone number with items in the cart and did not finish. Seller view. */
export interface AbandonedCheckout {
  id: string;
  name: string;
  phone: string;
  itemsCount: number;
  total: number;
  createdAt: string;
}

/** A customer's own order, same allowlist idea as the public tracking page. */
export interface CustomerOrder {
  publicId: string;
  storeName: string;
  status: OrderStatus;
  reviewStatus: ReviewStatus;
  deliveryStatus: DeliveryStatus;
  paymentStatus: PaymentStatus;
  items: { name: string; quantity: number }[];
  total: number;
  currency: string;
  createdAt: string;
}

export interface PlatformSettings {
  platformName: string;
  freePlanMonthlyOrders: number;
  supportWhatsapp: string;
  maintenanceMode: boolean;
  /** Optional: fixed support agent name for the help widget (empty = rotating names). */
  supportAgentName?: string;
  /** Optional: welcome line for the help widget (empty = built-in text). */
  supportWelcome?: string;
}

export const REPLACEMENT_REASONS = {
  wrong_order: "طلب غلط",
  wrong_tracking: "خطأ في التتبع",
  damaged: "تلف أثناء الشحن",
  other: "سبب آخر",
} as const;
export type ReplacementReason = keyof typeof REPLACEMENT_REASONS;

export interface AdminOrderLookup {
  publicId: string;
  storeName: string;
  customerName: string;
  items: { name: string; quantity: number }[];
  total: number;
  status: OrderStatus;
  replacedBy: string | null;
  isReplacement: boolean;
}

export interface AuditEntry {
  id: string;
  action: string;
  actorEmail: string;
  targetType: string;
  targetId: string | null;
  details: Record<string, unknown> | null;
  createdAt: string;
}

export interface AdminSeller {
  id: string;
  storeName: string;
  ownerName: string;
  email: string;
  phone: string;
  status: SellerStatus;
  createdAt: string;
  ordersCount: number;
  lastOrderAt: string | null;
}

export interface AdminStats {
  sellers: { total: number; active: number; suspended: number };
  orders: { total: number; thisMonth: number; byStatus: Record<OrderStatus, number> };
  recentAudit: AuditEntry[];
}

export type Result<T> = { ok: true; data: T } | { ok: false; error: string };

export type OrderInput = {
  customerName: string;
  customerPhone: string;
  customerAddress?: string;
  channel: OrderChannel;
  notes?: string;
  paymentMethod: PaymentMethod;
  paymentStatus: PaymentStatus;
  deliveryStatus: DeliveryStatus;
  items: { name: string; quantity: number; price: number }[];
};

export type HelpTicketStatus = "waiting_support" | "answered" | "closed";
export type HelpAuthor = "merchant" | "admin" | "assistant" | "note" | "system";

export interface HelpTicketMessage {
  author: HelpAuthor;
  label: string | null;
  body: string;
  at: string;
}

export interface HelpTicketSummary {
  id: string;
  name: string;
  phone: string;
  topic: string;
  status: HelpTicketStatus;
  lastMessageAt: string;
  unread: number;
  writer: "merchant" | "customer" | "visitor";
  messages: HelpTicketMessage[];
}
