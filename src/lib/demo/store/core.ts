"use client";

import type { AuditEntry, Order, PlatformSettings, Product, Seller } from "@/lib/types";
import { DEFAULT_SETTINGS } from "@/lib/config";
import { createId } from "@/lib/utils";
import type { StoreConfig } from "@/lib/pricing";
import type { GatewayId, GatewayMode } from "@/lib/gateways/catalog";

export const STORAGE_KEY = "orderly.demo.v1";

export type DemoUser = {
  id: string;
  email: string;
  passwordHash: string;
  confirmToken?: string;
  storeName: string;
  ownerName: string;
  phone: string;
  whatsapp: string;
  currency: string;
  showContactOnTracking?: boolean;
  storeSlug?: string | null;
  storeOpen?: boolean;
  storeConfig?: StoreConfig;
  gateways?: Partial<Record<GatewayId, { enabled: boolean; mode: GatewayMode; fields: Record<string, string>; sealed: string }>>;
  status: "active" | "pending" | "suspended";
  createdAt: string;
};

/** Policy shared with the database: cancelled and returned orders do not count; the month is UTC. */
export function activeMonthCount(orders: StoredOrder[], sellerId: string, exceptId?: string) {
  const now = new Date();
  const monthStart = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1);
  return orders.filter(
    (o) =>
      o.sellerId === sellerId &&
      o.id !== exceptId &&
      new Date(o.createdAt).getTime() >= monthStart &&
      (o.reviewStatus ?? "accepted") === "accepted" &&
      o.source !== "replacement" &&
      o.status !== "cancelled" &&
      o.status !== "returned",
  ).length;
}

export type DemoCustomer = { confirmToken?: string; id: string; email: string; passwordHash: string; name: string; phone: string };
export type DemoProduct = Product & { sellerId: string };
export type DemoLead = { id: string; sellerId: string; name: string; phone: string; itemsCount: number; total: number; createdAt: string };
export type StoredOrder = Order & { sellerId: string; customerId?: string | null };

export const RESERVED_SLUGS = ["admin", "api", "app", "dashboard", "login", "register", "account", "track", "s", "www", "support", "orderly", "static", "assets"];
export const SLUG_RE = /^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/;
export const phoneKey = (value: string) => value.replace(/[^0-9]/g, "").slice(-10);
/** Same caps as the database function submit_store_order. */
export const STORE_CAPS = { lines: 20, quantity: 20, pendingPerStore: 50, pendingPerPhone: 3, perPhonePerDay: 10, productsPerSeller: 100 };

export type DemoState = {
  customers: DemoCustomer[];
  products: DemoProduct[];
  users: DemoUser[];
  orders: StoredOrder[];
  leads?: DemoLead[];
  admins: { userId: string; email: string; passwordHash: string }[];
  settings: PlatformSettings;
  audit: AuditEntry[];
  session: { userId: string; isAdmin: boolean; customer?: boolean } | null;
};

/** Seed accounts get a password only in test builds. A deployed build has no known password for them. */
export const seedSecret = (name: string | undefined) => name ?? `x${Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16)).join("")}`;

export function hash(value: string) {
  let h = 2166136261;
  for (let i = 0; i < value.length; i++) {
    h ^= value.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16);
}

export const daysAgo = (days: number, hours = 0) =>
  new Date(Date.now() - days * 86400000 - hours * 3600000).toISOString();

