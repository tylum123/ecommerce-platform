-- Wave P2A: Promotions, Vouchers, Voucher Redemptions, and Flash Sales.
-- Additive & idempotent. Preserves nari_catalog_runtime least-privilege RLS boundary.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

DO $preflight$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_roles
    WHERE rolname = 'nari_catalog_runtime'
      AND NOT rolsuper
      AND NOT rolbypassrls
      AND NOT rolcanlogin
  ) THEN
    RAISE EXCEPTION 'nari_catalog_runtime role must exist as NOLOGIN/NOSUPERUSER/NOBYPASSRLS before applying promotions migration';
  END IF;

  IF to_regclass('nari_orders.orders') IS NULL
     OR to_regclass('nari_catalog.products') IS NULL
     OR to_regclass('auth.users') IS NULL THEN
    RAISE EXCEPTION 'Core schemas (nari_orders.orders, nari_catalog.products, auth.users) are required before applying promotions migration';
  END IF;
END;
$preflight$;

-- 1. Vouchers table in nari_orders
CREATE TABLE IF NOT EXISTS nari_orders.vouchers (
  id text PRIMARY KEY,
  code text UNIQUE NOT NULL CHECK (code ~ '^[A-Z0-9_-]{3,32}$'),
  title text NOT NULL CHECK (btrim(title) <> ''),
  description text NOT NULL DEFAULT '',
  discount_type text NOT NULL CHECK (discount_type IN ('percent', 'fixed')),
  discount_value bigint NOT NULL CHECK (discount_value > 0 AND (discount_type <> 'percent' OR discount_value <= 100)),
  max_discount_amount bigint CHECK (max_discount_amount IS NULL OR max_discount_amount >= 0),
  min_order_amount bigint NOT NULL DEFAULT 0 CHECK (min_order_amount >= 0),
  usage_limit integer CHECK (usage_limit IS NULL OR usage_limit > 0),
  used_count integer NOT NULL DEFAULT 0 CHECK (used_count >= 0 AND (usage_limit IS NULL OR used_count <= usage_limit)),
  per_user_limit integer NOT NULL DEFAULT 1 CHECK (per_user_limit >= 1),
  starts_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  ends_at timestamptz CHECK (ends_at IS NULL OR ends_at > starts_at),
  is_active boolean NOT NULL DEFAULT true,
  is_public boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE INDEX IF NOT EXISTS vouchers_active_public_window_idx
  ON nari_orders.vouchers (is_active, is_public, starts_at, ends_at);

-- 2. Voucher redemptions ledger in nari_orders
CREATE TABLE IF NOT EXISTS nari_orders.voucher_redemptions (
  id text PRIMARY KEY,
  voucher_id text NOT NULL REFERENCES nari_orders.vouchers(id) ON DELETE RESTRICT,
  order_id text UNIQUE NOT NULL REFERENCES nari_orders.orders(id) ON DELETE CASCADE,
  user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  customer_phone text NOT NULL DEFAULT '',
  discount_amount bigint NOT NULL CHECK (discount_amount >= 0),
  status text NOT NULL DEFAULT 'redeemed' CHECK (status IN ('redeemed', 'released')),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  released_at timestamptz
);

CREATE INDEX IF NOT EXISTS voucher_redemptions_voucher_user_idx
  ON nari_orders.voucher_redemptions (voucher_id, user_id, status)
  WHERE user_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS voucher_redemptions_voucher_phone_idx
  ON nari_orders.voucher_redemptions (voucher_id, customer_phone, status)
  WHERE customer_phone <> '';

-- 3. Flash sales in nari_catalog
CREATE TABLE IF NOT EXISTS nari_catalog.flash_sales (
  id text PRIMARY KEY,
  slug text UNIQUE NOT NULL CHECK (btrim(slug) <> ''),
  title text NOT NULL CHECK (btrim(title) <> ''),
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK (ends_at > starts_at)
);

CREATE INDEX IF NOT EXISTS flash_sales_active_window_idx
  ON nari_catalog.flash_sales (is_active, starts_at, ends_at);

-- 4. Flash sale items in nari_catalog
CREATE TABLE IF NOT EXISTS nari_catalog.flash_sale_items (
  flash_sale_id text NOT NULL REFERENCES nari_catalog.flash_sales(id) ON DELETE CASCADE,
  product_id text NOT NULL REFERENCES nari_catalog.products(id) ON DELETE CASCADE,
  sale_price bigint NOT NULL CHECK (sale_price >= 0),
  stock_limit integer NOT NULL CHECK (stock_limit > 0),
  sold_count integer NOT NULL DEFAULT 0 CHECK (sold_count >= 0 AND sold_count <= stock_limit),
  PRIMARY KEY (flash_sale_id, product_id)
);

CREATE INDEX IF NOT EXISTS flash_sale_items_product_idx
  ON nari_catalog.flash_sale_items (product_id);

-- 5. Enable RLS & revoke privileges from PUBLIC / Supabase API roles
DO $rls_lockdown$
DECLARE
  api_role text;
  tbl record;
BEGIN
  FOR tbl IN
    SELECT * FROM (VALUES
      ('nari_orders', 'vouchers'),
      ('nari_orders', 'voucher_redemptions'),
      ('nari_catalog', 'flash_sales'),
      ('nari_catalog', 'flash_sale_items')
    ) AS t(schema_name, table_name)
  LOOP
    EXECUTE format('ALTER TABLE %I.%I ENABLE ROW LEVEL SECURITY', tbl.schema_name, tbl.table_name);
    EXECUTE format('REVOKE ALL ON TABLE %I.%I FROM PUBLIC', tbl.schema_name, tbl.table_name);

    FOREACH api_role IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = api_role) THEN
        EXECUTE format('REVOKE ALL ON TABLE %I.%I FROM %I', tbl.schema_name, tbl.table_name, api_role);
      END IF;
    END LOOP;
  END LOOP;
