"use client";

import { fromCents, orderTotalCents, MAX_ORDER_TOTAL } from "@/lib/limits";
import { sanitizeAuditDetails } from "@/lib/audit-details";
import type {
  AbandonedCheckout,
  CustomerOrder,
  Product,
  PublicStore,
  StoreOrderInput,
  StoreSettings,
  AdminSeller,
  AdminStats,
  AuditEntry,
  Order,
  OrderInput,
  PlatformSettings,
  PublicOrder,
  Seller,
  Session,
} from "@/lib/types";
import { DEFAULT_SETTINGS } from "@/lib/config";
import { createId, createPublicId, maskCustomerName } from "@/lib/utils";
import { toPublicOrder } from "@/lib/public-order";
import {
  GOVERNORATES,
  computeQuote,
  normalizeCode,
  sanitizeConfig,
  toPublicConfig,
  type Quote,
  type StoreConfig,
} from "@/lib/pricing";

/**
 * Demo build only: a self-contained store so the whole product can be tried
 * without any backend. Data never leaves this browser. Production runs on
 * Supabase with row level security (see supabase/migrations).
 */

import { EMPTY_GATEWAY, GATEWAY_IDS, type GatewayId, type GatewayMode, type GatewayState } from "@/lib/gateways/catalog";

import { REPLACEMENT_REASONS, type AdminOrderLookup, type ReplacementReason } from "@/lib/types";

import {
  activeMonthCount, RESERVED_SLUGS, SLUG_RE, phoneKey, STORE_CAPS,
  seedSecret, hash, daysAgo, seed, memory, read, write, emailTaken, toSeller, toOrder,
  type DemoUser, type DemoCustomer, type DemoProduct, type DemoLead, type StoredOrder, type DemoState,
} from "./store/core";

