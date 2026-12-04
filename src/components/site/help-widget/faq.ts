import type { TreeNode } from "./types";

export const CONTACT_ID = "contact-support";
export const CONTACT_NODE: TreeNode = { id: CONTACT_ID, label: "كلّم فريق الدعم", contact: true };

export const TREE: TreeNode[] = [
  {
    id: "orders",
    label: "الطلبات",
    children: [
      { id: "orders-new", label: "طلب جديد مش بيظهر", answer: "أي طلب جديد بيوصل للوحة الطلبات فورًا. لو وصلك إشعار ومش ظاهر، حدّث صفحة الطلبات وهيطلع." },
      { id: "orders-status", label: "عايز أغيّر حالة طلب", answer: "من صفحة الطلب تقدر تغيّر حالته (جديد، مؤكد، قيد التحضير، اتشحن، اتسلّم)، والعميل بيشوف التحديث لحظيًا من رابط التتبع." },
      { id: "orders-track", label: "رابط التتبع بتاع العميل", answer: "كل طلب ليه رابط تتبع بمعرّف عشوائي طويل. تلاقيه في صفحة الطلب، ابعته للعميل ويفتح من غير تسجيل ولا كلمة سر." },
    ],
  },
  {
    id: "store",
    label: "المتجر والمنتجات",
    children: [
      { id: "store-activate", label: "تفعيل صفحة المتجر", answer: "من صفحة المتجر فعّل صفحتك المجانية، اختار اسم الرابط، وانسخه وابعته لعملائك." },
      { id: "store-products", label: "إضافة منتجات", answer: "من صفحة المتجر تقدر تضيف منتجاتك بالاسم والسعر والصورة، وهتظهر على صفحة متجرك على طول." },
      { id: "store-slug", label: "تغيير رابط المتجر", answer: "اسم الرابط بيتغيّر من صفحة المتجر. الرابط القديم بيبطّل، فابعت الرابط الجديد لعملائك بعد التغيير." },
    ],
  },
  {
    id: "pay",
    label: "الدفع",
    children: [
      { id: "pay-methods", label: "طرق الدفع المتاحة", answer: "الدفع حاليًا يدوي: إنستاباي، فودافون كاش، أو كاش عند الاستلام، وبتسجّل حالة الدفع من صفحة الطلب." },
      { id: "pay-status", label: "تسجيل حالة الدفع", answer: "من صفحة الطلب سجّل حالة الدفع (لم يدفع، مدفوع جزئي، مدفوع بالكامل) عشان حساباتك تفضل مظبوطة." },
    ],
  },
  {
    id: "account",
    label: "مشكلة في الحساب",
    children: [
      { id: "account-password", label: "نسيت كلمة السر", answer: "من صفحة الدخول اضغط «نسيت كلمة السر» وهيوصلك كود من 6 أرقام على بريدك تكتبه وتعيّن بيه كلمة سر جديدة. لو مش لاقيه راجع الـ Spam." },
      {
        id: "account-login",
        label: "مش قادر أدخل حسابي",
        answer: "لو «نسيت كلمة السر» مش رادية أو المشكلة مستمرة، فريق الدعم هيساعدك يوصل لحسابك.",
        children: [CONTACT_NODE],
      },
    ],
  },
  {
    id: "other",
    label: "مشكلتي مش موجودة هنا",
    answer: "ماشي، دوس على «كلّم فريق الدعم» تحت، وهيردو عليك هنا في المحادثة.",
    children: [CONTACT_NODE],
  },
];

export const NODE_INDEX: Record<string, TreeNode> = {};
(function index(nodes: TreeNode[]) {
  for (const n of nodes) {
    NODE_INDEX[n.id] = n;
    if (n.children) index(n.children);
  }
})([...TREE, CONTACT_NODE]);

export const FAQ_LEAVES: TreeNode[] = Object.values(NODE_INDEX).filter((n) => n.answer);

// The bot answers free text itself before support is ever involved (owner decision
// 2026-12-01: no instant staff handoff - FAQ first, humans only on explicit request).
// Arabic matching folds hamza/alef forms, ta marbuta and yeh variants, drops diacritics
// and the definite article, so "الطلبات" and "طلب" compare equal.
export const normAr = (s: string): string =>
  s
    .toLowerCase()
    .replace(/[\u064B-\u0652\u0670\u0640]/g, "")
    .replace(/[\u0623\u0625\u0622\u0671]/g, "\u0627")
    .replace(/\u0629/g, "\u0647")
    .replace(/\u0649/g, "\u064A");
export const faqWords = (s: string): string[] =>
  normAr(s)
    .split(/[^\p{L}\p{N}]+/u)
    .map((w) => w.replace(/^\u0627\u0644/, ""))
    .filter((w) => w.length >= 3);

export function matchFaq(text: string): TreeNode | null {
  const q = new Set(faqWords(text));
  if (q.size === 0) return null;
  let best: TreeNode | null = null;
  let bestScore = 0;
  for (const n of FAQ_LEAVES) {
    const label = new Set(faqWords(n.label));
    const answer = new Set(faqWords(n.answer ?? ""));
    let score = 0;
    for (const w of q) {
      if (label.has(w)) score += 2;
      else if (answer.has(w)) score += 1;
    }
    if (score > bestScore) {
      bestScore = score;
      best = n;
    }
  }
  return bestScore >= 2 ? best : null;
}

// Typed phrases that count as the visitor explicitly asking for a human; they open the
// same intake as tapping "كلّم فريق الدعم". Anything else stays with the bot.
export const HUMAN_RE = /(اكلم|اتكلم|اتواصل|تواصل).*(حد|فريق|دعم|موظف|بشر|انسان)|(خدمه العملاء)|(حد من الدعم)|(دعم فني)/;
export const wantsHuman = (text: string): boolean => HUMAN_RE.test(normAr(text));
