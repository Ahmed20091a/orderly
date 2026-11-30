import { chromium } from "playwright";
const BASE = process.env.BASE || "http://localhost:3111";
const OUT = process.env.OUT || "/downloads";
const b = await chromium.launch({ executablePath: process.env.CHROME || "/usr/bin/google-chrome", headless: true, args: ["--no-sandbox"] });
const ok = (name, cond) => console.log(cond ? "PASS" : "FAIL", "|", name);
const SECRET = "sk_test_ZZ_not_a_real_key_123";
async function ctxPage(theme) {
  const ctx = await b.newContext({ viewport: { width: 1280, height: 900 }, locale: "ar-EG" });
  if (theme === "dark") await ctx.addCookies([{ name: "orderly-theme", value: "dark", url: BASE }]);
  return ctx.newPage();
}
const sellerLogin = async (p) => {
  await p.goto(BASE + "/login"); await p.waitForSelector("form");
  await p.getByLabel("البريد الإلكتروني").fill("demo@orderly.app");
  await p.getByLabel("كلمة السر").fill("demo1234");
  await p.getByRole("button", { name: "دخول" }).last().click();
  await p.waitForURL("**/dashboard");
};
for (const theme of ["dark", "light"]) {
  const p = await ctxPage(theme);
  await sellerLogin(p);
  await p.goto(BASE + "/dashboard/gateways"); await p.waitForSelector("text=بوابات الدفع");
  if (theme === "dark") {
    // The real sealing route needs a Supabase session, which the demo store does not have. The browser test answers that one
    // request itself (public fields echoed, secrets dropped, an opaque sealed value) and checks the page never keeps the secrets.
    // Real sealing is covered by the unit tests and the live checks.
    await p.route("**/api/gateways/seal", async (route) => {
      const body = JSON.parse(route.request().postData() ?? "{}");
      const pub = Object.fromEntries(Object.entries(body.fields ?? {}).filter(([k]) => !/secret/i.test(k)));
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ sealed: "sealed-by-test-route-0123456789", fields: pub }) });
    });
    await p.locator("#paymob-publicKey").fill("egy_pk_test_abcdefghij");
    await p.locator("#paymob-integrationId").fill("123456");
    await p.locator("#paymob-secretKey").fill(SECRET);
    await p.locator("#paymob-hmacSecret").fill("ABCDEFGH12345678abcdefgh");
    await p.getByRole("button", { name: "حفظ البيانات" }).first().click();
    await p.waitForSelector("text=المفاتيح محفوظة");
    ok("paymob saved", true);
    const stored = await p.evaluate(() => JSON.stringify(localStorage));
    ok("secret key is not in browser storage", !stored.includes(SECRET));
    const field = await p.locator("#paymob-secretKey").inputValue();
    ok("secret field is empty after save", field === "");
    await p.getByRole("button", { name: "تفعيل في المتجر" }).first().click();
    await p.waitForSelector("text=مفعّلة");
    ok("paymob enabled", true);
    const others = await p.getByText("متوقفة", { exact: true }).count();
    // only Paymob is offered now (AVAILABLE_GATEWAY_IDS); no other gateway card may appear
    ok("only Paymob is offered, no other gateway card", others === 0 && (await p.getByText("Kashier").count()) === 0 && (await p.getByText("Fawry").count()) === 0);
  }
  await p.screenshot({ path: `${OUT}/orderly-gateways-${theme}.png`, fullPage: true });
  if (theme === "dark") {
    const s = await ctxPage("dark");
    // same browser storage is needed: reuse the context
    await p.goto(BASE + "/s/noor-store"); await p.waitForSelector("form");
    ok("store lists Paymob only", (await p.getByRole("radio", { name: /Paymob/ }).count()) === 1 && (await p.getByRole("radio", { name: /Kashier/ }).count()) === 0);
    await p.getByRole("button", { name: "زيادة" }).nth(0).click();
    await p.getByLabel("المحافظة").selectOption("القاهرة");
    await p.getByLabel("الاسم").fill("منى أحمد");
    await p.getByLabel("رقم الموبايل").fill("01011112222");
    await p.getByLabel("العنوان").fill("شارع النصر 5");
    await p.getByRole("radio", { name: /Paymob/ }).click();
    await p.getByRole("button", { name: "ابعت الطلب" }).click();
    await p.waitForSelector("text=وصل طلبك للمتجر", { timeout: 20000 });
    const body = await p.locator("body").innerText();
    ok("fake keys: gateway refuses, order still saved with a clear note", body.includes("الدفع الإلكتروني مش شغال"));
    await p.screenshot({ path: `${OUT}/orderly-gateway-checkout-fail.png` });
    // replacement
    const code = await p.evaluate(() => {
      const st = JSON.parse(localStorage.getItem("orderly.demo.v1"));
      return st.orders.find((o) => (o.reviewStatus ?? "accepted") === "accepted" && o.source !== "replacement").publicId;
    });
    await p.goto(BASE + "/admin/login"); await p.waitForSelector("form");
    await p.locator("#email").fill("admin@orderly.app");
    await p.locator("#password").fill("admin1234");
    await p.locator("form button[type=submit]").click();
    await p.waitForURL("**/admin");
    await p.goto(BASE + "/admin/replacements"); await p.waitForSelector("text=طلبات بديلة مجانية");
    await p.locator("#code").fill(code.slice(0, 8));
    await p.getByRole("button", { name: "بحث" }).click();
    await p.waitForSelector("text=إنشاء طلب بديل مجاني");
    await p.locator("#reason").selectOption("wrong_tracking");
    await p.screenshot({ path: `${OUT}/orderly-replacement-dark.png` });
    await p.getByRole("button", { name: "إنشاء طلب بديل مجاني" }).click();
    await p.waitForSelector("text=تم إنشاء البديل");
    ok("replacement created", true);
    await p.locator("#code").fill(code.slice(0, 8));
    await p.getByRole("button", { name: "بحث" }).click();
    await p.waitForSelector("text=له بديل بالفعل");
    ok("second replacement blocked", true);
    await p.goto(BASE + "/admin/audit"); await p.waitForSelector("text=إنشاء طلب بديل مجاني");
    ok("replacement is in the audit log", true);
    const st = await p.evaluate(() => JSON.parse(localStorage.getItem("orderly.demo.v1")).orders.find((o) => o.source === "replacement"));
    ok("replacement total is 0 and linked", st && st.total === 0 && st.replacesCode === code.slice(0, 8));
    await s.context().close();
  }
  await p.context().close();
}
await b.close();
