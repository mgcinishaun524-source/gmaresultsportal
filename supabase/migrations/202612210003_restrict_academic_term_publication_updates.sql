BEGIN;

REVOKE UPDATE ON TABLE public.academic_terms FROM authenticated;
GRANT UPDATE (
  academic_year_id,
  name,
  start_date,
  end_date,
  total_days,
  is_current,
  updated_at
) ON TABLE public.academic_terms TO authenticated;

COMMIT;
