import { z } from "zod";
import { completeEmail, emailProblem } from "./email-check";
import { FREE_PLAN_MAX, FREE_PLAN_MIN, MAX_FORM_ITEMS, MAX_ITEM_PRICE, MAX_ITEM_QUANTITY, MAX_ORDER_TOTAL, orderTotalCents, toCents } from "./limits";

// Zod 4 probes Function("") to decide on JIT; under our CSP (no unsafe-eval) that probe
// is reported as a violation. jitless skips the probe and never uses eval.
z.config({ jitless: true });

const email = z
  .preprocess((v) => (typeof v === "string" ? completeEmail(v) : v), z.string()
  .trim()
  .min(5, "البريد الإلكتروني مطلوب")
  .max(160)
  .regex(/^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/, "بريد إلكتروني غير صالح"));

const signupEmail = email.superRefine((value, ctx) => {
  const problem = emailProblem(value);
  if (problem) ctx.addIssue({ code: "custom", message: problem });
});

const password = z
  .string()
  .min(8, "كلمة السر لازم تكون 8 حروف على الأقل")
  .max(72, "كلمة السر طويلة جدًا")
  .regex(/[A-Za-z\u0600-\u06FF]/, "لازم تحتوي على حرف واحد على الأقل")
  .regex(/[0-9]/, "لازم تحتوي على رقم واحد على الأقل");

const phone = z
  .string()
  .trim()
  .min(1, "رقم الهاتف مطلوب")
  .min(8, "رقم الهاتف غير صالح")
  .max(20, "رقم الهاتف غير صالح")
  .regex(/^[+0-9\s-]+$/, "رقم الهاتف غير صالح");

export const uuidSchema = z
  .string()
  .trim()
  .regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i, "معرّف غير صالح");

export const publicIdSchema = z
  .string()
  .trim()
  .regex(/^[a-f0-9]{48}$/, "رابط غير صالح");

export const bootstrapTokenSchema = z
  .string()
  .trim()
  .min(24, "رمز التهيئة غير صالح")
  .max(200, "رمز التهيئة غير صالح");

export const registerSchema = z.object({
  storeName: z.string().trim().min(2, "اسم المتجر مطلوب").max(80),
  ownerName: z.string().trim().min(2, "اسمك مطلوب").max(80),
  phone,
  email: signupEmail,
  password,
});

export const loginSchema = z.object({ email, password: z.string().min(1, "كلمة السر مطلوبة") });

export const forgotPasswordSchema = z.object({ email });

export const updatePasswordSchema = z.object({ password });

export const resetCodeSchema = z.object({
  email,
  code: z.string().trim().regex(/^\d{6}$/, "اكتب الكود المكوّن من 6 أرقام"),
});

export const newPasswordSchema = z
  .object({ password, confirm: z.string().max(200) })
  .refine((v) => v.password === v.confirm, { message: "كلمتا السر غير متطابقتين", path: ["confirm"] });

export const sellerSettingsSchema = z.object({
  storeName: z.string().trim().min(2, "اسم المتجر مطلوب").max(80),
  ownerName: z.string().trim().min(2, "اسمك مطلوب").max(80),
  phone,
  whatsapp: z.string().trim().max(20).optional().or(z.literal("")),
  currency: z.enum(["EGP", "SAR", "AED", "USD"]),
  showContactOnTracking: z.boolean().default(false),
});

export const orderItemSchema = z.object({
  name: z.string().trim().min(1, "اسم الصنف مطلوب").max(120),
  quantity: z.number({ message: "الكمية رقم" }).int("الكمية رقم صحيح").min(1, "الكمية 1 على الأقل").max(MAX_ITEM_QUANTITY, `الكمية لا تزيد عن ${MAX_ITEM_QUANTITY}`),
  price: z
    .number({ message: "السعر رقم" })
    .min(0, "السعر لا يكون سالبًا")
    .max(MAX_ITEM_PRICE, "السعر كبير جدًا")
    .refine((value) => toCents(value) !== null, "السعر بحد أقصى رقمين بعد العلامة العشرية"),
});

export const orderInputSchema = z.object({
  customerName: z.string().trim().min(2, "اسم العميل مطلوب").max(80),
  customerPhone: phone,
  customerAddress: z.string().trim().max(300).optional().or(z.literal("")),
  channel: z.enum(["whatsapp", "facebook", "instagram", "other"]),
  notes: z.string().trim().max(500).optional().or(z.literal("")),
  paymentMethod: z.enum(["cash", "instapay", "vodafone_cash", "other"]),
  paymentStatus: z.enum(["unpaid", "partial", "paid", "refunded"]),
  deliveryStatus: z.enum(["pending", "out_for_delivery", "delivered", "failed"]),
  items: z
    .array(orderItemSchema)
    .min(1, "أضف صنف واحد على الأقل")
    .max(MAX_FORM_ITEMS, `الحد الأقصى ${MAX_FORM_ITEMS} صنف`),
}).superRefine((order, ctx) => {
  const cents = orderTotalCents(order.items);
  if (cents !== null && cents > MAX_ORDER_TOTAL * 100) {
    ctx.addIssue({ code: "custom", path: ["items"], message: "إجمالي الطلب كبير جدًا" });
  }
});