export function seed(): DemoState {
  const sellerId = "demo-seller";
  const base = {
    sellerId,
    customerAddress: "القاهرة، مدينة نصر",
    governorate: "القاهرة",
    channel: "whatsapp" as const,
    notes: null,
    paymentMethod: "instapay" as const,
    reviewStatus: "accepted" as const,
    source: "manual" as const,
  };
  const orders: StoredOrder[] = [
    {
      ...base,
      id: createId(),
      publicId: "3f9c2a71b84e4d0fa6c15d92e77b41c8a1b2c3d4e5f60718",
      customerName: "منى عبد الرحمن",
      customerPhone: "01012345678",
      status: "new",
      paymentStatus: "unpaid",
      deliveryStatus: "pending",
      items: [
        { id: createId(), name: "طقم أكواب سيراميك", quantity: 1, price: 320 },
        { id: createId(), name: "مفرش قطن 4 أفراد", quantity: 1, price: 450 },
      ],
      total: 770,
      createdAt: daysAgo(0, 2),
      updatedAt: daysAgo(0, 2),
    },
    {
      ...base,
      id: createId(),
      publicId: "b71d5e0c94af42d8b3e6c07a1f5d2e93",
      customerName: "أحمد فتحي",
      customerPhone: "01198765432",
      status: "confirmed",
      paymentStatus: "paid",
      deliveryStatus: "pending",
      items: [{ id: createId(), name: "ساعة يد جلد", quantity: 2, price: 600 }],
      total: 1200,
      createdAt: daysAgo(1, 3),
      updatedAt: daysAgo(0, 5),
    },
    {
      ...base,
      id: createId(),
      publicId: "c2a86f3b19de4c75a0b84f6e2d71c930",
      customerName: "سارة محمود",
      customerPhone: "01234567890",
      status: "preparing",
      paymentStatus: "partial",
      deliveryStatus: "pending",
      items: [
        { id: createId(), name: "شنطة كتان", quantity: 1, price: 280 },
        { id: createId(), name: "محفظة جلد", quantity: 2, price: 150 },
      ],
      total: 580,
      createdAt: daysAgo(2, 1),
      updatedAt: daysAgo(1, 2),
    },
    {
      ...base,
      id: createId(),
      publicId: "d47b19e2c6a8443f9b5d07a3e28f1c64",
      customerName: "يوسف الشريف",
      customerPhone: "01011112222",
      status: "shipped",
      paymentStatus: "paid",
      deliveryStatus: "out_for_delivery",
      items: [{ id: createId(), name: "سماعة بلوتوث", quantity: 1, price: 950 }],
      total: 950,
      createdAt: daysAgo(3, 4),
      updatedAt: daysAgo(1, 6),
    },
    {
      ...base,
      id: createId(),
      publicId: "e91f7c04a2b34d6e8c05b1a7f3e2d960",
      customerName: "هبة سمير",
      customerPhone: "01555556666",
      status: "delivered",
      paymentStatus: "paid",
      deliveryStatus: "delivered",
      items: [
        { id: createId(), name: "مرطب يد طبيعي", quantity: 3, price: 90 },
        { id: createId(), name: "صابون طبيعي", quantity: 4, price: 45 },
      ],
      total: 450,
      createdAt: daysAgo(6, 2),
      updatedAt: daysAgo(4, 1),
    },
    {
      ...base,
      id: createId(),
      publicId: "f03a8b6d51c94e27b4d09c3a8e61f572",
      customerName: "كريم عادل",
      customerPhone: "01099887766",
      status: "cancelled",
      paymentStatus: "refunded",
      deliveryStatus: "failed",
      items: [{ id: createId(), name: "كوب سحري", quantity: 1, price: 210 }],
      total: 210,
      createdAt: daysAgo(8, 5),
      updatedAt: daysAgo(7, 2),
    },
    {
      ...base,
      id: createId(),
      publicId: "a5d3e918c74b42f0b86e1d92a3c7f048",
      customerName: "نور الهدى",
      customerPhone: "01277889900",
      status: "delivered",
      paymentStatus: "paid",
      deliveryStatus: "delivered",
      items: [{ id: createId(), name: "بوكيه ورد مجفف", quantity: 1, price: 400 }],
      total: 400,
      createdAt: daysAgo(11, 3),
      updatedAt: daysAgo(9, 4),
    },
    {
      ...base,
      id: createId(),
      publicId: "9b6f04d2e51a47c3a8f0b27d6e13c958",
      customerName: "مصطفى حسن",
      customerPhone: "01066554433",
      status: "confirmed",
      paymentStatus: "unpaid",
      deliveryStatus: "pending",
      items: [
        { id: createId(), name: "لوحة حائط مكتوبة باليد", quantity: 1, price: 700 },
        { id: createId(), name: "برواز خشب", quantity: 1, price: 180 },
      ],
      total: 880,
      createdAt: daysAgo(14, 1),
      updatedAt: daysAgo(13, 1),
    },
  ];

  orders.push({
    ...base,
    id: createId(),
    publicId: "c4e8a1f7b2d94063a5e1c8f07b3d9a26",
    customerName: "سارة محمود",
    customerPhone: "01155667788",
    status: "new",
    paymentMethod: "cash",
    paymentStatus: "unpaid",
    deliveryStatus: "pending",
    reviewStatus: "pending",
    source: "storefront",
    items: [{ id: createId(), name: "طقم أكواب سيراميك", quantity: 2, price: 320 }],
    total: 640,
    createdAt: daysAgo(0, 1),
    updatedAt: daysAgo(0, 1),
  });

  return {
    customers: [],
    products: [
      { id: "7d1e0c5a-0000-4000-8000-000000000001", sellerId, name: "طقم أكواب سيراميك", price: 320, cost: 176, active: true },
      { id: "7d1e0c5a-0000-4000-8000-000000000002", sellerId, name: "مفرش قطن 4 أفراد", price: 450, cost: 248, active: true },
      { id: "7d1e0c5a-0000-4000-8000-000000000003", sellerId, name: "ساعة يد جلد", price: 600, cost: 330, active: true },
      { id: "7d1e0c5a-0000-4000-8000-000000000004", sellerId, name: "بوكيه ورد مجفف", price: 400, cost: 220, active: true },
    ],
    users: [
      {
        id: sellerId,
        email: "demo@orderly.app",
        passwordHash: hash(seedSecret(process.env.NEXT_PUBLIC_DEMO_SEED_PW)),
        storeName: "متجر النور",
        ownerName: "كريم حسن",
        phone: "01000000000",
        whatsapp: "01000000000",
        currency: "EGP",
        storeSlug: "noor-store",
        storeOpen: true,
        showContactOnTracking: true,
        storeConfig: {
          defaultFee: 60,
          fees: { "القاهرة": 45, "الجيزة": 45, "الإسكندرية": 65 },
          freeAbove: 1000,
          qtyOffer: { minQty: 3, percent: 10 },
          coupons: [{ code: "WELCOME10", kind: "percent", value: 10, minSubtotal: 300, active: true, maxUses: 0, perPhone: 0, expiresAt: "" }],
          payOptions: ["cash", "instapay"],
          transferHandle: "noor@instapay",
          payDetails: { instapay: "noor@instapay", vodafone_cash: "", cash: "" },
        },
        status: "active",
        createdAt: daysAgo(40),
      },
      {
        id: "demo-seller-2",
        email: "suspended@orderly.app",
        passwordHash: hash(seedSecret(process.env.NEXT_PUBLIC_DEMO_SEED_PW)),
        storeName: "متجر الرحمة",
        ownerName: "محمود عبد الله",
        phone: "01122334455",
        whatsapp: "01122334455",
        currency: "EGP",
        status: "suspended",
        createdAt: daysAgo(22),
      },
    ],
    orders,
    admins: process.env.NEXT_PUBLIC_DEMO_SEED_ADMIN_PW ? [{ userId: "demo-admin", email: "admin@orderly.app", passwordHash: hash(process.env.NEXT_PUBLIC_DEMO_SEED_ADMIN_PW) }] : [],
    settings: { ...DEFAULT_SETTINGS, supportWhatsapp: "201556495326" },
    audit: [
      {
        id: createId(),
        action: "seller.status_changed",
        actorEmail: "admin@orderly.app",
        targetType: "seller",
        targetId: "demo-seller-2",
        details: { status: "suspended" },
        createdAt: daysAgo(4, 2),
      },
      {
        id: createId(),
        action: "settings.updated",
        actorEmail: "admin@orderly.app",
        targetType: "platform_settings",
        targetId: "platform",
        details: { freePlanMonthlyOrders: 50 },
        createdAt: daysAgo(12, 5),
      },
    ],
    session: null,
  };
}

