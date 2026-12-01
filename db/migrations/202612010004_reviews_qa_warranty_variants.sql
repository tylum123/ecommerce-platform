-- Wave P2C / P3: Verified Product Reviews, Q&A, Product Variants, and RMA Warranty Requests.
-- Additive & idempotent. Least-privilege RLS for nari_catalog_runtime (SELECT, INSERT, UPDATE only; no DELETE).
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
    RAISE EXCEPTION 'nari_catalog_runtime role must exist as NOLOGIN/NOSUPERUSER/NOBYPASSRLS before applying Wave P2C/P3 migration';
  END IF;

  IF to_regclass('nari_catalog.products') IS NULL
     OR to_regclass('nari_orders.orders') IS NULL
     OR to_regclass('auth.users') IS NULL THEN
    RAISE EXCEPTION 'nari_catalog.products, nari_orders.orders, and auth.users are required before applying Wave P2C/P3 migration';
  END IF;
END;
$preflight$;

-- 1. Verified product reviews (requires delivered order containing product; 1 review per user/product/order).
CREATE TABLE IF NOT EXISTS nari_catalog.product_reviews (
  id text PRIMARY KEY,
  product_id text NOT NULL REFERENCES nari_catalog.products(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  order_id text NOT NULL REFERENCES nari_orders.orders(id) ON DELETE RESTRICT,
  author_name text NOT NULL CHECK (btrim(author_name) <> ''),
  rating smallint NOT NULL CHECK (rating BETWEEN 1 AND 5),
  comment text NOT NULL CHECK (length(btrim(comment)) BETWEEN 5 AND 2000),
  is_verified_purchase boolean NOT NULL DEFAULT true,
  status text NOT NULL DEFAULT 'published' CHECK (status IN ('published', 'hidden')),
  admin_reply text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (user_id, product_id, order_id)
);

CREATE INDEX IF NOT EXISTS product_reviews_product_status_created_idx
  ON nari_catalog.product_reviews (product_id, status, created_at DESC);

CREATE INDEX IF NOT EXISTS product_reviews_user_product_idx
  ON nari_catalog.product_reviews (user_id, product_id);

-- 2. Product Q&A (questions from guests or authenticated users, answered by staff/CSKH).
CREATE TABLE IF NOT EXISTS nari_catalog.product_questions (
  id text PRIMARY KEY,
  product_id text NOT NULL REFERENCES nari_catalog.products(id) ON DELETE CASCADE,
  user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  author_name text NOT NULL CHECK (btrim(author_name) <> ''),
  question text NOT NULL CHECK (length(btrim(question)) BETWEEN 5 AND 1000),
  answer text NOT NULL DEFAULT '',
  answered_by text NOT NULL DEFAULT '',
  answered_at timestamptz,
  status text NOT NULL DEFAULT 'published' CHECK (status IN ('published', 'hidden')),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE INDEX IF NOT EXISTS product_questions_product_status_created_idx
  ON nari_catalog.product_questions (product_id, status, created_at DESC);

-- 3. Product variants (volume / color / size SKUs per product).
CREATE TABLE IF NOT EXISTS nari_catalog.product_variants (
  id text PRIMARY KEY,
  product_id text NOT NULL REFERENCES nari_catalog.products(id) ON DELETE CASCADE,
  sku text UNIQUE NOT NULL CHECK (btrim(sku) <> ''),
  variant_label text NOT NULL CHECK (btrim(variant_label) <> ''),
  option_type text NOT NULL DEFAULT 'Dung tích',
  price bigint NOT NULL CHECK (price >= 0),
  market_price bigint NOT NULL CHECK (market_price >= price),
  image_url text NOT NULL DEFAULT '',
  sort_order integer NOT NULL DEFAULT 0,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE INDEX IF NOT EXISTS product_variants_product_sort_idx
  ON nari_catalog.product_variants (product_id, sort_order ASC);

-- 4. RMA Warranty / Return / Exchange requests tied to delivered orders.
CREATE TABLE IF NOT EXISTS nari_orders.warranty_requests (
  id text PRIMARY KEY,
  claim_code text UNIQUE NOT NULL CHECK (btrim(claim_code) <> ''),
  order_id text NOT NULL REFERENCES nari_orders.orders(id) ON DELETE RESTRICT,
  order_code text NOT NULL CHECK (btrim(order_code) <> ''),
  product_sku text NOT NULL CHECK (btrim(product_sku) <> ''),
  product_name text NOT NULL CHECK (btrim(product_name) <> ''),
  user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  customer_name text NOT NULL CHECK (btrim(customer_name) <> ''),
  customer_phone text NOT NULL CHECK (customer_phone ~ '^0[0-9]{9}$'),
  claim_type text NOT NULL CHECK (claim_type IN ('return_30d', 'warranty', 'exchange')),
  reason text NOT NULL CHECK (length(btrim(reason)) BETWEEN 5 AND 1000),
  serial_number text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'submitted' CHECK (status IN ('submitted', 'inspecting', 'approved', 'rejected', 'completed')),
  resolution_note text NOT NULL DEFAULT '',
  handled_by text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE INDEX IF NOT EXISTS warranty_requests_phone_code_idx
  ON nari_orders.warranty_requests (customer_phone, claim_code);

CREATE INDEX IF NOT EXISTS warranty_requests_order_idx
  ON nari_orders.warranty_requests (order_id, created_at DESC);

CREATE INDEX IF NOT EXISTS warranty_requests_status_created_idx
  ON nari_orders.warranty_requests (status, created_at DESC);

-- 5. Enable RLS, revoke direct access from PUBLIC/API roles, and grant least-privilege runtime access.
DO $rls_and_grants$
DECLARE
  target record;
  api_role text;
BEGIN
  FOR target IN
    SELECT *
    FROM (
      VALUES
        ('nari_catalog', 'product_reviews'),
        ('nari_catalog', 'product_questions'),
        ('nari_catalog', 'product_variants'),
        ('nari_orders', 'warranty_requests')
    ) AS t(schema_name, table_name)
  LOOP
    EXECUTE format('ALTER TABLE %I.%I ENABLE ROW LEVEL SECURITY', target.schema_name, target.table_name);
    EXECUTE format('REVOKE ALL ON TABLE %I.%I FROM PUBLIC', target.schema_name, target.table_name);

    FOREACH api_role IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = api_role) THEN
        EXECUTE format('REVOKE ALL ON TABLE %I.%I FROM %I', target.schema_name, target.table_name, api_role);
      END IF;
    END LOOP;

    EXECUTE format('GRANT SELECT, INSERT, UPDATE ON TABLE %I.%I TO nari_catalog_runtime', target.schema_name, target.table_name);

    IF NOT EXISTS (
      SELECT 1 FROM pg_policies
      WHERE schemaname = target.schema_name
        AND tablename = target.table_name
        AND policyname = target.table_name || '_runtime_select'
    ) THEN
      EXECUTE format(
        'CREATE POLICY %I ON %I.%I FOR SELECT TO nari_catalog_runtime USING (current_user <> ''anon'' AND current_user <> ''authenticated'')',
        target.table_name || '_runtime_select',
        target.schema_name,
        target.table_name
      );
    END IF;

    IF NOT EXISTS (
      SELECT 1 FROM pg_policies
      WHERE schemaname = target.schema_name
        AND tablename = target.table_name
        AND policyname = target.table_name || '_runtime_insert'
    ) THEN
      EXECUTE format(
        'CREATE POLICY %I ON %I.%I FOR INSERT TO nari_catalog_runtime WITH CHECK (current_user <> ''anon'' AND current_user <> ''authenticated'')',
        target.table_name || '_runtime_insert',
        target.schema_name,
        target.table_name
      );
    END IF;

    IF NOT EXISTS (
      SELECT 1 FROM pg_policies
      WHERE schemaname = target.schema_name
        AND tablename = target.table_name
        AND policyname = target.table_name || '_runtime_update'
    ) THEN
      EXECUTE format(
        'CREATE POLICY %I ON %I.%I FOR UPDATE TO nari_catalog_runtime USING (current_user <> ''anon'' AND current_user <> ''authenticated'') WITH CHECK (current_user <> ''anon'' AND current_user <> ''authenticated'')',
        target.table_name || '_runtime_update',
        target.schema_name,
        target.table_name
      );
    END IF;
  END LOOP;
END;
$rls_and_grants$;

COMMIT;
