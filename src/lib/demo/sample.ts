import type { Order, OrderItem, PublicOrder } from "@/lib/types";
import { toPublicOrder } from "@/lib/public-order";

/**
 * The public demo (routes under /demo).
 *
 * Everything here is fixed sample data: no database, no session, no network call,
 * and no real seller or customer in it. Names, phone numbers, products and orders
 * are invented for the demo. Nothing a visitor does on a /demo page is saved or
 * sent anywhere — the pages only render these objects.
 */

export const DEMO_STORE = {
  slug: "demo",
  name: "ريحانة للإكسسوارات",
  tagline: "إكسسوارات يدوية بسيطة، توصيل لكل المحافظات، والدفع عند الاستلام.",
  currency: "EGP",
  governorate: "الشرقية",
} as const;

export type DemoProduct = { id: string; name: string; price: number };

export const DEMO_PRODUCTS: DemoProduct[] = [
  { id: "p-ring-silver", name: "حلق فضة صغير", price: 180 },
  { id: "p-necklace-name", name: "سلسلة اسم مطلية ذهب", price: 320 },
  { id: "p-scrunchie", name: "تويكة شعر ساتان", price: 60 },
  { id: "p-ring-steel", name: "خاتم ستانلس", price: 150 },
  { id: "p-bracelet", name: "إسوارة خرز", price: 120 },
  { id: "p-earrings-set", name: "طقم حلق مرجان", price: 240 },
  { id: "p-clip-pearl", name: "كليب شعر لؤلؤ", price: 90 },
  { id: "p-pendant", name: "عقد ميدالية", price: 275 },
];

type Seed = {
  id: string;
  publicId: string;
  customerName: string;
  customerPhone: string;
  governorate: string;
  channel: Order["channel"];
  status: Order["status"];
  paymentStatus: Order["paymentStatus"];
  paymentMethod: Order["paymentMethod"];
  deliveryStatus: Order["deliveryStatus"];
  reviewStatus: Order["reviewStatus"];
  shippingFee: number;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
  lines: [productId: string, quantity: number][];
};

/** Five orders, one in each status a seller actually works through. Phone numbers are placeholders. */
const SEEDS: Seed[] = [
  {
    id: "demo-order-1042",
    publicId: "1042",
    customerName: "منى عبد الرحمن",
    customerPhone: "01000001042",
    governorate: "الشرقية",
    channel: "whatsapp",
    status: "delivered",
    paymentStatus: "paid",
    paymentMethod: "cash",
    deliveryStatus: "delivered",
    reviewStatus: "accepted",
    shippingFee: 50,
    notes: null,
    createdAt: "2026-12-03T18:20:00+02:00",
    updatedAt: "2026-12-05T14:14:00+02:00",
    lines: [
      ["p-necklace-name", 1],
      ["p-ring-silver", 2],
    ],
  },
  {
    id: "demo-order-1041",
    publicId: "1041",
    customerName: "أحمد فتحي",
    customerPhone: "01000001041",
    governorate: "القاهرة",
    channel: "facebook",
    status: "confirmed",
    paymentStatus: "paid",
    paymentMethod: "instapay",
    deliveryStatus: "pending",
    reviewStatus: "accepted",
    shippingFee: 55,
    notes: "محتاج الطلب قبل الخميس",
    createdAt: "2026-12-04T11:05:00+02:00",
    updatedAt: "2026-12-05T10:30:00+02:00",
    lines: [
      ["p-pendant", 1],
      ["p-earrings-set", 1],
      ["p-bracelet", 1],
      ["p-ring-steel", 1],
    ],
  },
  {
    id: "demo-order-1040",
    publicId: "1040",
    customerName: "سارة محمود",
    customerPhone: "01000001040",
    governorate: "الجيزة",
    channel: "instagram",
    status: "preparing",
    paymentStatus: "paid",
    paymentMethod: "vodafone_cash",
    deliveryStatus: "pending",
    reviewStatus: "accepted",
    shippingFee: 55,
    notes: null,
    createdAt: "2026-12-04T16:40:00+02:00",
    updatedAt: "2026-12-05T09:05:00+02:00",
    lines: [["p-earrings-set", 2]],
  },
  {
    id: "demo-order-1039",
    publicId: "1039",
    customerName: "يوسف الشريف",
    customerPhone: "01000001039",
    governorate: "الدقهلية",
    channel: "whatsapp",
    status: "shipped",
    paymentStatus: "unpaid",
    paymentMethod: "cash",
    deliveryStatus: "out_for_delivery",
    reviewStatus: "accepted",
    shippingFee: 65,
    notes: null,
    createdAt: "2026-12-03T09:15:00+02:00",
    updatedAt: "2026-12-05T08:20:00+02:00",
    lines: [
      ["p-ring-silver", 1],
      ["p-clip-pearl", 1],
      ["p-scrunchie", 1],
    ],
  },
  {
    id: "demo-order-1038",
    publicId: "1038",
    customerName: "نور حسن",
    customerPhone: "01000001038",
    governorate: "الإسكندرية",
    channel: "instagram",
    status: "new",
    paymentStatus: "unpaid",
    paymentMethod: "cash",
    deliveryStatus: "pending",
    reviewStatus: "accepted",
    shippingFee: 60,
    notes: null,
    createdAt: "2026-12-05T13:50:00+02:00",
    updatedAt: "2026-12-05T13:50:00+02:00",
    lines: [
      ["p-bracelet", 2],
      ["p-clip-pearl", 1],
    ],
  },
];