END;
$rls_lockdown$;

-- 6. Least-privilege runtime grants
GRANT SELECT, INSERT, UPDATE ON nari_orders.vouchers TO nari_catalog_runtime;
GRANT SELECT, INSERT, UPDATE ON nari_orders.voucher_redemptions TO nari_catalog_runtime;
GRANT SELECT, INSERT, UPDATE ON nari_catalog.flash_sales TO nari_catalog_runtime;
GRANT SELECT, INSERT, UPDATE, DELETE ON nari_catalog.flash_sale_items TO nari_catalog_runtime;

-- 7. Idempotent RLS policies for nari_catalog_runtime
DO $rls_policies$
BEGIN
  -- nari_orders.vouchers
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'nari_orders' AND tablename = 'vouchers' AND policyname = 'vouchers_runtime_select'
  ) THEN
    CREATE POLICY vouchers_runtime_select ON nari_orders.vouchers
      FOR SELECT TO nari_catalog_runtime
      USING (current_user <> 'anon' AND current_user <> 'authenticated');
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'nari_orders' AND tablename = 'vouchers' AND policyname = 'vouchers_runtime_insert'
  ) THEN
    CREATE POLICY vouchers_runtime_insert ON nari_orders.vouchers
      FOR INSERT TO nari_catalog_runtime
      WITH CHECK (current_user <> 'anon' AND current_user <> 'authenticated');
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'nari_orders' AND tablename = 'vouchers' AND policyname = 'vouchers_runtime_update'
  ) THEN
    CREATE POLICY vouchers_runtime_update ON nari_orders.vouchers
      FOR UPDATE TO nari_catalog_runtime
      USING (current_user <> 'anon' AND current_user <> 'authenticated')
      WITH CHECK (current_user <> 'anon' AND current_user <> 'authenticated');
  END IF;

  -- nari_orders.voucher_redemptions
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'nari_orders' AND tablename = 'voucher_redemptions' AND policyname = 'voucher_redemptions_runtime_select'
  ) THEN
    CREATE POLICY voucher_redemptions_runtime_select ON nari_orders.voucher_redemptions
      FOR SELECT TO nari_catalog_runtime
      USING (current_user <> 'anon' AND current_user <> 'authenticated');
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'nari_orders' AND tablename = 'voucher_redemptions' AND policyname = 'voucher_redemptions_runtime_insert'
  ) THEN
    CREATE POLICY voucher_redemptions_runtime_insert ON nari_orders.voucher_redemptions
      FOR INSERT TO nari_catalog_runtime
      WITH CHECK (current_user <> 'anon' AND current_user <> 'authenticated');
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'nari_orders' AND tablename = 'voucher_redemptions' AND policyname = 'voucher_redemptions_runtime_update'
  ) THEN
    CREATE POLICY voucher_redemptions_runtime_update ON nari_orders.voucher_redemptions
      FOR UPDATE TO nari_catalog_runtime
      USING (current_user <> 'anon' AND current_user <> 'authenticated')
      WITH CHECK (current_user <> 'anon' AND current_user <> 'authenticated');
  END IF;

  -- nari_catalog.flash_sales
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'nari_catalog' AND tablename = 'flash_sales' AND policyname = 'flash_sales_runtime_select'
  ) THEN
    CREATE POLICY flash_sales_runtime_select ON nari_catalog.flash_sales
      FOR SELECT TO nari_catalog_runtime
      USING (current_user <> 'anon' AND current_user <> 'authenticated');
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'nari_catalog' AND tablename = 'flash_sales' AND policyname = 'flash_sales_runtime_insert'
  ) THEN
    CREATE POLICY flash_sales_runtime_insert ON nari_catalog.flash_sales
      FOR INSERT TO nari_catalog_runtime
      WITH CHECK (current_user <> 'anon' AND current_user <> 'authenticated');
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'nari_catalog' AND tablename = 'flash_sales' AND policyname = 'flash_sales_runtime_update'
  ) THEN
    CREATE POLICY flash_sales_runtime_update ON nari_catalog.flash_sales
      FOR UPDATE TO nari_catalog_runtime
      USING (current_user <> 'anon' AND current_user <> 'authenticated')
      WITH CHECK (current_user <> 'anon' AND current_user <> 'authenticated');
  END IF;

  -- nari_catalog.flash_sale_items
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'nari_catalog' AND tablename = 'flash_sale_items' AND policyname = 'flash_sale_items_runtime_select'
  ) THEN
    CREATE POLICY flash_sale_items_runtime_select ON nari_catalog.flash_sale_items
      FOR SELECT TO nari_catalog_runtime
      USING (current_user <> 'anon' AND current_user <> 'authenticated');
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'nari_catalog' AND tablename = 'flash_sale_items' AND policyname = 'flash_sale_items_runtime_insert'
  ) THEN
    CREATE POLICY flash_sale_items_runtime_insert ON nari_catalog.flash_sale_items
      FOR INSERT TO nari_catalog_runtime
      WITH CHECK (current_user <> 'anon' AND current_user <> 'authenticated');
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'nari_catalog' AND tablename = 'flash_sale_items' AND policyname = 'flash_sale_items_runtime_update'
  ) THEN
    CREATE POLICY flash_sale_items_runtime_update ON nari_catalog.flash_sale_items
      FOR UPDATE TO nari_catalog_runtime
      USING (current_user <> 'anon' AND current_user <> 'authenticated')
      WITH CHECK (current_user <> 'anon' AND current_user <> 'authenticated');
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'nari_catalog' AND tablename = 'flash_sale_items' AND policyname = 'flash_sale_items_runtime_delete'
  ) THEN
    CREATE POLICY flash_sale_items_runtime_delete ON nari_catalog.flash_sale_items
      FOR DELETE TO nari_catalog_runtime
      USING (current_user <> 'anon' AND current_user <> 'authenticated');
  END IF;
END;
$rls_policies$;

COMMIT;