export const demoStore = {
  reset() {
    write(seed());
  },

  settings(): PlatformSettings {
    return read().settings;
  },

  session(): Session | null {
    const state = read();
    if (!state.session) return null;
    if (state.session.customer) {
      const customer = state.customers.find((c) => c.id === state.session!.userId);
      if (!customer) return null;
      return { userId: customer.id, email: customer.email, storeName: "", isAdmin: false, isCustomer: true };
    }
    if (state.session.isAdmin) {
      const admin = state.admins.find((a) => a.userId === state.session!.userId);
      if (!admin) return null;
      return { userId: admin.userId, email: admin.email, storeName: "Orderly", isAdmin: true };
    }
    const user = state.users.find((u) => u.id === state.session!.userId);
    if (!user) return null;
    return {
      userId: user.id,
      email: user.email,
      storeName: user.storeName,
      isAdmin: false,
    };
  },

  signUp(input: {
    email: string;
    password: string;
    storeName: string;
    ownerName: string;
    phone: string;
  }): { error: string } | { session: Session } {
    const state = read();
    const email = input.email.toLowerCase().trim();
    if (emailTaken(state, email)) {
      return { error: "البريد الإلكتروني مستخدم بالفعل" as const };
    }
    const user: DemoUser = {
      id: createId(),
      email,
      passwordHash: hash(input.password),
      storeName: input.storeName,
      ownerName: input.ownerName,
      phone: input.phone,
      whatsapp: input.phone,
      currency: "EGP",
      status: "active",
      createdAt: new Date().toISOString(),
    };
    user.confirmToken = createPublicId();
    state.users.push(user);
    write(state);
    return { session: { userId: "", email, storeName: user.storeName, isAdmin: false, pendingConfirmation: true, confirmToken: user.confirmToken } };
  },

  signIn(email: string, password: string): { error: string } | { session: Session } {
    const state = read();
    const clean = email.toLowerCase().trim();
    const user = state.users.find((u) => u.email === clean);
    if (user) {
      if (user.passwordHash !== hash(password)) return { error: "كلمة السر غير صحيحة" as const };
      if (user.confirmToken) return { error: "فعّل بريدك الأول من رابط التأكيد" as const };
      state.session = { userId: user.id, isAdmin: false };
      write(state);
      return {
        session: { userId: user.id, email: user.email, storeName: user.storeName, isAdmin: false },
      };
    }
    const customer = state.customers.find((c) => c.email === clean);
    if (customer) {
      if (customer.passwordHash !== hash(password)) return { error: "كلمة السر غير صحيحة" as const };
      if (customer.confirmToken) return { error: "فعّل بريدك الأول من رابط التأكيد" as const };
      state.session = { userId: customer.id, isAdmin: false, customer: true };
      write(state);
      return { session: { userId: customer.id, email: customer.email, storeName: "", isAdmin: false, isCustomer: true } };
    }
    const admin = state.admins.find((a) => a.email === clean);
    if (admin) {
      if (admin.passwordHash !== hash(password)) return { error: "كلمة السر غير صحيحة" as const };
      state.session = { userId: admin.userId, isAdmin: true };
      write(state);
      return { session: { userId: admin.userId, email: admin.email, storeName: "Orderly", isAdmin: true } };
    }
    return { error: "لا يوجد حساب بهذا البريد" as const };
  },

  confirmEmail(token: string): { error: string } | { ok: true } {
    const state = read();
    if (!/^[0-9a-f]{48}$/.test(token)) return { error: "رابط التأكيد غير صالح" };
    const target = state.users.find((u) => u.confirmToken === token) ?? state.customers.find((c) => c.confirmToken === token);
    if (!target) return { error: "الرابط مستخدم قبل كده أو غير صالح" };
    delete target.confirmToken;
    write(state);
    return { ok: true };
  },

  signOut() {
    const state = read();
    state.session = null;
    write(state);
  },

  seller(): Seller | null {
    const state = read();
    if (!state.session || state.session.isAdmin) return null;
    const user = state.users.find((u) => u.id === state.session!.userId);
    return user ? toSeller(user) : null;
  },

  updateSeller(patch: {
    storeName: string;
    ownerName: string;
    phone: string;
    whatsapp: string;
    currency: string;
    showContactOnTracking: boolean;
  }): { error: string } | { seller: Seller } {
    const state = read();
    const user = state.users.find((u) => u.id === state.session?.userId);
    if (!user) return { error: "الحساب غير موجود" as const };
    user.storeName = patch.storeName;
    user.ownerName = patch.ownerName;
    user.phone = patch.phone;
    user.whatsapp = patch.whatsapp;
    user.currency = patch.currency;
    user.showContactOnTracking = patch.showContactOnTracking;
    write(state);
    return { seller: toSeller(user) };
  },

  orders(filter?: { status?: string; search?: string; limit?: number }): Order[] {
    const state = read();
    const sellerId = state.session?.userId;
    let rows = state.orders.filter((o) => o.sellerId === sellerId);
    if (filter?.status && filter.status !== "all") rows = rows.filter((o) => o.status === filter.status);
    if (filter?.search) {
      const q = filter.search.trim().toLowerCase();
      rows = rows.filter(
        (o) =>
          o.customerName.toLowerCase().includes(q) ||
          o.customerPhone.includes(q) ||
          o.publicId.includes(q),
      );
    }
    rows.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return (filter?.limit ? rows.slice(0, filter.limit) : rows).map(toOrder);
  },

  order(id: string): Order | null {
    const state = read();
    const row = state.orders.find((o) => o.id === id && o.sellerId === state.session?.userId);
    return row ? toOrder(row) : null;
  },

  createOrder(input: OrderInput): { error: string } | { order: Order } {
    const state = read();
    const sellerId = state.session?.userId;
    const user = state.users.find((u) => u.id === sellerId);
    if (!user) return { error: "يجب تسجيل الدخول" };
    if (user.status === "suspended") return { error: "الحساب موقوف، تواصل مع الدعم" };
    if (state.settings.maintenanceMode) {
      return { error: "المنصة في وضع الصيانة دلوقتي، إنشاء الطلبات الجديدة متوقف مؤقتًا" };
    }
    if (activeMonthCount(state.orders, sellerId!) >= state.settings.freePlanMonthlyOrders) {
      return {
        error: `وصلت لحد الخطة المجانية (${state.settings.freePlanMonthlyOrders} طلب شهريًا)`,
      };
    }
    const cents = orderTotalCents(input.items);
    if (cents === null || cents > MAX_ORDER_TOTAL * 100) return { error: "إجمالي الطلب كبير جدًا" };
    const total = fromCents(cents);
    const now = new Date().toISOString();
    const order: Order & { sellerId: string } = {
      id: createId(),
      sellerId: sellerId!,
      publicId: createPublicId(),
      customerName: input.customerName,
      customerPhone: input.customerPhone,
      customerAddress: input.customerAddress || null,
      channel: input.channel,
      notes: input.notes || null,
      status: "new",
      paymentStatus: input.paymentStatus,
      paymentMethod: input.paymentMethod,
      deliveryStatus: input.deliveryStatus,
      reviewStatus: "accepted",
      source: "manual",
      items: input.items.map((item) => ({ ...item, id: createId() })),
      total,
      createdAt: now,
      updatedAt: now,
    };
    state.orders.push(order);
    write(state);
    return { order: toOrder(order) };
  },

  updateOrder(
    id: string,
    patch: { status?: string; paymentStatus?: string; deliveryStatus?: string; notes?: string },
  ): { error: string } | { order: Order } {
    const state = read();
    const row = state.orders.find((o) => o.id === id && o.sellerId === state.session?.userId);
    if (!row) return { error: "الطلب غير موجود" };
    if (row.reviewStatus !== "accepted") return { error: "راجع الطلب الأول بالقبول أو الرفض" };
    const reopening =
      patch.status &&
      (row.status === "cancelled" || row.status === "returned") &&
      patch.status !== "cancelled" &&
      patch.status !== "returned";
    if (reopening && activeMonthCount(state.orders, row.sellerId, row.id) >= state.settings.freePlanMonthlyOrders) {
      return { error: `وصلت لحد الخطة المجانية (${state.settings.freePlanMonthlyOrders} طلب شهريًا)` };
    }
    if (patch.status) row.status = patch.status as Order["status"];
    if (patch.paymentStatus) row.paymentStatus = patch.paymentStatus as Order["paymentStatus"];
    if (patch.deliveryStatus) row.deliveryStatus = patch.deliveryStatus as Order["deliveryStatus"];
    if (patch.notes !== undefined) row.notes = patch.notes || null;
    row.updatedAt = new Date().toISOString();
    write(state);
    return { order: toOrder(row) };
  },

  updateOrderDetails(id: string, input: OrderInput): { error: string } | { order: Order } {
    const state = read();
    const row = state.orders.find((o) => o.id === id && o.sellerId === state.session?.userId);
    if (!row) return { error: "الطلب غير موجود" };
    const newCents = orderTotalCents(input.items);
    if (newCents === null || newCents > MAX_ORDER_TOTAL * 100) return { error: "إجمالي الطلب كبير جدًا" };
    row.customerName = input.customerName;
    row.customerPhone = input.customerPhone;
    row.customerAddress = input.customerAddress || null;
    row.channel = input.channel;
    row.notes = input.notes || null;
    row.paymentMethod = input.paymentMethod;
    row.paymentStatus = input.paymentStatus;
    row.deliveryStatus = input.deliveryStatus;
    row.items = input.items.map((item) => ({ ...item, id: createId() }));
    row.total = fromCents(newCents);
    row.updatedAt = new Date().toISOString();
    write(state);
    return { order: toOrder(row) };
  },

  deleteOrder(id: string): { error: string } | { ok: true } {
    const state = read();
    const index = state.orders.findIndex(
      (o) => o.id === id && o.sellerId === state.session?.userId,
    );
    if (index === -1) return { error: "الطلب غير موجود" };
    state.orders.splice(index, 1);
    write(state);
    return { ok: true };
  },

  publicOrder(publicId: string): PublicOrder | null {
    const state = read();
    const order = state.orders.find((o) => o.publicId === publicId);
    if (!order) return null;
    const seller = state.users.find((u) => u.id === order.sellerId);
    if (!seller || seller.status !== "active") return null;
    return toPublicOrder({
      publicId: order.publicId,
      storeName: seller.storeName,
      storePhone: seller.showContactOnTracking ? seller.whatsapp || seller.phone || null : null,
      customerName: maskCustomerName(order.customerName),
      status: order.status,
      reviewStatus: order.reviewStatus,
      deliveryStatus: order.deliveryStatus,
      paymentStatus: order.paymentStatus,
      items: order.items.map((item) => ({ name: item.name, quantity: item.quantity })),
      total: order.total,
      currency: seller.currency,
      createdAt: order.createdAt,
      updatedAt: order.updatedAt,
    });
  },

  /* ------------------------------ store (seller) ------------------------------ */

  storeSettings(): { error: string } | { settings: StoreSettings } {
    const state = read();
    const user = state.users.find((u) => u.id === state.session?.userId && !state.session?.customer);
    if (!user) return { error: "يجب تسجيل الدخول" };
    return { settings: { slug: user.storeSlug ?? null, open: user.storeOpen ?? false } };
  },

  setStore(slug: string, open: boolean): { error: string } | { settings: StoreSettings } {
    const state = read();
    const user = state.users.find((u) => u.id === state.session?.userId && !state.session?.customer);
    if (!user) return { error: "يجب تسجيل الدخول" };
    const clean = slug.trim().toLowerCase();
    if (!SLUG_RE.test(clean) || clean.includes("--") || RESERVED_SLUGS.includes(clean)) {
      return { error: "الرابط غير صالح أو محجوز، اختار غيره" };
    }
    if (state.users.some((u) => u.id !== user.id && u.storeSlug === clean)) {
      return { error: "الرابط ده مستخدم، اختار غيره" };
    }
    user.storeSlug = clean;
    user.storeOpen = open;
    write(state);
    return { settings: { slug: clean, open } };
  },

  products(): { error: string } | { products: Product[] } {
    const state = read();
    const id = state.session?.userId;
    if (!id || state.session?.customer) return { error: "يجب تسجيل الدخول" };
    return {
      products: state.products
        .filter((p) => p.sellerId === id)
        .map((p) => ({ id: p.id, name: p.name, price: p.price, cost: p.cost, active: p.active })),
    };
  },

  saveProduct(input: { id?: string; name: string; price: number; cost?: number; active: boolean }): { error: string } | { product: Product } {
    const state = read();
    const sellerId = state.session?.userId;
    if (!sellerId || state.session?.customer || !state.users.some((u) => u.id === sellerId)) return { error: "يجب تسجيل الدخول" };
    const name = input.name.trim();
    if (!name || name.length > 120) return { error: "اسم المنتج غير صالح" };
    if (!Number.isFinite(input.price) || input.price < 0 || input.price > 1_000_000) return { error: "السعر غير صالح" };
    const cost = input.cost === undefined ? undefined : input.cost;
    if (cost !== undefined && (!Number.isFinite(cost) || cost < 0 || cost > 1_000_000)) return { error: "التكلفة غير صالحة" };
    if (input.id) {
      const row = state.products.find((p) => p.id === input.id && p.sellerId === sellerId);
      if (!row) return { error: "المنتج غير موجود" };
      row.name = name;
      row.price = input.price;
      row.cost = cost;
      row.active = input.active;
      write(state);
      return { product: { id: row.id, name: row.name, price: row.price, cost: row.cost, active: row.active } };
    }
    if (state.products.filter((p) => p.sellerId === sellerId).length >= STORE_CAPS.productsPerSeller) {
      return { error: "وصلت الحد الأقصى للمنتجات (100)" };
    }
    const row: DemoProduct = { id: createId(), sellerId, name, price: input.price, cost, active: input.active };
    state.products.push(row);
    write(state);
    return { product: { id: row.id, name, price: row.price, cost: row.cost, active: row.active } };
  },

  deleteProduct(id: string): { error: string } | { ok: true } {
    const state = read();
    const index = state.products.findIndex((p) => p.id === id && p.sellerId === state.session?.userId);
    if (index === -1) return { error: "المنتج غير موجود" };
    state.products.splice(index, 1);
    write(state);
    return { ok: true };
  },

  reviewOrder(id: string, decision: "accept" | "reject"): { error: string } | { ok: true } {
    const state = read();
    const row = state.orders.find((o) => o.id === id && o.sellerId === state.session?.userId);
    if (!row || row.reviewStatus !== "pending") return { error: "الطلب غير موجود" };
    if (decision === "accept") {
      if (activeMonthCount(state.orders, row.sellerId, row.id) >= state.settings.freePlanMonthlyOrders) {
        return { error: "وصلت لحد الخطة المجانية للطلبات هذا الشهر" };
      }
      row.reviewStatus = "accepted";
      row.status = "confirmed";
    } else {
      row.reviewStatus = "rejected";
      row.status = "cancelled";
    }
    row.updatedAt = new Date().toISOString();
    write(state);
    return { ok: true };
  },

  /* ------------------------------ store (public) ------------------------------ */

  publicStore(slug: string): PublicStore | null {
    const state = read();
    const seller = state.users.find((u) => u.storeSlug === slug.trim().toLowerCase());
    // unknown, closed and suspended stores look the same
    if (!seller || !seller.storeOpen || seller.status !== "active") return null;
    return {
      slug: seller.storeSlug!,
      storeName: seller.storeName,
      currency: seller.currency,
      products: state.products
        .filter((p) => p.sellerId === seller.id && p.active)
        .map((p) => ({ id: p.id, name: p.name, price: p.price })),
      config: toPublicConfig(sanitizeConfig(seller.storeConfig)),
      contactWhatsapp: seller.showContactOnTracking ? seller.whatsapp || seller.phone || null : null,
    };
  },

  quoteStoreOrder(slug: string, lines: { productId: string; quantity: number }[], governorate: string, couponCode: string): { error: string } | { quote: Quote } {
    const state = read();
    const seller = state.users.find((u) => u.storeSlug === slug.trim().toLowerCase());
    if (!seller || !seller.storeOpen || seller.status !== "active") return { error: "المتجر غير متاح دلوقتي" };
    const priced: { price: number; quantity: number }[] = [];
    for (const line of lines.slice(0, STORE_CAPS.lines)) {
      const product = state.products.find((p) => p.id === line.productId && p.sellerId === seller.id && p.active);
      if (!product || !Number.isInteger(line.quantity) || line.quantity < 1 || line.quantity > STORE_CAPS.quantity) continue;
      priced.push({ price: product.price, quantity: line.quantity });
    }
    const gov = (GOVERNORATES as readonly string[]).includes(governorate) ? governorate : null;
    return { quote: computeQuote({ lines: priced, governorate: gov, couponCode, config: sanitizeConfig(seller.storeConfig) }) };
  },

  getStoreConfig(): { error: string } | { config: StoreConfig } {
    const state = read();
    const user = state.users.find((u) => u.id === state.session?.userId && !state.session?.customer);
    if (!user) return { error: "يجب تسجيل الدخول" };
    return { config: sanitizeConfig(user.storeConfig) };
  },

  saveStoreConfig(input: StoreConfig): { error: string } | { config: StoreConfig } {
    const state = read();
    const user = state.users.find((u) => u.id === state.session?.userId && !state.session?.customer);
    if (!user) return { error: "يجب تسجيل الدخول" };
    user.storeConfig = sanitizeConfig(input);
    write(state);
    return { config: user.storeConfig };
  },

  getGateways(): { error: string } | { gateways: Record<GatewayId, GatewayState> } {
    const state = read();
    const user = state.users.find((u) => u.id === state.session?.userId && !state.session?.customer);
    if (!user) return { error: "يجب تسجيل الدخول" };
    const out = {} as Record<GatewayId, GatewayState>;
    for (const id of GATEWAY_IDS) {
      const g = user.gateways?.[id];
      out[id] = g ? { enabled: g.enabled, mode: g.mode, fields: g.fields, hasSecret: Boolean(g.sealed) } : { ...EMPTY_GATEWAY };
    }
    return { gateways: out };
  },

  saveGateway(id: GatewayId, input: { mode: GatewayMode; fields: Record<string, string>; sealed?: string }): { error: string } | { ok: true } {
    const state = read();
    const user = state.users.find((u) => u.id === state.session?.userId && !state.session?.customer);
    if (!user) return { error: "يجب تسجيل الدخول" };
    const prev = user.gateways?.[id];
    const sealed = input.sealed ?? prev?.sealed ?? "";
    if (!sealed) return { error: "أدخل مفاتيح البوابة الأول" };
    user.gateways = { ...user.gateways, [id]: { enabled: prev?.enabled ?? false, mode: input.mode === "live" ? "live" : "test", fields: input.fields, sealed } };
    write(state);
    return { ok: true };
  },

  setGatewayEnabled(id: GatewayId, enabled: boolean): { error: string } | { ok: true } {
    const state = read();
    const user = state.users.find((u) => u.id === state.session?.userId && !state.session?.customer);
    if (!user) return { error: "يجب تسجيل الدخول" };
    const g = user.gateways?.[id];
    if (!g?.sealed) return { error: "احفظ مفاتيح البوابة الأول" };
    g.enabled = enabled;
    const cfg = sanitizeConfig(user.storeConfig);
    const rest = cfg.payOptions.filter((o) => o !== id);
    user.storeConfig = { ...cfg, payOptions: enabled ? [...rest, id] : rest };
    write(state);
    return { ok: true };
  },

  gatewayCheckoutData(slug: string, id: GatewayId): { error: string } | { mode: GatewayMode; fields: Record<string, string>; sealed: string } {
    const state = read();
    const seller = state.users.find((u) => u.storeSlug === slug.trim().toLowerCase());
    const g = seller?.gateways?.[id];
    if (!seller || !g?.enabled || !g.sealed) return { error: "طريقة الدفع غير متاحة" };
    return { mode: g.mode, fields: g.fields, sealed: g.sealed };
  },

  captureLead(slug: string, input: { name: string; phone: string; lines: { productId: string; quantity: number }[] }): { ok: true } {
    const state = read();
    const seller = state.users.find((u) => u.storeSlug === slug.trim().toLowerCase());
    if (!seller || !seller.storeOpen || seller.status !== "active") return { ok: true };
    const phone = input.phone.trim();
    if (!/^[+0-9 -]{8,20}$/.test(phone) || phoneKey(phone).length < 8) return { ok: true };
    let total = 0;
    let count = 0;
    for (const line of input.lines.slice(0, STORE_CAPS.lines)) {
      const product = state.products.find((p) => p.id === line.productId && p.sellerId === seller.id && p.active);
      if (!product || !Number.isInteger(line.quantity) || line.quantity < 1 || line.quantity > STORE_CAPS.quantity) continue;
      total += product.price * line.quantity;
      count += line.quantity;
    }
    if (!count) return { ok: true };
    const leads = (state.leads = state.leads ?? []);
    const mine = leads.filter((l) => l.sellerId === seller.id);
    const key = phoneKey(phone);
    const existing = mine.find((l) => phoneKey(l.phone) === key);
    const name = input.name.trim().slice(0, 80);
    if (existing) {
      existing.itemsCount = count;
      existing.total = Math.round(total * 100) / 100;
      existing.name = name || existing.name;
    } else {
      if (mine.length >= 50) leads.splice(leads.indexOf(mine[0]), 1);
      leads.push({ id: createId(), sellerId: seller.id, name, phone, itemsCount: count, total: Math.round(total * 100) / 100, createdAt: new Date().toISOString() });
    }
    write(state);
    return { ok: true };
  },

  listLeads(): { error: string } | { leads: AbandonedCheckout[] } {
    const state = read();
    const user = state.users.find((u) => u.id === state.session?.userId && !state.session?.customer);
    if (!user) return { error: "يجب تسجيل الدخول" };
    return {
      leads: (state.leads ?? [])
        .filter((l) => l.sellerId === user.id)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .map((l) => ({ id: l.id, name: l.name, phone: l.phone, itemsCount: l.itemsCount, total: l.total, createdAt: l.createdAt })),
    };
  },

  dismissLead(id: string): { error: string } | { ok: true } {
    const state = read();
    const user = state.users.find((u) => u.id === state.session?.userId && !state.session?.customer);
    if (!user) return { error: "يجب تسجيل الدخول" };
    state.leads = (state.leads ?? []).filter((l) => !(l.id === id && l.sellerId === user.id));
    write(state);
    return { ok: true };
  },

  submitStoreOrder(slug: string, input: StoreOrderInput): { error: string } | { publicId: string } {
    const state = read();
    const seller = state.users.find((u) => u.storeSlug === slug.trim().toLowerCase());
    if (!seller || !seller.storeOpen || seller.status !== "active") return { error: "المتجر غير متاح دلوقتي" };
    if (state.settings.maintenanceMode) return { error: "المنصة في وضع الصيانة دلوقتي، جرب بعدين" };
    if (input.website && input.website.trim() !== "") return { publicId: "" }; // honeypot
    const name = input.customerName.trim();
    const phone = input.customerPhone.trim();
    if (name.length < 2 || name.length > 80 || !/^[+0-9 -]{8,20}$/.test(phone) || phoneKey(phone).length < 8) {
      return { error: "بيانات العميل غير صالحة" };
    }
    if (input.customerAddress.length > 300 || input.notes.length > 500) return { error: "بيانات العميل غير صالحة" };
    if (!input.lines.length || input.lines.length > STORE_CAPS.lines) return { error: "الأصناف المختارة غير متاحة، حدّث الصفحة وجرب تاني" };

    const seen = new Set<string>();
    const items: Order["items"] = [];
    let cents = 0;
    for (const line of input.lines) {
      const product = state.products.find((p) => p.id === line.productId && p.sellerId === seller.id && p.active);
      if (
        !product ||
        seen.has(line.productId) ||
        !Number.isInteger(line.quantity) ||
        line.quantity < 1 ||
        line.quantity > STORE_CAPS.quantity
      ) {
        return { error: "الأصناف المختارة غير متاحة، حدّث الصفحة وجرب تاني" };
      }
      seen.add(line.productId);
      // name and price come from the seller's product, never from the visitor
      items.push({ id: createId(), name: product.name, quantity: line.quantity, price: product.price });
      cents += Math.round(product.price * 100) * line.quantity;
    }
    if (cents > MAX_ORDER_TOTAL * 100) return { error: "إجمالي الطلب كبير جدًا" };
    const config = sanitizeConfig(seller.storeConfig);
    const gov = (GOVERNORATES as readonly string[]).includes(input.governorate ?? "") ? (input.governorate as string) : null;
    if (input.governorate && !gov) return { error: "المحافظة غير صالحة" };
    const payChoice = input.paymentMethod ?? "cash";
    if (!config.payOptions.includes(payChoice)) return { error: "طريقة الدفع دي مش متاحة في المتجر" };
    if ((GATEWAY_IDS as readonly string[]).includes(payChoice) && !seller.gateways?.[payChoice as GatewayId]?.sealed) return { error: "طريقة الدفع دي مش متاحة في المتجر" };
    const quote = computeQuote({ lines: items, governorate: gov, couponCode: input.couponCode, config });
    if (quote.couponState === "invalid" || quote.couponState === "minimum") return { error: "كود الخصم غير صالح لطلبك" };
    if (quote.total * 100 > MAX_ORDER_TOTAL * 100) return { error: "إجمالي الطلب كبير جدًا" };

    const key = phoneKey(phone);
    const pending = state.orders.filter((o) => o.sellerId === seller.id && o.reviewStatus === "pending");
    if (pending.length >= STORE_CAPS.pendingPerStore) return { error: "المتجر عنده طلبات كتير تحت المراجعة، جرب بعد شوية" };
    if (pending.filter((o) => phoneKey(o.customerPhone) === key).length >= STORE_CAPS.pendingPerPhone) {
      return { error: "عندك طلبات لسه تحت المراجعة عند المتجر ده، استنى ردهم" };
    }
    const dayAgo = Date.now() - 86400000;
    const today = state.orders.filter(
      (o) =>
        o.sellerId === seller.id &&
        o.source === "storefront" &&
        phoneKey(o.customerPhone) === key &&
        new Date(o.createdAt).getTime() >= dayAgo,
    );
    if (today.length >= STORE_CAPS.perPhonePerDay) return { error: "وصلت الحد اليومي للطلبات من الرقم ده" };

    const now = new Date().toISOString();
    const customerId = state.session?.customer ? state.session.userId : null;
    const order: StoredOrder = {
      id: createId(),
      sellerId: seller.id,
      customerId,
      publicId: createPublicId(),
      customerName: name,
      customerPhone: phone,
      customerAddress: input.customerAddress.trim() || null,
      channel: "other",
      notes: input.notes.trim() || null,
      status: "new",
      paymentStatus: "unpaid",
      paymentMethod: payChoice === "cash" || payChoice === "instapay" || payChoice === "vodafone_cash" ? payChoice : "other",
      deliveryStatus: "pending",
      reviewStatus: "pending",
      source: "storefront",
      governorate: gov,
      shippingFee: quote.shipping,
      discount: quote.discount,
      couponCode: quote.couponState === "applied" ? normalizeCode(input.couponCode ?? "") : null,
      items,
      total: quote.total,
      createdAt: now,
      updatedAt: now,
    };
    state.orders.push(order);
    state.leads = (state.leads ?? []).filter((l) => !(l.sellerId === seller.id && phoneKey(l.phone) === key));
    write(state);
    return { publicId: order.publicId };
  },

  /* ------------------------------ customers ------------------------------ */

  customerSignUp(input: { name: string; phone: string; email: string; password: string }): { error: string } | { session: Session } {
    const state = read();
    const email = input.email.toLowerCase().trim();
    if (emailTaken(state, email)) return { error: "البريد الإلكتروني مستخدم بالفعل" };
    const customer: DemoCustomer = {
      id: createId(),
      email,
      passwordHash: hash(input.password),
      name: input.name.trim(),
      phone: input.phone.trim(),
      confirmToken: createPublicId(),
    };
    state.customers.push(customer);
    write(state);
    return { session: { userId: "", email, storeName: "", isAdmin: false, isCustomer: true, pendingConfirmation: true, confirmToken: customer.confirmToken } };
  },

  customerOrders(): { error: string } | { orders: CustomerOrder[] } {
    const state = read();
    if (!state.session?.customer) return { error: "يجب تسجيل الدخول" };
    const mine = state.orders
      .filter((o) => o.customerId === state.session!.userId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return {
      orders: mine.map((o) => {
        const seller = state.users.find((u) => u.id === o.sellerId);
        return {
          publicId: o.publicId,
          storeName: seller?.storeName ?? "",
          status: o.status,
          reviewStatus: o.reviewStatus,
          deliveryStatus: o.deliveryStatus,
          paymentStatus: o.paymentStatus,
          items: o.items.map((i) => ({ name: i.name, quantity: i.quantity })),
          total: o.total,
          currency: seller?.currency ?? "EGP",
          createdAt: o.createdAt,
        };
      }),
    };
  },

  isAdmin(): boolean {
    const state = read();
    return Boolean(state.session?.isAdmin);
  },

  stats(): AdminStats {
    const state = read();
    const monthStart = new Date();
    monthStart.setDate(1);
    monthStart.setHours(0, 0, 0, 0);
    const byStatus: Record<string, number> = {};
    for (const order of state.orders) {
      byStatus[order.status] = (byStatus[order.status] ?? 0) + 1;
    }
    return {
      sellers: {
        total: state.users.length,
        active: state.users.filter((u) => u.status === "active").length,
        suspended: state.users.filter((u) => u.status === "suspended").length,
      },
      orders: {
        total: state.orders.length,
        thisMonth: state.orders.filter((o) => new Date(o.createdAt) >= monthStart).length,
        byStatus: byStatus as AdminStats["orders"]["byStatus"],
      },
      recentAudit: [...state.audit]
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .slice(0, 6),
    };
  },

  sellers(): AdminSeller[] {
    const state = read();
    return state.users.map((user) => {
      const orders = state.orders.filter((o) => o.sellerId === user.id);
      return {
        id: user.id,
        storeName: user.storeName,
        ownerName: user.ownerName,
        email: user.email,
        phone: user.phone,
        status: user.status,
        createdAt: user.createdAt,
        ordersCount: orders.length,
        lastOrderAt: orders.map((o) => o.createdAt).sort().at(-1) ?? null,
      };
    });
  },

  setSellerStatus(id: string, status: "active" | "pending" | "suspended"): { error: string } | { ok: true } {
    const state = read();
    const user = state.users.find((u) => u.id === id);
    if (!user) return { error: "البائع غير موجود" };
    user.status = status;
    const admin = state.admins.find((a) => a.userId === state.session?.userId);
    state.audit.unshift({
      id: createId(),
      action: "seller.status_changed",
      actorEmail: admin?.email ?? "unknown",
      targetType: "seller",
      targetId: id,
      details: { status },
      createdAt: new Date().toISOString(),
    });
    write(state);
    return { ok: true };
  },

  updateSettings(patch: PlatformSettings): { error: string } | { settings: PlatformSettings } {
    const state = read();
    state.settings = patch;
    const admin = state.admins.find((a) => a.userId === state.session?.userId);
    const details = sanitizeAuditDetails("settings.updated", { ...patch });
    if (details) {
      state.audit.unshift({
        id: createId(),
        action: "settings.updated",
        actorEmail: admin?.email ?? "unknown",
        targetType: "platform_settings",
        targetId: "platform",
        details,
        createdAt: new Date().toISOString(),
      });
    }
    write(state);
    return { settings: patch };
  },

  lookupOrder(code: string): { error: string } | { order: AdminOrderLookup } {
    const state = read();
    if (!state.admins.some((a) => a.userId === state.session?.userId)) return { error: "غير مصرح" };
    const clean = code.trim().toLowerCase();
    if (!/^[0-9a-f]{8,48}$/.test(clean)) return { error: "كود التتبع غير صحيح" };
    const matches = state.orders.filter((o) => o.publicId.startsWith(clean));
    if (matches.length !== 1) return { error: matches.length === 0 ? "مفيش طلب بالكود ده" : "الكود قصير، اكتب أكتر" };
    const o = matches[0];
    const seller = state.users.find((u) => u.id === o.sellerId);
    const child = state.orders.find((x) => x.source === "replacement" && x.replacesCode === o.publicId.slice(0, 8));
    return {
      order: {
        publicId: o.publicId,
        storeName: seller?.storeName ?? "",
        customerName: o.customerName,
        items: o.items.map((i) => ({ name: i.name, quantity: i.quantity })),
        total: o.total,
        status: o.status,
        replacedBy: child ? child.publicId : null,
        isReplacement: o.source === "replacement",
      },
    };
  },

  createReplacement(code: string, reason: ReplacementReason): { error: string } | { publicId: string } {
    const state = read();
    const admin = state.admins.find((a) => a.userId === state.session?.userId);
    if (!admin) return { error: "غير مصرح" };
    if (!(reason in REPLACEMENT_REASONS)) return { error: "اختار سبب" };
    const clean = code.trim().toLowerCase();
    if (!/^[0-9a-f]{8,48}$/.test(clean)) return { error: "كود التتبع غير صحيح" };
    const matches = state.orders.filter((o) => o.publicId.startsWith(clean));
    if (matches.length !== 1) return { error: "مفيش طلب واحد مطابق للكود ده" };
    const original = matches[0];
    if (original.source === "replacement") return { error: "ده طلب بديل بالفعل، اعمل البديل من الطلب الأصلي" };
    if ((original.reviewStatus ?? "accepted") !== "accepted") return { error: "الطلب لسه تحت المراجعة أو مرفوض" };
    const short = original.publicId.slice(0, 8);
    if (state.orders.some((o) => o.source === "replacement" && o.replacesCode === short)) return { error: "الطلب ده له بديل بالفعل" };
    const now = new Date().toISOString();
    const copy: StoredOrder = {
      ...original,
      id: createId(),
      publicId: createPublicId(),
      status: "new",
      paymentStatus: "paid",
      paymentMethod: "other",
      deliveryStatus: "pending",
      reviewStatus: "accepted",
      source: "replacement",
      shippingFee: 0,
      discount: 0,
      couponCode: null,
      total: 0,
      replacesCode: short,
      notes: `بديل مجاني للطلب ${short}. السبب: ${REPLACEMENT_REASONS[reason]}`,
      items: original.items.map((i) => ({ ...i, id: createId() })),
      createdAt: now,
      updatedAt: now,
    };
    state.orders.push(copy);
    state.audit.unshift({
      id: createId(),
      action: "order.replacement_created",
      actorEmail: admin.email,
      targetType: "order",
      targetId: copy.id,
      details: { reason, original: short },
      createdAt: now,
    });
    write(state);
    return { publicId: copy.publicId };
  },

  auditLog(): AuditEntry[] {
    const state = read();
    return [...state.audit].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  },
};