function itemsFor(lines: [string, number][]): OrderItem[] {
  return lines.map(([productId, quantity], index) => {
    const product = DEMO_PRODUCTS.find((item) => item.id === productId);
    const price = product ? product.price : 0;
    return {
      id: `demo-item-${index + 1}`,
      name: product ? product.name : "منتج",
      quantity,
      price,
    };
  });
}

/** Items plus delivery. The demo never discounts, so the total can be checked by hand. */
export function orderTotal(items: OrderItem[], shippingFee: number) {
  return items.reduce((sum, item) => sum + item.price * item.quantity, 0) + shippingFee;
}

export const DEMO_ORDERS: Order[] = SEEDS.map((seed) => {
  const items = itemsFor(seed.lines);
  return {
    id: seed.id,
    publicId: seed.publicId,
    customerName: seed.customerName,
    customerPhone: seed.customerPhone,
    customerAddress: `${seed.governorate} — عنوان تجريبي`,
    channel: seed.channel,
    notes: seed.notes,
    status: seed.status,
    paymentStatus: seed.paymentStatus,
    paymentMethod: seed.paymentMethod,
    deliveryStatus: seed.deliveryStatus,
    reviewStatus: seed.reviewStatus,
    source: "manual",
    governorate: seed.governorate,
    shippingFee: seed.shippingFee,
    discount: 0,
    items,
    total: orderTotal(items, seed.shippingFee),
    createdAt: seed.createdAt,
    updatedAt: seed.updatedAt,
  };
});

/** The order the demo tracking page opens by default. */
export const DEMO_TRACK_ID = "1042";

export function demoOrder(publicId: string): Order | undefined {
  return DEMO_ORDERS.find((order) => order.publicId === publicId);
}

/**
 * What the demo tracking page shows. It goes through the same contract filter as the
 * live /track page, so the demo can never expose a field the public page would not
 * (no phone, address, notes or item prices).
 */
export function toPublicDemoOrder(order: Order): PublicOrder | null {
  return toPublicOrder({
    ...order,
    storeName: DEMO_STORE.name,
    storePhone: null,
    currency: DEMO_STORE.currency,
  });
}

export function demoStats(orders: Order[]) {
  const count = (status: Order["status"]) => orders.filter((order) => order.status === status).length;
  return {
    total: orders.length,
    fresh: count("new"),
    preparing: count("preparing"),
    shipped: count("shipped"),
    delivered: count("delivered"),
    sales: orders.reduce((sum, order) => sum + order.total, 0),
  };
}
