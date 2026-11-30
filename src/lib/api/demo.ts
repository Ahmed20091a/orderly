"use client";

import { demoStore } from "@/lib/demo/store";
import type { Api } from "./types";
import { done, fail } from "./types";

export const demoApi: Api = {
  mode: "demo",

  async signUp(input) {
    const result = demoStore.signUp(input);
    if ("error" in result) return fail(result.error);
    return done(result.session!);
  },

  async confirmEmail(token) {
    const r = demoStore.confirmEmail(token);
    return "error" in r ? fail(r.error) : done(null);
  },

  async signIn(email, password) {
    const result = demoStore.signIn(email, password);
    if ("error" in result) return fail(result.error);
    return done(result.session!);
  },

  async deleteCustomerAccount() {
    return { ok: false as const, error: "غير متاح في النسخة التجريبية" };
  },
  async signOut() {
    demoStore.signOut();
  },

  async requestPasswordReset(email) {
    const session = demoStore.session();
    if (!session) return done(null);
    return fail(
      `في النسخة التجريبية مفيش بريد فعلي. سجل دخول بحساب ${email} مباشرة أو استخدم الحساب التجريبي.`,
    );
  },

  async resetPasswordWithCode() {
    return fail("تغيير كلمة السر متاح في النسخة المتصلة بـ Supabase");
  },

  async getSession() {
    return demoStore.session();
  },

  async getSeller() {
    const seller = demoStore.seller();
    return seller ? done(seller) : fail("يجب تسجيل الدخول");
  },

  async updateSeller(patch) {
    const result = demoStore.updateSeller(patch);
    if ("error" in result) return fail(result.error);
    return done(result.seller!);
  },

  async getPlatformSettings() {
    return demoStore.settings();
  },

  async listOrders(filter) {
    return done(demoStore.orders(filter));
  },

  async getOrder(id) {
    const order = demoStore.order(id);
    return order ? done(order) : fail("الطلب غير موجود");
  },

  async createOrder(input) {
    const result = demoStore.createOrder(input);
    if ("error" in result) return fail(result.error);
    return done(result.order!);
  },

  async updateOrder(id, patch) {
    const result = demoStore.updateOrder(id, patch);
    if ("error" in result) return fail(result.error);
    return done(result.order!);
  },

  async updateOrderDetails(id, input) {
    const result = demoStore.updateOrderDetails(id, input);
    if ("error" in result) return fail(result.error);
    return done(result.order);
  },

  async deleteOrder(id) {
    const result = demoStore.deleteOrder(id);
    if ("error" in result) return fail(result.error);
    return done(null);
  },

  async getPublicOrder(publicId) {
    const order = demoStore.publicOrder(publicId);
    return order ? done(order) : fail("الطلب غير موجود");
  },

  async getStoreSettings() {
    const result = demoStore.storeSettings();
    return "error" in result ? fail(result.error) : done(result.settings);
  },
  async setStore(input) {
    const result = demoStore.setStore(input.slug, input.open);
    return "error" in result ? fail(result.error) : done(result.settings);
  },
  async listProducts() {
    const result = demoStore.products();
    return "error" in result ? fail(result.error) : done(result.products);
  },
  async saveProduct(input) {
    const result = demoStore.saveProduct(input);
    return "error" in result ? fail(result.error) : done(result.product);
  },
  async deleteProduct(id) {
    const result = demoStore.deleteProduct(id);
    return "error" in result ? fail(result.error) : done(null);
  },
  async getStoreConfig() {
    const r = demoStore.getStoreConfig();
    return "error" in r ? fail(r.error) : done(r.config);
  },
  async saveStoreConfig(input) {
    const r = demoStore.saveStoreConfig(input);
    return "error" in r ? fail(r.error) : done(r.config);
  },
  async getGateways() {
    const r = demoStore.getGateways();
    return "error" in r ? fail(r.error) : done(r.gateways);
  },
  async saveGateway(id, input) {
    const r = demoStore.saveGateway(id, input);
    return "error" in r ? fail(r.error) : done(null);
  },
  async setGatewayEnabled(id, enabled) {
    const r = demoStore.setGatewayEnabled(id, enabled);
    return "error" in r ? fail(r.error) : done(null);
  },
  async startGatewayPayment(publicId, gateway, ctx) {
    const data = demoStore.gatewayCheckoutData(ctx.slug, gateway);
    if ("error" in data) return fail(data.error);
    try {
      const res = await fetch("/api/gateways/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          gateway,
          mode: data.mode,
          fields: data.fields,
          sealed: data.sealed,
          amount: ctx.amount,
          orderRef: publicId,
          customerName: ctx.customerName,
          customerPhone: ctx.customerPhone,
        }),
      });
      const body = (await res.json()) as { url?: string | null; reference?: string | null; error?: string };
      return body.url || body.reference ? done({ url: body.url, reference: body.reference }) : fail(body.error ?? "x");
    } catch {
      return fail("x");
    }
  },
  async quoteStoreOrder(slug, lines, governorate, couponCode) {
    const r = demoStore.quoteStoreOrder(slug, lines, governorate, couponCode);
    return "error" in r ? fail(r.error) : done(r.quote);
  },
  async captureLead(slug, input) {
    demoStore.captureLead(slug, input);
  },
  async listLeads() {
    const r = demoStore.listLeads();
    return "error" in r ? fail(r.error) : done(r.leads);
  },
  async dismissLead(id) {
    const r = demoStore.dismissLead(id);
    return "error" in r ? fail(r.error) : done(null);
  },
  async reviewOrder(id, decision) {
    const result = demoStore.reviewOrder(id, decision);
    return "error" in result ? fail(result.error) : done(null);
  },
  async getPublicStore(slug) {
    const store = demoStore.publicStore(slug);
    return store ? done(store) : fail("المتجر غير متاح دلوقتي");
  },
  async submitStoreOrder(slug, input) {
    const result = demoStore.submitStoreOrder(slug, input);
    return "error" in result ? fail(result.error) : done({ publicId: result.publicId });
  },
  async customerSignUp(input) {
    const result = demoStore.customerSignUp(input);
    return "error" in result ? fail(result.error) : done(result.session);
  },
  async customerOrders() {
    const result = demoStore.customerOrders();
    return "error" in result ? fail(result.error) : done(result.orders);
  },

  async isAdmin() {
    return demoStore.isAdmin();
  },

  async adminStats() {
    if (!demoStore.isAdmin()) return fail("غير مصرح لك بالدخول للوحة الإدارة");
    return done(demoStore.stats());
  },

  async adminListSellers() {
    if (!demoStore.isAdmin()) return fail("غير مصرح لك بالدخول للوحة الإدارة");
    return done(demoStore.sellers());
  },

  async adminSetSellerStatus(id, status) {
    if (!demoStore.isAdmin()) return fail("غير مصرح لك بالدخول للوحة الإدارة");
    const result = demoStore.setSellerStatus(id, status);
    if ("error" in result) return fail(result.error);
    return done(null);
  },

  async adminUpdateSettings(patch) {
    if (!demoStore.isAdmin()) return fail("غير مصرح لك بالدخول للوحة الإدارة");
    const result = demoStore.updateSettings(patch);
    if ("error" in result) return fail(result.error);
    return done(result.settings!);
  },

  async claimAdmin() {
    return fail("تهيئة الأدمن بتشتغل في وضع Supabase فقط");
  },

  async adminLookupOrder(code) {
    const r = demoStore.lookupOrder(code);
    return "error" in r ? fail(r.error) : done(r.order);
  },

  async adminCreateReplacement(code, reason) {
    const r = demoStore.createReplacement(code, reason);
    return "error" in r ? fail(r.error) : done(r);
  },

  async adminAuditLog() {
    if (!demoStore.isAdmin()) return fail("غير مصرح لك بالدخول للوحة الإدارة");
    return done(demoStore.auditLog());
  },
};
