export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

type OrderStatus = "new" | "confirmed" | "preparing" | "shipped" | "delivered" | "cancelled" | "returned";
type PaymentStatus = "unpaid" | "partial" | "paid" | "refunded";
type PaymentMethod = "cash" | "instapay" | "vodafone_cash" | "other";
type DeliveryStatus = "pending" | "out_for_delivery" | "delivered" | "failed";
type Channel = "whatsapp" | "facebook" | "instagram" | "other";

export interface Database {
  public: {
    Tables: {
      sellers: {
        Row: {
          id: string;
          email: string;
          store_name: string;
          owner_name: string;
          phone: string;
          whatsapp: string;
          currency: string;
          show_contact_on_tracking: boolean;
          store_slug: string | null;
          store_open: boolean;
          status: "active" | "pending" | "suspended";
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id: string;
          email: string;
          store_name: string;
          owner_name?: string;
          phone?: string;
          whatsapp?: string;
          currency?: string;
          show_contact_on_tracking?: boolean;
          status?: "active" | "pending" | "suspended";
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          store_name?: string;
          owner_name?: string;
          phone?: string;
          whatsapp?: string;
          currency?: string;
          show_contact_on_tracking?: boolean;
          status?: "active" | "pending" | "suspended";
          updated_at?: string;
        };
        Relationships: [];
      };
      orders: {
        Row: {
          id: string;
          seller_id: string;
          public_id: string;
          customer_name: string;
          customer_phone: string;
          customer_address: string | null;
          channel: Channel;
          notes: string | null;
          status: OrderStatus;
          payment_status: PaymentStatus;
          payment_method: PaymentMethod;
          delivery_status: DeliveryStatus;
          review_status: "pending" | "accepted" | "rejected";
          source: "manual" | "storefront";
          customer_user_id: string | null;
          governorate: string | null;
          shipping_fee: number;
          discount: number;
          coupon_code: string | null;
          total: number;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          seller_id: string;
          public_id?: string;
          customer_name: string;
          customer_phone: string;
          customer_address?: string | null;
          channel?: Channel;
          notes?: string | null;
          status?: OrderStatus;
          payment_status?: PaymentStatus;
          payment_method?: PaymentMethod;
          delivery_status?: DeliveryStatus;
          total?: number;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          customer_name?: string;
          customer_phone?: string;
          customer_address?: string | null;
          channel?: Channel;
          payment_method?: PaymentMethod;
          total?: number;
          status?: OrderStatus;
          payment_status?: PaymentStatus;
          delivery_status?: DeliveryStatus;
          notes?: string | null;
          updated_at?: string;
        };
        Relationships: [];
      };
      order_items: {
        Row: {
          id: string;
          order_id: string;
          name: string;
          quantity: number;
          price: number;
          position: number;
        };
        Insert: {
          id?: string;
          order_id: string;
          name: string;
          quantity: number;
          price: number;
          position?: number;
        };
        Update: {
          name?: string;
          quantity?: number;
          price?: number;
          position?: number;
        };
        Relationships: [];
      };
      order_refunds: {
        Row: {
          order_id: string;
          amount: number;
          method: "full" | "partial";
          state: "pending" | "completed" | "failed";
          reason: string | null;
          created_by: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          order_id: string;
          amount: number;
          method: "full" | "partial";
          state?: "pending" | "completed" | "failed";
          reason?: string | null;
          created_by?: string | null;
        };
        Update: {
          state?: "pending" | "completed" | "failed";
          reason?: string | null;
        };
        Relationships: [];
      };
      admins: {
        Row: { user_id: string; note: string | null; created_at: string };
        Insert: { user_id: string; note?: string | null; created_at?: string };
        Update: { note?: string | null };
        Relationships: [];
      };
      platform_settings: {
        Row: { key: string; value: Json; updated_at: string };
        Insert: { key: string; value: Json; updated_at?: string };
        Update: { value?: Json; updated_at?: string };
        Relationships: [];
      };
      platform_settings_public: {
        Row: { key: string; value: Json };
        Insert: { key: string; value: Json };
        Update: { value?: Json };
        Relationships: [];
      };
      audit_log: {
        Row: {
          id: number;
          action: string;
          actor_id: string | null;
          actor_email: string | null;
          target_type: string | null;
          target_id: string | null;
          details: Json | null;
          created_at: string;
        };
        Insert: {
          action: string;
          actor_id?: string | null;
          actor_email?: string | null;
          target_type?: string | null;
          target_id?: string | null;
          details?: Json | null;
          created_at?: string;
        };
        Update: never;
        Relationships: [];
      };
      customers: {
        Row: { id: string; name: string; phone: string; created_at: string };
        Insert: { id: string; name: string; phone: string };
        Update: { name?: string; phone?: string };
        Relationships: [];
      };
      products: {
        Row: { id: string; seller_id: string; name: string; price: number; active: boolean; created_at: string };
        Insert: { id?: string; seller_id: string; name: string; price: number; active?: boolean };
        Update: { name?: string; price?: number; active?: boolean };
        Relationships: [];
      };
      store_configs: {
        Row: { seller_id: string; config: Json; updated_at: string };
        Insert: { seller_id: string; config: Json };
        Update: { config?: Json };
        Relationships: [];
      };
      leads: {
        Row: { id: string; seller_id: string; name: string; phone: string; phone_key: string; items_count: number; total: number; created_at: string };
        Insert: { seller_id: string; name: string; phone: string; phone_key: string; items_count: number; total: number };
        Update: Record<string, never>;
        Relationships: [];
      };
      seller_sources: {
        Row: { seller_id: string; platform: string; step: number; skipped: boolean; done: boolean; created_at: string; updated_at: string };
        Insert: Record<string, never>;
        Update: Record<string, never>;
        Relationships: [];
      };
      platform_requests: {
        Row: { id: string; seller_id: string; name: string; created_at: string };
        Insert: Record<string, never>;
        Update: Record<string, never>;
        Relationships: [];
      };
    };
    Views: { [_ in never]: never };
    Functions: {
      admin_set_seller_status: { Args: { p_seller_id: string; p_status: string }; Returns: undefined };
      admin_update_settings: { Args: { p_settings: Json }; Returns: undefined };
      admin_access: { Args: Record<string, never>; Returns: Json };
      session_bundle: { Args: Record<string, never>; Returns: Json };
      admin_stats: { Args: Record<string, never>; Returns: Json };
      admin_get_settings: { Args: Record<string, never>; Returns: Json };
      admin_list_sellers: {
        Args: Record<string, never>;
        Returns: {
          id: string;
          store_name: string;
          owner_name: string;
          email: string;
          phone: string;
          status: "active" | "pending" | "suspended";
          created_at: string;
          orders_count: number;
          last_order_at: string | null;
        }[];
      };
      admin_audit_log: {
        Args: { p_limit?: number };
        Returns: {
          id: number;
          action: string;
          actor_email: string | null;
          target_type: string | null;
          target_id: string | null;
          details: Json | null;
          created_at: string;
        }[];
      };
      consume_rate_limit: {
        Args: { p_scope: string; p_identity_hash: string; p_limit: number; p_window_seconds: number };
        Returns: { allowed: boolean; retry_after_seconds: number }[];
      };
      get_public_order: { Args: { p_public_id: string }; Returns: Json | null };
      create_order: { Args: { p_order: Json; p_items: Json }; Returns: string };
      update_order_details: { Args: { p_order_id: string; p_order: Json; p_items: Json }; Returns: string };
      claim_first_admin: { Args: { p_user_id: string }; Returns: boolean };
      save_source_step: { Args: { p_platform: string; p_step: number; p_skipped: boolean; p_done: boolean }; Returns: undefined };
      request_platform: { Args: { p_name: string }; Returns: string };
      set_store: { Args: { p_slug: string; p_open: boolean }; Returns: undefined };
      review_order: { Args: { p_order_id: string; p_decision: string }; Returns: string };
      get_public_store: { Args: { p_slug: string }; Returns: Json | null };
      submit_store_order: { Args: { p_slug: string; p_customer: Json; p_lines: Json; p_user: string | null; p_pricing?: Json | null; p_idem?: string | null }; Returns: string };
      anonymize_customer: { Args: { p_user: string }; Returns: number };
      get_quote_data: { Args: { p_slug: string }; Returns: Json | null };
      capture_lead: { Args: { p_slug: string; p_name: string; p_phone: string; p_lines: Json }; Returns: undefined };
      help_open_ticket: {
        Args: { p_name: string; p_phone: string; p_topic: string; p_body: string; p_user?: string | null; p_seller?: string | null };
        Returns: Json | null;
      };
      help_ticket_thread: { Args: { p_ticket: string; p_claim: string }; Returns: Json | null };
      help_add_message: { Args: { p_ticket: string; p_claim: string; p_body: string }; Returns: Json | null };
      help_list_tickets: { Args: { p_limit?: number }; Returns: Json };
      help_admin_delete: { Args: { p_ticket: string }; Returns: Json };
      help_admin_reply: { Args: { p_ticket: string; p_body: string; p_label?: string | null; p_author?: string | null }; Returns: Json };
      submit_feedback_v2: { Args: { p_body: string; p_rating: number | null; p_kind: string; p_name: string; p_store_slug: string }; Returns: { id: string; rating_token: string }[] };
      rate_feedback: { Args: { p_id: string; p_rating: number; p_token: string }; Returns: boolean };
      store_reviews: { Args: { p_slug: string }; Returns: { id: string; created_at: string; body: string; rating: number | null; name: string }[] };
      admin_list_feedback: { Args: Record<string, never>; Returns: Json };
      admin_set_feedback_state: { Args: { p_id: string; p_action: string }; Returns: undefined };
      help_admin_note: { Args: { p_ticket: string; p_body: string }; Returns: Json };
      help_admin_mark_read: { Args: { p_ticket: string }; Returns: Json };
      help_admin_set_status: { Args: { p_ticket: string; p_status: string }; Returns: Json };
      admin_lookup_order: { Args: { p_code: string }; Returns: Json };
      admin_create_replacement: { Args: { p_code: string; p_reason: string }; Returns: Json };
      help_admin_end: { Args: { p_ticket: string; p_text: string }; Returns: Json };
      help_close_ticket: { Args: { p_ticket: string; p_claim: string }; Returns: Json };
      help_visitor_delete: { Args: { p_ticket: string; p_claim: string }; Returns: Json };
      help_sweep: { Args: Record<string, never>; Returns: Json };
      google_new_nonce: { Args: { p_nonce: string; p_ttl_seconds: number }; Returns: undefined };
      google_use_nonce: { Args: { p_nonce: string; p_user?: string | null }; Returns: boolean };
      prepare_gateway_checkout: { Args: { p_public_id: string; p_gateway: string }; Returns: Json };
      daily_digest: { Args: Record<string, never>; Returns: Json };
      list_open_stores: { Args: { p_limit?: number }; Returns: Json };
      unconfirmed_user_by_email: { Args: { p_email: string }; Returns: string | null };
      account_exists_by_email: { Args: { p_email: string }; Returns: boolean };
      purge_platform_requests: { Args: Record<string, never>; Returns: number };
      purge_platform_events: { Args: Record<string, never>; Returns: number };
      get_platform_connection: { Args: { p_token: string; p_platform: string }; Returns: Json | null };
      ingest_platform_order: { Args: { p_token: string; p_platform: string; p_external_id: string; p_customer: Json; p_items: Json; p_shipping: number; p_discount: number }; Returns: string };
      save_platform_connection: { Args: { p_seller: string; p_platform: string; p_token: string; p_sealed: string }; Returns: undefined };
      list_platform_connections: { Args: Record<string, never>; Returns: { platform: string; token: string; enabled: boolean; last_event_at: string | null }[] };
      list_platform_pull: { Args: Record<string, never>; Returns: { platform: string; host: string; last_sync_at: string | null; last_status: string | null }[] };
      save_platform_pull: { Args: { p_seller: string; p_platform: string; p_host: string; p_sealed: string }; Returns: undefined };
      get_platform_pull: { Args: { p_seller: string; p_platform: string }; Returns: Json | null };
      advance_platform_pull_cursor: { Args: { p_seller: string; p_platform: string; p_id: string }; Returns: undefined };
      finish_platform_pull: { Args: { p_seller: string; p_platform: string; p_status: string; p_since: string | null; p_since_id?: string | null }; Returns: undefined };
      list_due_platform_pulls: { Args: Record<string, never>; Returns: { seller_id: string; platform: string }[] };
      remove_platform_connection: { Args: { p_platform: string }; Returns: undefined };
      set_google_rotation: { Args: { p_user: string; p_pending: boolean }; Returns: boolean };
      claim_google_rotation: { Args: { p_user: string }; Returns: string | null };
      finish_google_rotation: { Args: { p_user: string; p_token: string }; Returns: boolean };
      admin_save_push_subscription: { Args: { p_endpoint: string; p_p256dh: string; p_auth: string }; Returns: undefined };
      admin_drop_push_subscription: { Args: { p_endpoint: string }; Returns: undefined };
      list_push_subscriptions: { Args: Record<string, never>; Returns: { endpoint: string; p256dh: string; auth: string }[] };
      drop_push_subscription: { Args: { p_endpoint: string }; Returns: undefined };
      google_rotation_pending: { Args: { p_user: string }; Returns: boolean };
      list_pending_google_rotations: { Args: { p_older_than_minutes: number }; Returns: { user_id: string }[] };
      google_account_state: { Args: { p_user: string }; Returns: string };
      complete_google_profile: { Args: { p_user: string; p_type: string; p_name: string; p_phone: string }; Returns: string };
      confirmed_user_by_email: { Args: { p_email: string }; Returns: string | null };
      issue_reset_code: { Args: { p_user: string; p_hash: string }; Returns: string };
      check_reset_code: { Args: { p_user: string; p_hash: string }; Returns: string };
      revoke_user_sessions: { Args: { p_user: string }; Returns: number };
      audit_google_rotation_failed: { Args: { p_user: string; p_reason?: string }; Returns: undefined };
      record_gateway_payment: { Args: { p_seller: string; p_gateway: string; p_ref_prefix: string; p_txn: string; p_amount_cents: number; p_success: boolean; p_paymob_order?: string | null; p_integration?: string | null; p_currency?: string | null }; Returns: string };
      record_payment_exception_attempt: { Args: { p_txn: string; p_sent: boolean }; Returns: undefined };
      record_csp_report: { Args: { p_directive: string; p_blocked_uri: string; p_document_url: string; p_disposition: string; p_identity_hash: string }; Returns: boolean };
      audit_auth_signin: { Args: { p_outcome: string; p_identity_hash: string }; Returns: boolean };
      mark_payment_exception_alert: { Args: { p_id: string; p_email: boolean; p_push: boolean }; Returns: boolean };
      admin_totp_enrolled: { Args: Record<string, never>; Returns: boolean };
      list_pending_payment_exceptions: { Args: { p_limit?: number }; Returns: { outcome: string; amount_cents: number; provider_txn: string | null; attempts: number }[] };
      claim_failed_payment_exceptions: { Args: { p_limit?: number }; Returns: { id: string; outcome: string; amount_cents: number; provider_txn: string | null; attempts: number }[] };
      prepare_signup_email: { Args: { p_email: string }; Returns: string };
      list_open_products: { Args: { p_q?: string | null; p_limit?: number }; Returns: Json };
      issue_signup_code: { Args: { p_user: string; p_hash: string }; Returns: string };
      check_signup_code: { Args: { p_user: string; p_hash: string }; Returns: string };
      get_gateway_for_webhook: { Args: { p_seller: string; p_gateway: string }; Returns: Json | null };
      gateway_sealed_for: { Args: { p_seller: string; p_gateway: string }; Returns: string };
      set_gateway_enabled_verified: { Args: { p_seller: string; p_gateway: string; p_enabled: boolean; p_sealed_sha256: string | null }; Returns: undefined };
      record_gateway_intention: { Args: { p_public_id: string; p_paymob_order: string }; Returns: boolean };
      admin_issue_email_code: { Args: { p_hash: string }; Returns: string };
      admin_record_totp_signin: { Args: Record<string, never>; Returns: string };
      admin_verify_email_code: { Args: { p_hash: string }; Returns: string };
      customer_orders: { Args: Record<string, never>; Returns: Json };
    };
    Enums: { [_ in never]: never };
    CompositeTypes: { [_ in never]: never };
  };
}
