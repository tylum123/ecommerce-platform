-- Wave P1.5: Back-Office Staff Provisioning RPC, Audit Logs, Branch Admin UPDATE, Customer Lock & Order Tracking.
-- Additive & idempotent. Preserves nari_catalog_runtime read-only boundary on nari_identity.provisioned_identities.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

DO $preflight$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'nari_catalog_runtime')
    OR to_regclass('nari_identity.provisioned_identities') IS NULL
    OR to_regclass('nari_identity.customer_profiles') IS NULL
    OR to_regclass('nari_catalog.branches') IS NULL
    OR to_regclass('nari_orders.orders') IS NULL THEN
    RAISE EXCEPTION 'Core catalog, identity, and orders schemas are required before applying Wave P1.5 migration';
  END IF;
END;
$preflight$;

-- 1. Enrich staff provisioned_identities with direct contact fields (still read-only to runtime role).
ALTER TABLE nari_identity.provisioned_identities
  ADD COLUMN IF NOT EXISTS email text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS phone text NOT NULL DEFAULT '';

-- 2. Append-only audit log for staff provisioning & offboarding actions.
CREATE TABLE IF NOT EXISTS nari_identity.staff_audit_logs (
  id text PRIMARY KEY,
  target_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  actor_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  action text NOT NULL CHECK (action IN ('create', 'update', 'deactivate', 'reactivate')),
  before_state jsonb,
  after_state jsonb NOT NULL,
  note text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE INDEX IF NOT EXISTS staff_audit_logs_target_time_idx
  ON nari_identity.staff_audit_logs (target_user_id, created_at DESC);

ALTER TABLE nari_identity.staff_audit_logs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE nari_identity.staff_audit_logs FROM PUBLIC;

DO $revoke_staff_audit$
DECLARE api_role text;
BEGIN
  FOREACH api_role IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = api_role) THEN
      EXECUTE format('REVOKE ALL ON TABLE nari_identity.staff_audit_logs FROM %I', api_role);
    END IF;
  END LOOP;
END;
$revoke_staff_audit$;

GRANT SELECT ON nari_identity.staff_audit_logs TO nari_catalog_runtime;

DO $staff_audit_policy$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'nari_identity'
      AND tablename = 'staff_audit_logs'
      AND policyname = 'staff_audit_logs_runtime_select'
  ) THEN
    CREATE POLICY staff_audit_logs_runtime_select
      ON nari_identity.staff_audit_logs
      FOR SELECT TO nari_catalog_runtime
      USING (current_user <> 'anon' AND current_user <> 'authenticated');
  END IF;
END;
$staff_audit_policy$;

