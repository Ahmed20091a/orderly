import limits from "./limits.json";

/**
 * One source of truth for every numeric limit. The same file is read by the Zod
 * schemas, the admin settings form, the demo store and the database test scripts.
 * The SQL side (migration 0005) repeats the numbers, and a test fails if they drift.
 *
 * numeric(12,2) holds at most 9,999,999,999.99. MAX_ORDER_TOTAL is far below that,
 * so no accepted order can overflow the column.
 */
export const FREE_PLAN_MIN = limits.freePlanMonthlyOrdersMin;
export const FREE_PLAN_MAX = limits.freePlanMonthlyOrdersMax;
export const MAX_ITEM_QUANTITY = limits.maxItemQuantity;
export const MAX_ITEM_PRICE = limits.maxItemPrice;
export const MAX_ORDER_TOTAL = limits.maxOrderTotal;
export const MAX_FORM_ITEMS = limits.maxItemsPerOrderForm;
export const NUMERIC_12_2_MAX_CENTS = 999_999_999_999;

/** Exact money: prices become integer cents. A price with a third decimal is invalid. */
export function toCents(price: number): number | null {
  if (!Number.isFinite(price) || price < 0) return null;
  const cents = Math.round(price * 100);
  if (Math.abs(price * 100 - cents) > 1e-6) return null;
  return cents;
}

export function fromCents(cents: number): number {
  return cents / 100;
}

/** Order total in integer cents. Returns null when any line is not exact money. */
export function orderTotalCents(items: { quantity: number; price: number }[]): number | null {
  let sum = 0;
  for (const item of items) {
    const cents = toCents(item.price);
    if (cents === null || !Number.isInteger(item.quantity)) return null;
    sum += item.quantity * cents;
    if (!Number.isSafeInteger(sum)) return null;
  }
  return sum;
}

/** Order total as a number with exactly two decimals of precision. */
export function orderTotal(items: { quantity: number; price: number }[]): number {
  const cents = orderTotalCents(items);
  return cents === null ? 0 : fromCents(cents);
}

/** Sum of money values without floating-point drift. */
export function sumMoney(values: number[]): number {
  return fromCents(values.reduce((sum, v) => sum + Math.round(v * 100), 0));
}

/** Live total for the order forms: exact cents, tolerant of half-typed input. */
export function uiTotal(items: { quantity?: number | string; price?: number | string }[]): number {
  let cents = 0;
  for (const item of items) {
    const qty = Math.trunc(Number(item?.quantity) || 0);
    const price = Math.round((Number(item?.price) || 0) * 100);
    cents += qty * price;
  }
  return Number.isFinite(cents) ? fromCents(cents) : 0;
}
