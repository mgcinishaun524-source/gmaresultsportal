BEGIN;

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
  FROM gma_private.learner_pin_credentials AS lpc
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
    UPDATE gma_private.learner_pin_credentials AS lpc
    SET failed_attempts = 0, locked_until = NULL
    WHERE lpc.learner_id = v_lrn.id;
    v_cred.failed_attempts := 0;
    v_cred.locked_until := NULL;
  END IF;

  IF extensions.crypt(p_plain_pin, v_cred.pin_hash) = v_cred.pin_hash THEN
    UPDATE gma_private.learner_pin_credentials AS lpc
    SET failed_attempts = 0, locked_until = NULL
    WHERE lpc.learner_id = v_lrn.id;

    RETURN QUERY SELECT true, NULL::text, v_lrn.id, v_lrn.school_id, v_cred.must_change_pin, v_cred.pin_session_version;
    RETURN;
  ELSE
    UPDATE gma_private.learner_pin_credentials AS lpc
    SET failed_attempts = lpc.failed_attempts + 1,
        locked_until = CASE
          WHEN lpc.failed_attempts + 1 >= 5 THEN now() + interval '15 minutes'
          ELSE NULL
        END
    WHERE lpc.learner_id = v_lrn.id;

    RETURN QUERY SELECT false, 'Invalid Student ID or PIN.', NULL::uuid, NULL::uuid, false, v_cred.pin_session_version;
    RETURN;
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION gma_private.verify_learner_pin(text, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION gma_private.verify_learner_pin(text, text)
  TO service_role;

COMMIT;
