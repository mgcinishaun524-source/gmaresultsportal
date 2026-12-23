-- Repair the staff-profile guard's role check without changing its authorization
-- rules. SECURITY DEFINER changes current_user, so use the verified PostgREST
-- JWT role and fall back to the database session user for direct administration.
BEGIN;

CREATE OR REPLACE FUNCTION public.gma_guard_staff_profile_mutations()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_remaining_admins integer;
  v_request_role text := COALESCE(auth.role(), session_user::text);
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.school_id IS DISTINCT FROM OLD.school_id
       OR NEW.auth_user_id IS DISTINCT FROM OLD.auth_user_id THEN
      IF v_request_role NOT IN ('service_role', 'postgres', 'supabase_admin') THEN
        RAISE EXCEPTION 'Protected staff identity bindings can only be modified by server governance functions.';
      END IF;
    END IF;

    IF (NEW.role IS DISTINCT FROM OLD.role
        OR NEW.status IS DISTINCT FROM OLD.status
        OR NEW.username IS DISTINCT FROM OLD.username)
       AND v_request_role NOT IN ('service_role', 'postgres', 'supabase_admin') THEN
      RAISE EXCEPTION 'Role, status, and username updates require an authenticated System Administrator governance Edge Function.';
    END IF;

    IF OLD.role = 'admin' AND OLD.status = 'active'
       AND (NEW.role <> 'admin' OR NEW.status <> 'active') THEN
      PERFORM pg_advisory_xact_lock(hashtext(OLD.school_id::text));

      SELECT count(*) INTO v_remaining_admins
      FROM public.staff_profiles
      WHERE school_id = OLD.school_id
        AND role = 'admin'
        AND status = 'active'
        AND id <> OLD.id;

      IF v_remaining_admins < 1 THEN
        RAISE EXCEPTION 'Cannot deactivate or demote the last active System Administrator.';
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

COMMIT;