-- 3. Controlled SECURITY DEFINER RPC for Admin-only staff lifecycle management.
CREATE OR REPLACE FUNCTION nari_identity.admin_manage_staff(
  p_actor_user_id uuid,
  p_target_user_id uuid,
  p_action text,
  p_role text,
  p_full_name text,
  p_branch_id text,
  p_active boolean,
  p_email text DEFAULT '',
  p_phone text DEFAULT '',
  p_note text DEFAULT ''
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, nari_identity, nari_catalog
AS $fn$
DECLARE
  v_actor_ok boolean;
  v_existing nari_identity.provisioned_identities%ROWTYPE;
  v_has_existing boolean := false;
  v_role text;
  v_full_name text;
  v_branch_id text;
  v_active boolean;
  v_email text;
  v_phone text;
  v_note text;
  v_before jsonb;
  v_after jsonb;
  v_audit_action text;
  v_audit_id text;
BEGIN
  IF p_actor_user_id IS NULL OR p_target_user_id IS NULL THEN
    RAISE EXCEPTION 'STAFF_USER_ID_REQUIRED';
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM nari_identity.provisioned_identities
    WHERE user_id = p_actor_user_id
      AND role = 'admin'
      AND active = true
  ) INTO v_actor_ok;

  IF NOT v_actor_ok THEN
    RAISE EXCEPTION 'ACTOR_NOT_ADMIN';
  END IF;

  IF p_action NOT IN ('create', 'update', 'deactivate', 'reactivate') THEN
    RAISE EXCEPTION 'STAFF_ACTION_INVALID';
  END IF;

  SELECT * INTO v_existing
  FROM nari_identity.provisioned_identities
  WHERE user_id = p_target_user_id
  FOR UPDATE;
  v_has_existing := FOUND;

  v_note := left(coalesce(btrim(p_note), ''), 500);

  IF p_action = 'create' THEN
    IF v_has_existing THEN
      RAISE EXCEPTION 'STAFF_ALREADY_EXISTS';
    END IF;
    v_role := btrim(coalesce(p_role, ''));
    v_full_name := left(btrim(coalesce(p_full_name, '')), 200);
    v_branch_id := NULLIF(btrim(coalesce(p_branch_id, '')), '');
    v_active := coalesce(p_active, true);
    v_email := lower(left(btrim(coalesce(p_email, '')), 254));
    v_phone := left(btrim(coalesce(p_phone, '')), 32);
    v_before := NULL;
    v_audit_action := 'create';
  ELSE
    IF NOT v_has_existing THEN
      RAISE EXCEPTION 'STAFF_NOT_FOUND';
    END IF;
    v_before := jsonb_build_object(
      'role', v_existing.role,
      'fullName', v_existing.full_name,
      'branchId', v_existing.branch_id,
      'active', v_existing.active,
      'email', v_existing.email,
      'phone', v_existing.phone
    );
    v_role := CASE WHEN p_role IS NOT NULL AND btrim(p_role) <> '' THEN btrim(p_role) ELSE v_existing.role END;
    v_full_name := CASE WHEN p_full_name IS NOT NULL AND btrim(p_full_name) <> '' THEN left(btrim(p_full_name), 200) ELSE v_existing.full_name END;
    v_branch_id := CASE
      WHEN v_role = 'admin' THEN NULL
      WHEN p_branch_id IS NOT NULL THEN NULLIF(btrim(p_branch_id), '')
      ELSE v_existing.branch_id
    END;
    v_active := CASE
      WHEN p_action = 'deactivate' THEN false
      WHEN p_action = 'reactivate' THEN true
      WHEN p_active IS NOT NULL THEN p_active
      ELSE v_existing.active
    END;
    v_email := CASE WHEN p_email IS NOT NULL AND btrim(p_email) <> '' THEN lower(left(btrim(p_email), 254)) ELSE v_existing.email END;
    v_phone := CASE WHEN p_phone IS NOT NULL THEN left(btrim(p_phone), 32) ELSE v_existing.phone END;
    v_audit_action := p_action;
  END IF;

  IF v_role NOT IN ('admin', 'store_manager', 'warehouse_staff', 'cs_agent') THEN
    RAISE EXCEPTION 'STAFF_ROLE_INVALID';
  END IF;

  IF length(v_full_name) < 1 THEN
    RAISE EXCEPTION 'STAFF_FULLNAME_REQUIRED';
  END IF;

  IF p_actor_user_id = p_target_user_id AND (v_active = false OR v_role <> 'admin') THEN
    RAISE EXCEPTION 'SELF_MUTATION_FORBIDDEN';
  END IF;

  IF v_role <> 'admin' THEN
    IF v_branch_id IS NULL THEN
      RAISE EXCEPTION 'STAFF_BRANCH_REQUIRED';
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM nari_catalog.branches
      WHERE id = v_branch_id AND NOT is_demo
    ) THEN
      RAISE EXCEPTION 'STAFF_BRANCH_NOT_FOUND';
    END IF;
  ELSE
    v_branch_id := NULL;
  END IF;

  IF p_action = 'create' THEN
    INSERT INTO nari_identity.provisioned_identities (
      user_id, role, active, full_name, branch_id, email, phone, updated_at
    )
    VALUES (
      p_target_user_id, v_role, v_active, v_full_name, v_branch_id, v_email, v_phone, clock_timestamp()
    );
  ELSE
    UPDATE nari_identity.provisioned_identities
    SET role = v_role,
        active = v_active,
        full_name = v_full_name,
        branch_id = v_branch_id,
        email = v_email,
        phone = v_phone,
        updated_at = clock_timestamp()
    WHERE user_id = p_target_user_id;
  END IF;

  v_after := jsonb_build_object(
    'userId', p_target_user_id,
    'role', v_role,
    'fullName', v_full_name,
    'branchId', v_branch_id,
    'active', v_active,
    'email', v_email,
    'phone', v_phone
  );

  v_audit_id := 'sa-' || md5(p_target_user_id::text || ':' || clock_timestamp()::text || ':' || random()::text);
  INSERT INTO nari_identity.staff_audit_logs (
    id, target_user_id, actor_user_id, action, before_state, after_state, note
  )
  VALUES (
    v_audit_id, p_target_user_id, p_actor_user_id, v_audit_action, v_before, v_after, v_note
  );

  RETURN v_after;
END;
$fn$;

REVOKE ALL ON FUNCTION nari_identity.admin_manage_staff(uuid, uuid, text, text, text, text, boolean, text, text, text) FROM PUBLIC;
DO $revoke_staff_fn$
DECLARE api_role text;
BEGIN
  FOREACH api_role IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = api_role) THEN
      EXECUTE format('REVOKE ALL ON FUNCTION nari_identity.admin_manage_staff(uuid, uuid, text, text, text, text, boolean, text, text, text) FROM %I', api_role);
    END IF;
  END LOOP;
END;
$revoke_staff_fn$;
GRANT EXECUTE ON FUNCTION nari_identity.admin_manage_staff(uuid, uuid, text, text, text, text, boolean, text, text, text) TO nari_catalog_runtime;

-- 4. Enable runtime branch authoring & updates (non-demo only; no DELETE).
GRANT SELECT, INSERT, UPDATE ON nari_catalog.branches TO nari_catalog_runtime;

DO $branch_policies$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'nari_catalog' AND tablename = 'branches' AND policyname = 'branches_runtime_insert'
  ) THEN
    CREATE POLICY branches_runtime_insert ON nari_catalog.branches
      FOR INSERT TO nari_catalog_runtime
      WITH CHECK (current_user <> 'anon' AND current_user <> 'authenticated' AND NOT is_demo);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'nari_catalog' AND tablename = 'branches' AND policyname = 'branches_runtime_update'
  ) THEN
    CREATE POLICY branches_runtime_update ON nari_catalog.branches
      FOR UPDATE TO nari_catalog_runtime
      USING (current_user <> 'anon' AND current_user <> 'authenticated' AND NOT is_demo)
      WITH CHECK (current_user <> 'anon' AND current_user <> 'authenticated' AND NOT is_demo);
  END IF;
END;
$branch_policies$;

-- 5. Enable customer account locking on nari_identity.customer_profiles.
ALTER TABLE nari_identity.customer_profiles
  ADD COLUMN IF NOT EXISTS is_locked boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS locked_reason text NOT NULL DEFAULT '';

-- 6. Enrich orders with manual payment reconciliation reference & shipping tracking info.
ALTER TABLE nari_orders.orders
  ADD COLUMN IF NOT EXISTS payment_reference text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS shipping_carrier text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS tracking_code text NOT NULL DEFAULT '';

COMMIT;
