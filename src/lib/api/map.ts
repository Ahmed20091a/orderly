import type { Order, OrderItem, Seller } from "@/lib/types";
import type { Database } from "@/lib/supabase/types";

type OrderRow = Database["public"]["Tables"]["orders"]["Row"];
type ItemRow = Database["public"]["Tables"]["order_items"]["Row"];
type SellerRow = Database["public"]["Tables"]["sellers"]["Row"];

export function mapItem(row: ItemRow): OrderItem {
  return { id: row.id, name: row.name, quantity: row.quantity, price: Number(row.price) };
}

export function mapOrder(row: OrderRow, items: ItemRow[] = [], refundState?: Order["refundState"]): Order {
  return {
    id: row.id,
    publicId: row.public_id,
    customerName: row.customer_name,
    customerPhone: row.customer_phone,
    customerAddress: row.customer_address,
    channel: row.channel,
    notes: row.notes,
    status: row.status,
    paymentStatus: row.payment_status,
    refundState: refundState ?? null,
    paymentMethod: row.payment_method,
    deliveryStatus: row.delivery_status,
    reviewStatus: row.review_status ?? "accepted",
    source: row.source ?? "manual",
    governorate: row.governorate ?? null,
    shippingFee: Number(row.shipping_fee ?? 0),
    discount: Number(row.discount ?? 0),
    couponCode: row.coupon_code ?? null,
    items: items
      .slice()
      .sort((a, b) => a.position - b.position)
      .map(mapItem),
    total: Number(row.total),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function mapSeller(row: SellerRow, email: string): Seller {
  return {
    id: row.id,
    email,
    storeName: row.store_name,
    ownerName: row.owner_name,
    phone: row.phone,
    whatsapp: row.whatsapp,
    currency: row.currency,
    showContactOnTracking: row.show_contact_on_tracking ?? false,
    status: row.status,
    createdAt: row.created_at,
  };
}