export let memory: DemoState | null = null;

export function read(): DemoState {
  if (typeof window === "undefined") return memory ?? (memory = seed());
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      const fresh = seed();
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(fresh));
      return (memory = fresh);
    }
    const parsed = JSON.parse(raw) as DemoState;
    if (!parsed.users || !parsed.orders) throw new Error("bad state");
    // older saved data predates the store: fill the new fields with safe defaults
    parsed.customers = parsed.customers ?? [];
    parsed.products = parsed.products ?? [];
    parsed.leads = parsed.leads ?? [];
    parsed.orders = parsed.orders.map((o) => ({ ...o, reviewStatus: o.reviewStatus ?? "accepted", source: o.source ?? "manual" }));
    return (memory = parsed);
  } catch {
    const fresh = seed();
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(fresh));
    } catch {
      /* storage unavailable */
    }
    return (memory = fresh);
  }
}

export function write(state: DemoState) {
  memory = state;
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    /* storage unavailable */
  }
}

export function emailTaken(state: DemoState, email: string) {
  return (
    state.users.some((u) => u.email === email) ||
    state.admins.some((a) => a.email === email) ||
    state.customers.some((c) => c.email === email)
  );
}

export function toSeller(user: DemoUser): Seller {
  return {
    id: user.id,
    email: user.email,
    storeName: user.storeName,
    ownerName: user.ownerName,
    phone: user.phone,
    whatsapp: user.whatsapp,
    currency: user.currency,
    showContactOnTracking: user.showContactOnTracking ?? false,
    status: user.status,
    createdAt: user.createdAt,
  };
}

export function toOrder(order: Order & { sellerId: string }): Order {
  const copy: Order & { sellerId?: string } = { ...order };
  delete copy.sellerId;
  return copy;
}
