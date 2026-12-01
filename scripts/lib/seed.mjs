import { IDS } from "./pg-harness.mjs";

/** Seeds two sellers, an admin and a plain user. Signup trigger creates seller rows. */
export async function seed(owner) {
  await owner.query(`
    insert into auth.users (id, email, raw_user_meta_data) values
      ('${IDS.A}', 'a@shop.test', '{"store_name":"متجر أ","owner_name":"أحمد","phone":"01000000001"}'),
      ('${IDS.B}', 'b@shop.test', '{"store_name":"متجر ب","owner_name":"منى","phone":"01000000002"}'),
      ('${IDS.ADMIN}', 'admin@shop.test', '{"store_name":"إدارة"}'),
      ('${IDS.NOADMIN}', 'plain@shop.test', '{"store_name":"عادي"}');
    insert into public.admins (user_id, note) values ('${IDS.ADMIN}', 'seed');
    insert into public.platform_settings (key, value) values ('platform',
      '{"platformName":"Orderly","freePlanMonthlyOrders":50,"supportWhatsapp":"","maintenanceMode":false}')
      on conflict (key) do update set value = excluded.value;
  `);
}

/** Gives a seeded seller a configured, enabled paymob gateway row bound to an integration id.
 *  Payment-path suites call this per test database: record_gateway_payment requires the row
 *  and validates the callback's integration id against fields.integrationId. */
export async function seedGateway(owner, sellerId, integrationId = "seed-int") {
  await owner.query(
    "insert into public.seller_gateways (seller_id, gateway, enabled, mode, fields, sealed) values ($1,'paymob',true,'test',jsonb_build_object('integrationId',$2::text),'seed-placeholder-sealed-value-00000001')",
    [sellerId, integrationId]);
}
