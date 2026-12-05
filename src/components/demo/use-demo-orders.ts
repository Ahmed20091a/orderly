"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { DEMO_ORDERS, toPublicDemoOrder } from "@/lib/demo/sample";
import type { Order, OrderStatus, PublicOrder } from "@/lib/types";

/**
 * Browser-only state for the public demo. A visitor can move an order's status and
 * see it on the demo tracking page, and "رجّع البيانات" puts everything back.
 *
 * The only storage is this tab's sessionStorage. Nothing is sent to a server, no
 * action is called, and closing the tab throws the changes away — the sample data
 * in src/lib/demo/sample.ts is always the truth.
 */
const KEY = "orderly.demo.orders.v1";

const DEMO_STATUSES: OrderStatus[] = ["new", "confirmed", "preparing", "shipped", "delivered", "cancelled", "returned"];

function readStored(): Order[] {
  try {
    const raw = window.sessionStorage.getItem(KEY);
    if (!raw) return DEMO_ORDERS;
    const parsed = JSON.parse(raw) as { id?: unknown; status?: unknown }[];
    if (!Array.isArray(parsed)) return DEMO_ORDERS;
    // Only the status is ever taken from storage; every other field stays the fixture's.
    return DEMO_ORDERS.map((order) => {
      const hit = parsed.find((row) => row && row.id === order.id);
      const status = hit && typeof hit.status === "string" ? (hit.status as OrderStatus) : order.status;
      return DEMO_STATUSES.includes(status) ? { ...order, status } : order;
    });
  } catch {
    return DEMO_ORDERS;
  }
}

function writeStored(orders: Order[]) {
  try {
    window.sessionStorage.setItem(KEY, JSON.stringify(orders.map((order) => ({ id: order.id, status: order.status }))));
  } catch {
    /* private mode: the demo simply stops remembering */
  }
}

export function useDemoOrders() {
  const [orders, setOrders] = useState<Order[]>(DEMO_ORDERS);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    setOrders(readStored());
    setReady(true);
  }, []);

  const setStatus = useCallback((id: string, status: OrderStatus) => {
    setOrders((current) => {
      const next = current.map((order) => (order.id === id ? { ...order, status } : order));
      writeStored(next);
      return next;
    });
  }, []);

  const reset = useCallback(() => {
    try {
      window.sessionStorage.removeItem(KEY);
    } catch {
      /* private mode */
    }
    setOrders(DEMO_ORDERS);
  }, []);

  const dirty = useMemo(
    () => orders.some((order) => DEMO_ORDERS.find((base) => base.id === order.id)?.status !== order.status),
    [orders],
  );

  return { orders, setStatus, reset, dirty, ready };
}

/** One order as the customer's tracking page would show it, including any demo edit. */
export function useDemoTrackedOrder(publicId: string): PublicOrder | null {
  const { orders } = useDemoOrders();
  const order = orders.find((row) => row.publicId === publicId);
  return order ? toPublicDemoOrder(order) : null;
}

export { DEMO_STATUSES };
