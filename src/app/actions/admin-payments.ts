"use server";

import { supabaseServer } from "@/lib/supabase/server";
import { uuidSchema } from "@/lib/validation";
import type { Result } from "@/lib/types";

/* eslint-disable @typescript-eslint/no-explicit-any */
// Runs as the signed-in user. Both database functions call assert_admin_aal2(), so a missing check here cannot open the door.

export interface PaymentException {
  id: string;
  outcome: "amount_mismatch" | "duplicate_paid" | "order_closed" | "order_mismatch" | "currency_mismatch";
  state: "open" | "refund_requested" | "refunded" | "kept" | null;
  amount_cents: number;
  expected_cents: number;
  order_ref: string;
  seller_id: string;
  txn: string;
  paymob_order_id: string | null;
  integration_id: string | null;
  created_at: string;
}

const translate = (m: string) =>
  m.includes("mfa_required") ? "أكمل خطوة التحقق بخطوتين قبل أي عملية إدارية" : m.includes("forbidden") ? "غير مصرح لك بالعملية دي" : "تعذر تنفيذ العملية، جرب تاني";

export async function adminPaymentExceptionsAction(): Promise<Result<PaymentException[]>> {
  const supabase = (await supabaseServer()) as any;
  const { data, error } = await supabase.rpc("admin_payment_exceptions");
  if (error) return { ok: false, error: translate(error.message ?? "") };
  return { ok: true, data: (data ?? []) as PaymentException[] };
}

export async function adminReviewPaymentAction(id: string, state: "refund_requested" | "refunded" | "kept"): Promise<Result<null>> {
  const parsed = uuidSchema.safeParse(id);
  if (!parsed.success || !["refund_requested", "refunded", "kept"].includes(state)) return { ok: false, error: "بيانات غير صالحة" };
  const supabase = (await supabaseServer()) as any;
  const { error } = await supabase.rpc("admin_review_payment_exception", { p_id: parsed.data, p_state: state });
  if (error) return { ok: false, error: translate(error.message ?? "") };
  return { ok: true, data: null };
}
