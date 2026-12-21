-- ============================================================================
-- GROWING MINDS ACADEMY (GMA) RESULTS PORTAL — FORWARD MIGRATION REMEDIATION
-- ============================================================================
-- File: supabase/migrations/202612210001_forward_migration_remediation.sql
-- Purpose: Capture previously applied local database corrections as forward
--          migrations. Source-controlled replacement for unrecorded local fixes.
--
-- Corrections captured:
-- 1. Results trigger (gma_guard_published_results): Remove invalid
--    pg_catalog.current_user reference; require authorized workflow RPC config
--    (gma.authorized_workflow_rpc = '1') for any mutation of subject_results.
-- 2. Publication guard (gma_guard_academic_term_publish): Remove invalid
--    pg_catalog.current_user reference; require authorized workflow RPC config
--    for changes to results_published, published_at, published_by_staff_id.
-- 3. Parent PIN verifier (gma_private.verify_learner_pin): Qualify ambiguous
--    learner_id column reference with table alias; preserve atomic verification,
--    row locking, lockout protections, and generic auth errors.
-- 4. Parent session handling: Preserved in application layer (memory-only
--    parentToken in PortalService.ts); no SQL change required.
--
-- Security boundaries preserved:
-- - Function signatures unchanged (SECURITY DEFINER, search_path, return types).
-- - Grants, RLS policies, and trigger bindings unchanged.
-- - No destructive statements (no DROP, DELETE, TRUNCATE, ALTER TABLE DROP).
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- 1. RESULTS TRIGGER: gma_guard_published_results()
--
-- Before: pg_catalog.current_user NOT IN (...) always evaluates FALSE in
--         SECURITY DEFINER context (current_user IS postgres), so the
--         exception never fired and unauthorized DML on subject_results was
--         not blocked.
-- After:  Only current_setting('gma.authorized_workflow_rpc', true) is checked.
--         The authorized RPC gma_publish_term_results() (and other workflow
--         RPCs) set this config to '1' before mutating data. Direct DML that
--         does not set the config is blocked.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.gma_guard_published_results()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF current_setting('gma.authorized_workflow_rpc', true) IS DISTINCT FROM '1' THEN
    RAISE EXCEPTION 'Subject results must only be mutated via authorized server workflow RPCs.';
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

-- ----------------------------------------------------------------------------
-- 2. PUBLICATION GUARD: gma_guard_academic_term_publish()
--
-- Before: pg_catalog.current_user NOT IN (...) always evaluates FALSE in
--         SECURITY DEFINER context, so direct DML on academic_terms publish
--         columns was not blocked.
-- After:  Only current_setting('gma.authorized_workflow_rpc', true) is checked.
--         The authorized RPC gma_publish_term_results() sets this config to
--         '1' before updating results_published / published_at /
--         published_by_staff_id. Direct DML that does not set the config is
--         blocked. Approval, completeness, and publication restrictions in
--         gma_publish_term_results() are unchanged.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.gma_guard_academic_term_publish()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND (
    NEW.results_published IS DISTINCT FROM OLD.results_published
    OR NEW.published_at IS DISTINCT FROM OLD.published_at
    OR NEW.published_by_staff_id IS DISTINCT FROM OLD.published_by_staff_id
  ) THEN
    IF current_setting('gma.authorized_workflow_rpc', true) IS DISTINCT FROM '1' THEN
      RAISE EXCEPTION 'Term publication state can only be updated via gma_publish_term_results().';
    END IF;
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

-- ----------------------------------------------------------------------------
-- 3. PARENT PIN VERIFIER: gma_private.verify_learner_pin()
--
-- Before: learner_id column reference in the SELECT ... FOR UPDATE query was
--         unqualified (WHERE learner_id = v_lrn.id). While PostgreSQL resolves
--         it to the FROM-clause table column, the bare reference is ambiguous
--         to readers and static analysis because learner_id is also an output
--         parameter name in RETURNS TABLE.
-- After:  learner_id is qualified with table alias lpc. Atomic PIN
--         verification, row locking (FOR UPDATE), lockout protections
--         (failed_attempts >= 5 → 15 minute lock), and generic authentication
--         errors ('Invalid Student ID or PIN.') are preserved.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION gma_private.verify_learner_pin(
  p_student_id text,
  p_plain_pin text
)
RETURNS TABLE (
  ok boolean,
  reason text,
  learner_id uuid,
  school_id uuid,
  must_change_pin boolean,
  pin_session_version bigint
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, gma_private, extensions
AS $$
DECLARE
  v_lrn public.learners%ROWTYPE;
  v_cred gma_private.learner_pin_credentials%ROWTYPE;
BEGIN
  SELECT * INTO v_lrn
  FROM public.learners
  WHERE upper(btrim(student_id)) = upper(btrim(p_student_id))
  LIMIT 1;

  IF v_lrn.id IS NULL THEN
    RETURN QUERY SELECT false, 'Invalid Student ID or PIN.', NULL::uuid, NULL::uuid, false, 0::bigint;
    RETURN;
  END IF;

  SELECT * INTO v_cred
  FROM gma_private.learner_pin_credentials lpc
  WHERE lpc.learner_id = v_lrn.id
  FOR UPDATE;

  IF v_cred.learner_id IS NULL THEN
    RETURN QUERY SELECT false, 'Invalid Student ID or PIN.', NULL::uuid, NULL::uuid, false, 0::bigint;
    RETURN;
  END IF;

  IF v_cred.locked_until IS NOT NULL AND v_cred.locked_until > now() THEN
    RETURN QUERY SELECT false, 'Too many incorrect PIN attempts. Try again later.', NULL::uuid, NULL::uuid, false, v_cred.pin_session_version;
    RETURN;
  END IF;

  IF v_cred.locked_until IS NOT NULL AND v_cred.locked_until <= now() THEN
    UPDATE gma_private.learner_pin_credentials
    SET failed_attempts = 0, locked_until = NULL
    WHERE learner_id = v_lrn.id;
    v_cred.failed_attempts := 0;
    v_cred.locked_until := NULL;
  END IF;

  IF extensions.crypt(p_plain_pin, v_cred.pin_hash) = v_cred.pin_hash THEN
    UPDATE gma_private.learner_pin_credentials
    SET failed_attempts = 0, locked_until = NULL
    WHERE learner_id = v_lrn.id;

    RETURN QUERY SELECT true, NULL::text, v_lrn.id, v_lrn.school_id, v_cred.must_change_pin, v_cred.pin_session_version;
    RETURN;
  ELSE
    UPDATE gma_private.learner_pin_credentials
    SET failed_attempts = failed_attempts + 1,
        locked_until = CASE
          WHEN failed_attempts + 1 >= 5 THEN now() + interval '15 minutes'
          ELSE NULL
        END
    WHERE learner_id = v_lrn.id;

    RETURN QUERY SELECT false, 'Invalid Student ID or PIN.', NULL::uuid, NULL::uuid, false, v_cred.pin_session_version;
    RETURN;
  END IF;
END;
$$;

-- Re-apply grants (unchanged from baseline migration; service_role only)
REVOKE ALL ON FUNCTION gma_private.verify_learner_pin(text, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION gma_private.verify_learner_pin(text, text)
  TO service_role;

COMMIT;