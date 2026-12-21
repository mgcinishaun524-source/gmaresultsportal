-- ============================================================================
-- GMA PARENT PIN ATOMIC VERIFICATION - FORWARD MIGRATION CANDIDATE
-- ============================================================================
-- Independent review required. Do not execute without authorization.
-- Use this forward migration only if 202611230001_gma_production_core_v2.sql
-- or an equivalent migration is already recorded as applied.
-- ============================================================================

BEGIN;

-- Existing databases may contain duplicate normalized Student IDs. Refuse the
-- migration rather than merging, deleting or choosing learner records.
DO $$
DECLARE
  v_duplicate_count integer;
BEGIN
  SELECT count(*) INTO v_duplicate_count
  FROM (
    SELECT upper(btrim(student_id)) AS normalized_student_id
    FROM public.learners
    GROUP BY upper(btrim(student_id))
    HAVING count(*) > 1
  ) duplicates;

  IF v_duplicate_count > 0 THEN
    RAISE EXCEPTION
      'Forward migration blocked: % normalized duplicate Student ID value(s) exist.',
      v_duplicate_count;
  END IF;
END;
$$;

CREATE UNIQUE INDEX IF NOT EXISTS uq_learners_student_id_global
  ON public.learners (upper(btrim(student_id)));

ALTER TABLE gma_private.learner_pin_credentials
  ADD COLUMN IF NOT EXISTS pin_session_version bigint;
UPDATE gma_private.learner_pin_credentials
SET pin_session_version = 0
WHERE pin_session_version IS NULL;
ALTER TABLE gma_private.learner_pin_credentials
  ALTER COLUMN pin_session_version SET DEFAULT 0,
  ALTER COLUMN pin_session_version SET NOT NULL;

