"use client";

import type { Api } from "./types";
import { done, fail } from "./types";

import {
  getSessionAction,
  signInAction,
  signOutAction,
  signUpAction,
  verifyResetCodeAction,
  setNewPasswordAction,
  requestPasswordResetAction,
  isAdminAction,
} from "@/app/actions/auth";
import { getGatewaysAction, saveGatewayAction, setGatewayEnabledAction } from "@/app/actions/gateways";
import { getSellerAction, updateSellerAction, getPlatformSettingsAction } from "@/app/actions/seller";
import {
  createOrderAction,
  getOrderAction,
  listOrdersAction,
  deleteOrderAction,
  getPublicOrderAction,
  updateOrderAction,
  updateOrderDetailsAction,
} from "@/app/actions/orders";
import {
  customerOrdersAction,
  captureLeadAction,
  dismissLeadAction,
  getStoreConfigAction,
  listLeadsAction,
  quoteStoreOrderAction,
  saveStoreConfigAction,
  deleteProductAction,
  getPublicStoreAction,
  getStoreSettingsAction,
  listProductsAction,
  reviewOrderAction,
  saveProductAction,
  setStoreAction,
  signUpCustomerAction,
  submitStoreOrderAction,
  deleteCustomerAccountAction,
} from "@/app/actions/store";
import {
  adminAuditLogAction,
  adminListSellersAction,
  adminSetSellerStatusAction,
  adminStatsAction,
  adminUpdateSettingsAction,
  claimAdminAction,
} from "@/app/actions/admin";
import { deleteHelpTicketAction, endHelpTicketAction, listHelpTicketsAction, markHelpTicketReadAction, noteHelpTicketAction, replyHelpTicketAction, setHelpTicketStatusAction } from "@/app/actions/admin-help";
import { createReplacementAction, lookupOrderAction } from "@/app/actions/admin-replacements";
import type { Order } from "@/lib/types";

export const supabaseApi: Api = {
  mode: "supabase",

  signUp: (input) => signUpAction(input),
  signIn: (email, password, audience) => signInAction(email, password, audience),
  signOut: () => signOutAction(),
  deleteCustomerAccount: (confirmEmail) => deleteCustomerAccountAction(confirmEmail),
  requestPasswordReset: (email) => requestPasswordResetAction(email),
  verifyResetCode: (input) => verifyResetCodeAction(input),
  setNewPassword: (input) => setNewPasswordAction(input),
  getSession: () => getSessionAction(),

  getSeller: () => getSellerAction(),
  updateSeller: (patch) => updateSellerAction(patch),
  getPlatformSettings: () => getPlatformSettingsAction(),

  listOrders: (filter) => listOrdersAction(filter),

  getOrder: (id) => getOrderAction(id),

  createOrder: (input) => createOrderAction(input),
  updateOrder: (id, patch) => updateOrderAction(id, patch),
  deleteOrder: (id) => deleteOrderAction(id),
  updateOrderDetails: (id, input) => updateOrderDetailsAction(id, input),
  getPublicOrder: (publicId) => getPublicOrderAction(publicId),

  getStoreSettings: () => getStoreSettingsAction(),
  setStore: (input) => setStoreAction(input),
  listProducts: () => listProductsAction(),
  saveProduct: (input) => saveProductAction(input),
  deleteProduct: (id) => deleteProductAction(id),
  // Gateways (sealed keys) and admin replacement orders exist in the demo build only for now.
  confirmEmail: async () => fail("التأكيد بيتم من الرابط في رسالة البريد"),
  getStoreConfig: () => getStoreConfigAction(),
  saveStoreConfig: (input) => saveStoreConfigAction(input),
  getGateways: () => getGatewaysAction(),
  saveGateway: (id, input) => saveGatewayAction(id, input),
  setGatewayEnabled: (id, enabled) => setGatewayEnabledAction(id, enabled),
  startGatewayPayment: async (publicId, gateway) => {
    try {
      const res = await fetch("/api/pay/start", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ publicId, gateway }),
      });
      const body = (await res.json()) as { url?: string | null; error?: string };
      return body.url ? done({ url: body.url }) : fail(body.error ?? "x");
    } catch {
      return fail("x");
    }
  },
  quoteStoreOrder: (slug, lines, governorate, couponCode) => quoteStoreOrderAction(slug, lines, governorate, couponCode),
  captureLead: (slug, input) => captureLeadAction(slug, input),
  listLeads: () => listLeadsAction(),
  dismissLead: (id) => dismissLeadAction(id),
  reviewOrder: (id, decision) => reviewOrderAction(id, decision),
  getPublicStore: (slug) => getPublicStoreAction(slug),
  submitStoreOrder: (slug, input) => submitStoreOrderAction(slug, input),
  customerSignUp: (input) => signUpCustomerAction(input),
  customerOrders: () => customerOrdersAction(),

  isAdmin: () => isAdminAction(),
  adminStats: () => adminStatsAction(),
  adminListSellers: () => adminListSellersAction(),
  adminSetSellerStatus: (id, status) => adminSetSellerStatusAction(id, status),
  adminUpdateSettings: (patch) => adminUpdateSettingsAction(patch),
  adminAuditLog: () => adminAuditLogAction(),
  adminListHelpTickets: () => listHelpTicketsAction(),
  adminReplyHelpTicket: (id, body, label, kind) => replyHelpTicketAction(id, body, label, kind),
  adminDeleteHelpTicket: (id) => deleteHelpTicketAction(id),
  adminNoteHelpTicket: (id, body) => noteHelpTicketAction(id, body),
  adminMarkHelpTicketRead: (id) => markHelpTicketReadAction(id),
  adminSetHelpTicketStatus: (id, status) => setHelpTicketStatusAction(id, status),
  adminEndHelpTicket: (id, text) => endHelpTicketAction(id, text),
  adminLookupOrder: (code) => lookupOrderAction(code),
  adminCreateReplacement: (code, reason) => createReplacementAction(code, reason),
  claimAdmin: (token) => claimAdminAction(token),
};
