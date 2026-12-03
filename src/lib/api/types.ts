import type { Quote, StoreConfig } from "@/lib/pricing";
import type { AdminOrderLookup, HelpTicketStatus, HelpTicketSummary, ReplacementReason } from "@/lib/types";
import type { GatewayId, GatewayMode, GatewayState } from "@/lib/gateways/catalog";
import type {
  AbandonedCheckout,
  AdminAccess,
  AdminSeller,
  AdminStats,
  AuditEntry,
  CustomerOrder,
  Order,
  OrderInput,
  Product,
  PublicStore,
  StoreOrderInput,
  StoreSettings,
  PlatformSettings,
  PublicOrder,
  Result,
  Seller,
  Session,
} from "@/lib/types";

export type OrderFilter = {
  status?: string;
  search?: string;
  limit?: number;
};

export interface Api {
  mode: "demo" | "supabase";
  signUp(input: {
    email: string;
    password: string;
    storeName: string;
    ownerName: string;
    phone: string;
  }): Promise<Result<Session>>;
  signIn(email: string, password: string, audience?: "seller" | "customer" | "any"): Promise<Result<Session>>;
  confirmEmail(token: string): Promise<Result<null>>;
  signOut(): Promise<void>;
  deleteCustomerAccount(confirmEmail: string): Promise<Result<null>>;
  requestPasswordReset(email: string): Promise<Result<null>>;
  verifyResetCode(input: { email: string; code: string }): Promise<Result<null>>;
  setNewPassword(input: { password: string; confirm: string }): Promise<Result<null>>;
  getSession(): Promise<Session | null>;

  getSeller(): Promise<Result<Seller>>;
  updateSeller(patch: {
    storeName: string;
    ownerName: string;
    phone: string;
    whatsapp: string;
    currency: string;
    showContactOnTracking: boolean;
  }): Promise<Result<Seller>>;
  getPlatformSettings(): Promise<PlatformSettings>;

  listOrders(filter?: OrderFilter): Promise<Result<Order[]>>;
  getOrder(id: string): Promise<Result<Order>>;
  createOrder(input: OrderInput): Promise<Result<Order>>;
  updateOrder(
    id: string,
    patch: {
      status?: string;
      paymentStatus?: string;
      deliveryStatus?: string;
      notes?: string;
    },
  ): Promise<Result<Order>>;
  deleteOrder(id: string): Promise<Result<null>>;
  updateOrderDetails(id: string, input: OrderInput): Promise<Result<Order>>;
  getPublicOrder(publicId: string): Promise<Result<PublicOrder>>;

  getStoreSettings(): Promise<Result<StoreSettings>>;
  setStore(input: { slug: string; open: boolean }): Promise<Result<StoreSettings>>;
  listProducts(): Promise<Result<Product[]>>;
  saveProduct(input: { id?: string; name: string; price: number; cost?: number; active: boolean }): Promise<Result<Product>>;
  /** Delivery prices, offers, coupons and payment options (demo build for now). */
  getStoreConfig(): Promise<Result<StoreConfig>>;
  saveStoreConfig(input: StoreConfig): Promise<Result<StoreConfig>>;
  getGateways(): Promise<Result<Record<GatewayId, GatewayState>>>;
  saveGateway(id: GatewayId, input: { mode: GatewayMode; fields: Record<string, string>; sealed?: string }): Promise<Result<null>>;
  setGatewayEnabled(id: GatewayId, enabled: boolean): Promise<Result<null>>;
  /** Starts the online payment for an order that was just placed. Returns where to send the customer, or a Fawry reference. */
  startGatewayPayment(
    publicId: string,
    gateway: GatewayId,
    ctx: { slug: string; amount: number; customerName: string; customerPhone: string },
  ): Promise<Result<{ url?: string | null; reference?: string | null }>>;
  quoteStoreOrder(slug: string, lines: { productId: string; quantity: number }[], governorate: string, couponCode: string): Promise<Result<Quote>>;
  captureLead(slug: string, input: { name: string; phone: string; lines: { productId: string; quantity: number }[] }): Promise<void>;
  listLeads(): Promise<Result<AbandonedCheckout[]>>;
  dismissLead(id: string): Promise<Result<null>>;
  deleteProduct(id: string): Promise<Result<null>>;
  reviewOrder(id: string, decision: "accept" | "reject"): Promise<Result<null>>;
  getPublicStore(slug: string): Promise<Result<PublicStore>>;
  submitStoreOrder(slug: string, input: StoreOrderInput): Promise<Result<{ publicId: string }>>;
  customerSignUp(input: { name: string; phone: string; email: string; password: string }): Promise<Result<Session>>;
  customerOrders(): Promise<Result<CustomerOrder[]>>;

  isAdmin(): Promise<boolean | AdminAccess>;
  adminStats(): Promise<Result<AdminStats>>;
  adminListSellers(): Promise<Result<AdminSeller[]>>;
  adminSetSellerStatus(id: string, status: "active" | "pending" | "suspended"): Promise<Result<null>>;
  adminUpdateSettings(patch: PlatformSettings): Promise<Result<PlatformSettings>>;
  adminLookupOrder(code: string): Promise<Result<AdminOrderLookup>>;
  adminCreateReplacement(code: string, reason: ReplacementReason): Promise<Result<{ publicId: string }>>;
  adminAuditLog(): Promise<Result<AuditEntry[]>>;
  adminListHelpTickets(): Promise<Result<HelpTicketSummary[]>>;
  adminReplyHelpTicket(id: string, body: string, label: string, kind: "admin" | "assistant"): Promise<Result<null>>;
  adminDeleteHelpTicket(id: string): Promise<Result<null>>;
  adminNoteHelpTicket(id: string, body: string): Promise<Result<null>>;
  adminMarkHelpTicketRead(id: string): Promise<Result<null>>;
  adminSetHelpTicketStatus(id: string, status: HelpTicketStatus): Promise<Result<null>>;
  adminEndHelpTicket(id: string, text: string): Promise<Result<null>>;
  claimAdmin(token: string): Promise<Result<null>>;
}

export const fail = (error: string) => ({ ok: false as const, error });
export const done = <T,>(data: T) => ({ ok: true as const, data });