CREATE OR REPLACE FUNCTION gma_private.set_learner_pin(
  p_learner_id uuid,
  p_plain_pin text,
  p_actor_staff_id uuid DEFAULT NULL,
  p_must_change boolean DEFAULT true
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, gma_private, extensions
AS $$
DECLARE
  v_school_id uuid;
BEGIN
  IF p_plain_pin IS NULL OR p_plain_pin !~ '^\d{4}$' THEN
    RAISE EXCEPTION 'Parent PIN must be exactly 4 numeric digits.';
  END IF;

  SELECT school_id INTO v_school_id
  FROM public.learners
  WHERE id = p_learner_id;
  IF v_school_id IS NULL THEN
    RAISE EXCEPTION 'Learner record not found.';
  END IF;

  INSERT INTO gma_private.learner_pin_credentials (
    learner_id, school_id, pin_hash, must_change_pin, pin_session_version,
    failed_attempts, locked_until, last_rotated_at, updated_by_staff_id
  ) VALUES (
    p_learner_id,
    v_school_id,
    extensions.crypt(p_plain_pin, extensions.gen_salt('bf', 12)),
    p_must_change,
    1,
    0,
    NULL,
    now(),
    p_actor_staff_id
  )
  ON CONFLICT (learner_id) DO UPDATE
  SET pin_hash = EXCLUDED.pin_hash,
      must_change_pin = EXCLUDED.must_change_pin,
      pin_session_version = gma_private.learner_pin_credentials.pin_session_version + 1,
      failed_attempts = 0,
      locked_until = NULL,
      last_rotated_at = now(),
      updated_by_staff_id = EXCLUDED.updated_by_staff_id;
END;
$$;

CREATE OR REPLACE FUNCTION gma_private.change_learner_pin(
  p_learner_id uuid,
  p_school_id uuid,
  p_old_pin text,
  p_new_pin text
)
RETURNS TABLE (
  ok boolean,
  reason text,
  pin_session_version bigint
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, gma_private, extensions
AS $$
DECLARE
  v_lrn public.learners%ROWTYPE;
  v_cred gma_private.learner_pin_credentials%ROWTYPE;
  v_next_version bigint;
BEGIN
  IF p_old_pin IS NULL OR p_old_pin !~ '^\d{4}$'
     OR p_new_pin IS NULL OR p_new_pin !~ '^\d{4}$'
     OR p_old_pin = p_new_pin THEN
    RETURN QUERY SELECT false, 'Invalid PIN change request.'::text, 0::bigint;
    RETURN;
  END IF;

  SELECT * INTO v_lrn
  FROM public.learners
  WHERE id = p_learner_id AND school_id = p_school_id;

  IF v_lrn.id IS NULL THEN
    RETURN QUERY SELECT false, 'Learner or school binding is invalid.'::text, 0::bigint;
    RETURN;
  END IF;

  SELECT * INTO v_cred
  FROM gma_private.learner_pin_credentials
  WHERE learner_id = v_lrn.id AND school_id = v_lrn.school_id
  FOR UPDATE;

  IF v_cred.learner_id IS NULL THEN
    RETURN QUERY SELECT false, 'Current PIN is incorrect.'::text, 0::bigint;
    RETURN;
  END IF;

  IF v_cred.locked_until IS NOT NULL AND v_cred.locked_until > now() THEN
    RETURN QUERY SELECT false, 'PIN change temporarily unavailable.'::text, v_cred.pin_session_version;
    RETURN;
  END IF;

  IF v_cred.locked_until IS NOT NULL AND v_cred.locked_until <= now() THEN
    UPDATE gma_private.learner_pin_credentials
    SET failed_attempts = 0, locked_until = NULL
    WHERE learner_id = v_lrn.id;
  END IF;

  IF extensions.crypt(p_old_pin, v_cred.pin_hash) <> v_cred.pin_hash THEN
    UPDATE gma_private.learner_pin_credentials
    SET failed_attempts = failed_attempts + 1,
        locked_until = CASE
          WHEN failed_attempts + 1 >= 5 THEN now() + interval '15 minutes'
          ELSE NULL
        END
    WHERE learner_id = v_lrn.id;
    RETURN QUERY SELECT false, 'Current PIN is incorrect.'::text, v_cred.pin_session_version;
    RETURN;
  END IF;

  v_next_version := v_cred.pin_session_version + 1;
  UPDATE gma_private.learner_pin_credentials
  SET pin_hash = extensions.crypt(p_new_pin, extensions.gen_salt('bf', 12)),
      must_change_pin = false,
      pin_session_version = v_next_version,
      failed_attempts = 0,
      locked_until = NULL,
      last_rotated_at = now(),
      updated_by_staff_id = NULL
  WHERE learner_id = v_lrn.id;

  RETURN QUERY SELECT true, NULL::text, v_next_version;
END;
$$;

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
  IF p_plain_pin IS NULL OR p_plain_pin !~ '^\d{4}$' THEN
    RETURN QUERY SELECT false, 'Invalid Student ID or PIN.'::text, NULL::uuid, NULL::uuid, false, 0::bigint;
    RETURN;
  END IF;

  SELECT * INTO v_lrn
  FROM public.learners
  WHERE upper(btrim(student_id)) = upper(btrim(p_student_id))
  LIMIT 1;

  IF v_lrn.id IS NULL THEN
    RETURN QUERY SELECT false, 'Invalid Student ID or PIN.'::text, NULL::uuid, NULL::uuid, false, 0::bigint;
    RETURN;
  END IF;

  SELECT * INTO v_cred
  FROM gma_private.learner_pin_credentials
  WHERE learner_id = v_lrn.id
  FOR UPDATE;

  IF v_cred.learner_id IS NULL THEN
    RETURN QUERY SELECT false, 'Invalid Student ID or PIN.'::text, NULL::uuid, NULL::uuid, false, 0::bigint;
    RETURN;
  END IF;

  IF v_cred.locked_until IS NOT NULL AND v_cred.locked_until > now() THEN
    RETURN QUERY SELECT false, 'Too many incorrect PIN attempts. Try again later.'::text,
      NULL::uuid, NULL::uuid, false, v_cred.pin_session_version;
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
  END IF;

  UPDATE gma_private.learner_pin_credentials
  SET failed_attempts = failed_attempts + 1,
      locked_until = CASE
        WHEN failed_attempts + 1 >= 5 THEN now() + interval '15 minutes'
        ELSE NULL
      END
  WHERE learner_id = v_lrn.id;

  RETURN QUERY SELECT false, 'Invalid Student ID or PIN.'::text,
    NULL::uuid, NULL::uuid, false, v_cred.pin_session_version;
END;
$$;

REVOKE ALL ON FUNCTION gma_private.verify_learner_pin(text, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION gma_private.verify_learner_pin(text, text)
  TO service_role;
REVOKE ALL ON FUNCTION gma_private.set_learner_pin(uuid, text, uuid, boolean)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION gma_private.set_learner_pin(uuid, text, uuid, boolean)
  TO service_role;
REVOKE ALL ON FUNCTION gma_private.change_learner_pin(uuid, uuid, text, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION gma_private.change_learner_pin(uuid, uuid, text, text)
  TO service_role;

COMMIT;
