-- ============================================================================
-- GROWING MINDS ACADEMY (GMA) — COMPANION ROLLBACK MIGRATION (V2.1)
-- ============================================================================
-- Purpose: Safe reverse teardown of 202611230001_gma_production_core_v2.sql
-- Usage:   Execute ONLY in staging/recovery drills where zero production data
--          preservation is intended. NEVER run casually against live school data.
-- ============================================================================

BEGIN;

DROP TRIGGER IF EXISTS trg_sync_class_teacher_assignment ON public.staff_class_assignments;
DROP TRIGGER IF EXISTS trg_report_card_snapshots_immutable ON public.report_card_snapshots;
DROP TRIGGER IF EXISTS trg_academic_terms_publish_guard ON public.academic_terms;
DROP TRIGGER IF EXISTS trg_subject_results_workflow_guard ON public.subject_results;
DROP TRIGGER IF EXISTS trg_staff_profiles_governance ON public.staff_profiles;
DROP TRIGGER IF EXISTS trg_audit_logs_immutable ON public.audit_logs;

DROP FUNCTION IF EXISTS gma_private.revoke_auth_user_sessions(uuid);
DROP FUNCTION IF EXISTS gma_private.verify_learner_pin(text, text);
DROP FUNCTION IF EXISTS gma_private.change_learner_pin(uuid, uuid, text, text);
DROP FUNCTION IF EXISTS gma_private.set_learner_pin(uuid, text, uuid, boolean);
DROP FUNCTION IF EXISTS gma_private.consume_rate_limit(text, text, integer, integer);

DROP FUNCTION IF EXISTS public.gma_publish_term_results(uuid, boolean, text);
DROP FUNCTION IF EXISTS public.gma_upsert_attendance(uuid, uuid, integer, integer, boolean, text);
DROP FUNCTION IF EXISTS public.gma_save_headteacher_comment(uuid, uuid, text);
DROP FUNCTION IF EXISTS public.gma_save_class_teacher_comment(uuid, uuid, text);
DROP FUNCTION IF EXISTS public.gma_authorize_correction(uuid, boolean, text);
DROP FUNCTION IF EXISTS public.gma_request_correction(uuid, numeric, numeric, text);
DROP FUNCTION IF EXISTS public.gma_review_submission(uuid, boolean, text);
DROP FUNCTION IF EXISTS public.gma_submit_class_results(uuid, uuid, uuid);
DROP FUNCTION IF EXISTS public.gma_save_subject_marks(uuid, uuid, uuid, jsonb);
DROP FUNCTION IF EXISTS public.gma_write_audit_log(text, text, text);
DROP FUNCTION IF EXISTS public.gma_sync_class_teacher_assignment();
DROP FUNCTION IF EXISTS public.gma_guard_snapshot_immutability();
DROP FUNCTION IF EXISTS public.gma_guard_academic_term_publish();
DROP FUNCTION IF EXISTS public.gma_guard_published_results();
DROP FUNCTION IF EXISTS public.gma_guard_staff_profile_mutations();
DROP FUNCTION IF EXISTS public.gma_enforce_audit_immutability();
DROP FUNCTION IF EXISTS public.gma_compute_grade(uuid, uuid, numeric);
DROP FUNCTION IF EXISTS public.gma_resolve_assessment_config(uuid, uuid);
DROP FUNCTION IF EXISTS public.gma_is_assigned_to_class(uuid);
DROP FUNCTION IF EXISTS public.gma_is_assigned_subject_teacher(uuid, uuid);
DROP FUNCTION IF EXISTS public.gma_is_class_teacher(uuid);
DROP FUNCTION IF EXISTS public.gma_is_active_headteacher();
DROP FUNCTION IF EXISTS public.gma_is_active_admin();
DROP FUNCTION IF EXISTS public.gma_actor_role();
DROP FUNCTION IF EXISTS public.gma_actor_school_id();
DROP FUNCTION IF EXISTS public.gma_actor_staff_id();

DROP TABLE IF EXISTS gma_private.auth_rate_limits;
DROP TABLE IF EXISTS gma_private.learner_pin_credentials;
DROP TABLE IF EXISTS gma_private.staff_auth_identities;
DROP TABLE IF EXISTS gma_private.system_bootstrap_state;

DROP TABLE IF EXISTS public.audit_logs;
DROP TABLE IF EXISTS public.report_card_snapshots;
DROP TABLE IF EXISTS public.attendance_records;
DROP TABLE IF EXISTS public.terminal_comments;
DROP TABLE IF EXISTS public.correction_requests;
DROP TABLE IF EXISTS public.class_result_submissions;
DROP TABLE IF EXISTS public.subject_results;
DROP TABLE IF EXISTS public.grading_scales;
DROP TABLE IF EXISTS public.assessment_configs;
DROP TABLE IF EXISTS public.learner_subject_enrollments;
DROP TABLE IF EXISTS public.class_subjects;
DROP TABLE IF EXISTS public.learner_enrollments;
DROP TABLE IF EXISTS public.learners;
DROP TABLE IF EXISTS public.staff_subject_assignments;
DROP TABLE IF EXISTS public.staff_class_assignments;
DROP TABLE IF EXISTS public.subjects;
DROP TABLE IF EXISTS public.school_classes;
DROP TABLE IF EXISTS public.academic_terms;
DROP TABLE IF EXISTS public.staff_profiles;
DROP TABLE IF EXISTS public.academic_years;
DROP TABLE IF EXISTS public.school_grades;
DROP TABLE IF EXISTS public.school_sections;
DROP TABLE IF EXISTS public.school_settings;
DROP TABLE IF EXISTS public.schools;

DROP SCHEMA IF EXISTS gma_private;

COMMIT;
