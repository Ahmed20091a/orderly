// Explicit column lists shared by the order queries: every query names the fields
// mapOrder/mapItem actually read (db item 8). They live here, not in a "use server"
// module, because those may only export async functions.
export const ORDER_COLS =
  "id,public_id,customer_name,customer_phone,customer_address,channel,notes,status,payment_status,payment_method,delivery_status,review_status,source,governorate,shipping_fee,discount,coupon_code,total,created_at,updated_at";
export const ITEM_COLS = "id,order_id,name,quantity,price,position";