export const orderUpdateSchema = z.object({
  status: z
    .enum(["new", "confirmed", "preparing", "shipped", "delivered", "cancelled", "returned"])
    .optional(),
  paymentStatus: z.enum(["unpaid", "partial", "paid", "refunded"]).optional(),
  deliveryStatus: z.enum(["pending", "out_for_delivery", "delivered", "failed"]).optional(),
  notes: z.string().trim().max(500).optional(),
});

export const platformSettingsSchema = z.object({
  platformName: z.string().trim().min(2).max(60),
  freePlanMonthlyOrders: z.coerce
    .number()
    .int("لازم رقم صحيح")
    .min(FREE_PLAN_MIN, `الحد الأدنى ${FREE_PLAN_MIN}`)
    .max(FREE_PLAN_MAX, `الحد الأقصى ${FREE_PLAN_MAX}`),
  supportWhatsapp: z.string().trim().max(20),
  maintenanceMode: z.boolean(),
  supportAgentName: z.string().trim().max(30, "الاسم لحد 30 حرف").optional(),
  supportWelcome: z.string().trim().max(300, "الترحيب لحد 300 حرف").optional(),
});

export const sellerStatusSchema = z.object({ status: z.enum(["active", "suspended"]) });

export type RegisterInput = z.infer<typeof registerSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
export type SellerSettingsInput = z.infer<typeof sellerSettingsSchema>;
export type OrderFormInput = z.infer<typeof orderInputSchema>;
export type PlatformSettingsInput = z.infer<typeof platformSettingsSchema>;

export function fieldErrors(error: z.ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path.join(".") || "form";
    if (!out[key]) out[key] = issue.message;
  }
  return out;
}


export const customerRegisterSchema = z.object({
  name: z.string().trim().min(2, "اسمك مطلوب").max(80),
  phone,
  email: signupEmail,
  password,
});

export const productSchema = z.object({
  id: uuidSchema.optional(),
  name: z.string().trim().min(1, "اسم المنتج مطلوب").max(120, "اسم المنتج طويل"),
  price: z
    .number({ message: "السعر غير صالح" })
    .min(0, "السعر غير صالح")
    .max(MAX_ITEM_PRICE, "السعر كبير جدًا")
    .refine((value) => toCents(value) !== null, "السعر بحد أقصى رقمين بعد العلامة العشرية"),
  cost: z.number().min(0, "التكلفة غير صالحة").max(MAX_ITEM_PRICE, "التكلفة كبيرة جدًا").optional(),
  active: z.boolean(),
});

export const RESERVED_SLUGS = ["admin", "api", "app", "dashboard", "login", "register", "account", "track", "s", "www", "support", "orderly", "static", "assets"];

export const storeSettingsSchema = z.object({
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/, "الرابط 3 إلى 40 حرف إنجليزي صغير أو رقم أو شرطة")
    .refine((value) => !RESERVED_SLUGS.includes(value), "الرابط ده محجوز، اختار غيره"),
  open: z.boolean(),
});

export const storeSlugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/, "رابط المتجر غير صالح")
  .refine((value) => !RESERVED_SLUGS.includes(value), "رابط المتجر غير صالح");

export const storeOrderSchema = z.object({
  customerName: z.string().trim().min(2, "الاسم مطلوب").max(80, "الاسم طويل"),
  customerPhone: phone,
  customerAddress: z.string().trim().min(5, "العنوان مطلوب").max(300, "العنوان طويل"),
  notes: z.string().trim().max(500, "الملاحظات طويلة").default(""),
  lines: z
    .array(
      z.object({
        productId: uuidSchema,
        quantity: z.number().int("الكمية غير صالحة").min(1, "الكمية غير صالحة").max(20, "أقصى كمية 20"),
      }),
    )
    .min(1, "اختار منتج واحد على الأقل")
    .max(20, "أقصى عدد أصناف 20"),
  governorate: z.string().max(40).optional(),
  couponCode: z.string().max(24).optional(),
  paymentMethod: z.enum(["cash", "instapay", "vodafone_cash", "paymob", "kashier", "fawry"]).optional(),
  website: z.string().max(200).optional(),
  idempotencyKey: z.string().regex(/^[A-Za-z0-9_-]{16,64}$/).optional(),
});
