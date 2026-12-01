-- Wave P2b: Customer Loyalty Ledger (append-only), Multi-Address Book, Wishlists & Synced Carts.
-- Additive & idempotent. Apply after 202611180001_auth_ratelimit_customers.sql and 202611180002_orders_fulfillment.sql.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

DO $preflight$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'nari_catalog_runtime')
    OR to_regclass('nari_identity.customer_profiles') IS NULL
    OR to_regclass('nari_orders.orders') IS NULL THEN
    RAISE EXCEPTION 'Reviewed runtime role, customer_profiles, and orders schemas are required before applying Wave P2b loyalty migration';
  END IF;
END;
$preflight$;

-- 1. Multi-Address Book: nari_identity.customer_addresses
CREATE TABLE IF NOT EXISTS nari_identity.customer_addresses (
  id text PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  label text NOT NULL DEFAULT 'Nhà riêng',
  recipient_name text NOT NULL CHECK (btrim(recipient_name) <> ''),
  recipient_phone text NOT NULL CHECK (recipient_phone ~ '^0[0-9]{9}$'),
  province text NOT NULL DEFAULT '',
  district text NOT NULL DEFAULT '',
  ward text NOT NULL DEFAULT '',
  street_address text NOT NULL CHECK (btrim(street_address) <> ''),
  is_default boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE INDEX IF NOT EXISTS customer_addresses_user_default_updated_idx
  ON nari_identity.customer_addresses (user_id, is_default DESC, updated_at DESC);

CREATE UNIQUE INDEX IF NOT EXISTS customer_addresses_one_default_per_user_idx
  ON nari_identity.customer_addresses (user_id)
  WHERE is_default;

-- 2. Customer Wishlists: nari_identity.customer_wishlists
CREATE TABLE IF NOT EXISTS nari_identity.customer_wishlists (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  product_slug text NOT NULL CHECK (btrim(product_slug) <> ''),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (user_id, product_slug)
);

-- 3. Append-Only Loyalty Ledger: nari_identity.loyalty_ledger
CREATE TABLE IF NOT EXISTS nari_identity.loyalty_ledger (
  id text PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  order_id text REFERENCES nari_orders.orders(id) ON DELETE SET NULL,
  delta_points bigint NOT NULL CHECK (delta_points <> 0),
  balance_after bigint NOT NULL CHECK (balance_after >= 0),
  reason text NOT NULL CHECK (btrim(reason) <> ''),
  idempotency_key text UNIQUE NOT NULL CHECK (btrim(idempotency_key) <> ''),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE INDEX IF NOT EXISTS loyalty_ledger_user_created_idx
  ON nari_identity.loyalty_ledger (user_id, created_at DESC);

-- 4. Server-Synced Customer Carts: nari_identity.customer_carts
CREATE TABLE IF NOT EXISTS nari_identity.customer_carts (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  product_slug text NOT NULL CHECK (btrim(product_slug) <> ''),
  quantity integer NOT NULL CHECK (quantity BETWEEN 1 AND 99),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (user_id, product_slug)
);

-- 5. Enable Row Level Security and enforce least-privilege grants
ALTER TABLE nari_identity.customer_addresses ENABLE ROW LEVEL SECURITY;
ALTER TABLE nari_identity.customer_wishlists ENABLE ROW LEVEL SECURITY;
ALTER TABLE nari_identity.loyalty_ledger ENABLE ROW LEVEL SECURITY;
ALTER TABLE nari_identity.customer_carts ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE nari_identity.customer_addresses FROM PUBLIC;
REVOKE ALL ON TABLE nari_identity.customer_wishlists FROM PUBLIC;
REVOKE ALL ON TABLE nari_identity.loyalty_ledger FROM PUBLIC;
REVOKE ALL ON TABLE nari_identity.customer_carts FROM PUBLIC;

DO $revoke_portal_tables$
DECLARE
  api_role text;
  tbl text;
BEGIN
  FOREACH api_role IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = api_role) THEN
      FOREACH tbl IN ARRAY ARRAY['customer_addresses', 'customer_wishlists', 'loyalty_ledger', 'customer_carts'] LOOP
        EXECUTE format('REVOKE ALL ON TABLE nari_identity.%I FROM %I', tbl, api_role);
      END LOOP;
    END IF;
  END LOOP;
END;
$revoke_portal_tables$;

-- Runtime grants: full CRUD on customer_addresses, customer_wishlists, customer_carts;
-- STRICTLY append-only (SELECT, INSERT ONLY — NO UPDATE/DELETE) on loyalty_ledger.
REVOKE ALL ON TABLE nari_identity.loyalty_ledger FROM nari_catalog_runtime;
GRANT SELECT, INSERT, UPDATE, DELETE ON nari_identity.customer_addresses TO nari_catalog_runtime;
GRANT SELECT, INSERT, UPDATE, DELETE ON nari_identity.customer_wishlists TO nari_catalog_runtime;
GRANT SELECT, INSERT, UPDATE, DELETE ON nari_identity.customer_carts TO nari_catalog_runtime;
GRANT SELECT, INSERT ON nari_identity.loyalty_ledger TO nari_catalog_runtime;

-- 6. Idempotent RLS Policies for nari_catalog_runtime
DO $portal_rls_policies$
DECLARE
  tbl text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY['customer_addresses', 'customer_wishlists', 'customer_carts'] LOOP
    IF NOT EXISTS (
      SELECT 1 FROM pg_policies
      WHERE schemaname = 'nari_identity' AND tablename = tbl AND policyname = tbl || '_runtime_select'
    ) THEN
      EXECUTE format(
        'CREATE POLICY %I ON nari_identity.%I FOR SELECT TO nari_catalog_runtime USING (current_user <> ''anon'' AND current_user <> ''authenticated'')',
        tbl || '_runtime_select', tbl
      );
    END IF;

    IF NOT EXISTS (
      SELECT 1 FROM pg_policies
      WHERE schemaname = 'nari_identity' AND tablename = tbl AND policyname = tbl || '_runtime_insert'
    ) THEN
      EXECUTE format(
        'CREATE POLICY %I ON nari_identity.%I FOR INSERT TO nari_catalog_runtime WITH CHECK (current_user <> ''anon'' AND current_user <> ''authenticated'')',
        tbl || '_runtime_insert', tbl
      );
    END IF;

    IF NOT EXISTS (
      SELECT 1 FROM pg_policies
      WHERE schemaname = 'nari_identity' AND tablename = tbl AND policyname = tbl || '_runtime_update'
    ) THEN
      EXECUTE format(
        'CREATE POLICY %I ON nari_identity.%I FOR UPDATE TO nari_catalog_runtime USING (current_user <> ''anon'' AND current_user <> ''authenticated'') WITH CHECK (current_user <> ''anon'' AND current_user <> ''authenticated'')',
        tbl || '_runtime_update', tbl
      );
    END IF;

    IF NOT EXISTS (
      SELECT 1 FROM pg_policies
      WHERE schemaname = 'nari_identity' AND tablename = tbl AND policyname = tbl || '_runtime_delete'
    ) THEN
      EXECUTE format(
        'CREATE POLICY %I ON nari_identity.%I FOR DELETE TO nari_catalog_runtime USING (current_user <> ''anon'' AND current_user <> ''authenticated'')',
        tbl || '_runtime_delete', tbl
      );
    END IF;
  END LOOP;

  -- loyalty_ledger: append-only policies (SELECT & INSERT ONLY)
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'nari_identity' AND tablename = 'loyalty_ledger' AND policyname = 'loyalty_ledger_runtime_select'
  ) THEN
    CREATE POLICY loyalty_ledger_runtime_select
      ON nari_identity.loyalty_ledger
      FOR SELECT TO nari_catalog_runtime
      USING (current_user <> 'anon' AND current_user <> 'authenticated');
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'nari_identity' AND tablename = 'loyalty_ledger' AND policyname = 'loyalty_ledger_runtime_insert'
  ) THEN
    CREATE POLICY loyalty_ledger_runtime_insert
      ON nari_identity.loyalty_ledger
      FOR INSERT TO nari_catalog_runtime
      WITH CHECK (current_user <> 'anon' AND current_user <> 'authenticated');
  END IF;
END;
$portal_rls_policies$;

COMMIT;
