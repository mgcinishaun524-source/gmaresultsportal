-- FRESH STAGING BOOTSTRAP CANDIDATE — REVIEW REQUIRED; NOT AUTHORIZED FOR EXECUTION.
-- Intended only for a confirmed empty, dedicated staging database.
-- Do not use on production or any database containing data. Do not run until
-- the schema/security review is complete and the operator explicitly approves.
-- Consolidates the unchanged baseline and its five dependent forward migrations
-- atomically so the final definitions include the Phase 3.13 corrections.
-- Source files (in order):
--   supabase/migrations/202611230001_gma_production_core_v2.sql
--   supabase/migrations/202612170001_parent_pin_atomic_verification.sql
--   supabase/migrations/202612210001_forward_migration_remediation.sql
--   supabase/migrations/202612210002_parent_pin_verifier_update_qualification.sql
--   supabase/migrations/202612210003_restrict_academic_term_publication_updates.sql
--   supabase/migrations/202612210004_staff_profile_governance_guard.sql
-- This file is outside supabase/migrations and is not auto-discovered by db push.
-- After separately approved execution, reconcile the source versions in
-- migration history before any later db push; never run db push before that.

BEGIN;

DO $fresh_staging_guard$
DECLARE
  v_existing_objects bigint;
BEGIN
  IF pg_catalog.to_regnamespace('gma_private') IS NOT NULL THEN
    RAISE EXCEPTION 'Fresh staging bootstrap refused: gma_private schema already exists.';
  END IF;

  SELECT count(*) INTO v_existing_objects
  FROM pg_catalog.pg_class AS relation
  JOIN pg_catalog.pg_namespace AS namespace
    ON namespace.oid = relation.relnamespace
  WHERE namespace.nspname = 'public'
    AND relation.relname = ANY (ARRAY[
      'schools', 'school_settings', 'school_sections', 'school_grades',
      'academic_years', 'staff_profiles', 'academic_terms', 'school_classes',
      'subjects', 'staff_class_assignments', 'staff_subject_assignments',
      'learners', 'learner_enrollments', 'class_subjects',
      'learner_subject_enrollments', 'assessment_configs', 'grading_scales',
      'subject_results', 'class_result_submissions', 'correction_requests',
      'terminal_comments', 'attendance_records', 'report_card_snapshots',
      'audit_logs'
    ]);

  IF v_existing_objects > 0 THEN
    RAISE EXCEPTION
      'Fresh staging bootstrap refused: % GMA schema object(s) already exist.',
      v_existing_objects;
  END IF;
END;
$fresh_staging_guard$;

-- BEGIN SOURCE: 202611230001_gma_production_core_v2.sql
-- ============================================================================
-- GROWING MINDS ACADEMY (GMA) RESULTS PORTAL — CORE PRODUCTION MIGRATION (V2.1)
-- ============================================================================
-- File: supabase/migrations/202611230001_gma_production_core_v2.sql
-- Status: PHASE 1 REMEDIATION CANDIDATE — FOR INDEPENDENT REVIEW ONLY (DO NOT RUN)
-- Target: PostgreSQL 16+ / Supabase
--
-- Security & Academic Integrity Guarantees:
-- 1. Dedicated extensions schema + pgcrypto compatibility (extensions.crypt/gen_salt).
-- 2. Dedicated gma_private schema (REVOKED from PUBLIC, anon, authenticated) for
--    bootstrap singleton lock, username->internal_auth_email mapping, salted bcrypt
--    parent PINs, and atomic rate-limiting buckets.
-- 3. Composite (school_id, id) uniqueness & composite foreign keys across operational
--    tables to make cross-school reference poisoning structurally impossible.
-- 4. Authoritative curriculum & enrolment mapping (class_subjects &
--    learner_subject_enrollments) preventing incomplete marks from being submitted,
--    ranked, or published silently.
-- 5. Term-aware / snapshotted assessment configs & grading scales plus immutable
--    report_card_snapshots preserving historical results, attendance, comments,
--    rankings, weights, grading boundaries, and amendment versions.
-- 6. Zero direct DML bypasses on workflow tables (subject_results,
--    class_result_submissions, correction_requests, terminal_comments,
--    attendance_records, report_card_snapshots, audit_logs): all transitions
--    execute exclusively inside hardened SECURITY DEFINER workflow RPCs.
-- 7. Strict separation of duties:
--    - Teachers draft & submit marks (never approve or publish).
--    - Headteachers review/approve submissions, authorize corrections, and write
--      headteacher comments (never publish).
--    - Only active System Administrators publish/retract approved terms.
-- 8. Advisory-locked last-active-admin safeguard + zero AI Intelligence tables.
-- ============================================================================


CREATE SCHEMA IF NOT EXISTS extensions;
CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;

-- ----------------------------------------------------------------------------
-- 1. DEDICATED PRIVATE AUTH SCHEMA (NEVER EXPOSED VIA POSTGREST)
-- ----------------------------------------------------------------------------
CREATE SCHEMA IF NOT EXISTS gma_private;
REVOKE ALL ON SCHEMA gma_private FROM PUBLIC, anon, authenticated;
GRANT USAGE ON SCHEMA gma_private TO service_role;

-- ----------------------------------------------------------------------------
-- 2. CORE INSTITUTIONAL & ACADEMIC STRUCTURE
-- ----------------------------------------------------------------------------
CREATE TABLE public.schools (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (char_length(btrim(name)) >= 3),
  code text NOT NULL UNIQUE CHECK (code ~ '^[A-Z0-9_-]{2,24}$'),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.school_settings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL UNIQUE REFERENCES public.schools(id) ON DELETE CASCADE,
  school_name text NOT NULL DEFAULT 'Growing Minds Academy',
  motto text NOT NULL DEFAULT '',
  address text NOT NULL DEFAULT '',
  phone text NOT NULL DEFAULT '',
  email text NOT NULL DEFAULT '',
  website text NOT NULL DEFAULT '',
  headteacher_name text NOT NULL DEFAULT '',
  headteacher_title text NOT NULL DEFAULT 'Headteacher',
  official_reg_number text NOT NULL DEFAULT '',
  exam_centre_number text NOT NULL DEFAULT '',
  primary_color text NOT NULL DEFAULT '#243D70',
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.school_sections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  code text NOT NULL CHECK (code IN ('ECD', 'Primary', 'Secondary')),
  name text NOT NULL,
  sort_order integer NOT NULL DEFAULT 1,
  UNIQUE (school_id, id),
  UNIQUE (school_id, code)
);

CREATE TABLE public.school_grades (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  section_id uuid NOT NULL,
  name text NOT NULL CHECK (char_length(btrim(name)) >= 2),
  sort_order integer NOT NULL DEFAULT 1,
  UNIQUE (school_id, id),
  UNIQUE (school_id, name),
  FOREIGN KEY (school_id, section_id) REFERENCES public.school_sections(school_id, id) ON DELETE RESTRICT
);

CREATE TABLE public.academic_years (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(btrim(name)) >= 4),
  start_date date NOT NULL,
  end_date date NOT NULL,
  is_current boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (end_date >= start_date),
  UNIQUE (school_id, id),
  UNIQUE (school_id, name)
);

CREATE UNIQUE INDEX uq_academic_years_one_current_per_school
  ON public.academic_years (school_id)
  WHERE is_current = true;

-- ----------------------------------------------------------------------------
-- 3. STAFF ACCOUNTS & AUTHENTICATION PROFILES
-- ----------------------------------------------------------------------------
CREATE TABLE public.staff_profiles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  auth_user_id uuid UNIQUE REFERENCES auth.users(id) ON DELETE RESTRICT,
  staff_code text NOT NULL CHECK (char_length(btrim(staff_code)) >= 2),
  username text NOT NULL CHECK (username ~ '^[a-z0-9._-]{3,32}$'),
  full_name text NOT NULL CHECK (char_length(btrim(full_name)) >= 3),
  contact_email text,
  phone text NOT NULL DEFAULT '',
  role text NOT NULL CHECK (role IN ('admin', 'headteacher', 'teacher')),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
  must_change_password boolean NOT NULL DEFAULT true,
  last_login_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, id),
  UNIQUE (school_id, staff_code),
  UNIQUE (school_id, username)
);

CREATE INDEX idx_staff_profiles_auth_user ON public.staff_profiles (auth_user_id);
CREATE INDEX idx_staff_profiles_school_role_status ON public.staff_profiles (school_id, role, status);

CREATE TABLE public.academic_terms (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  academic_year_id uuid NOT NULL,
  name text NOT NULL CHECK (char_length(btrim(name)) >= 2),
  start_date date NOT NULL,
  end_date date NOT NULL,
  total_days integer NOT NULL DEFAULT 0 CHECK (total_days >= 0),
  is_current boolean NOT NULL DEFAULT false,
  results_published boolean NOT NULL DEFAULT false,
  published_at timestamptz,
  published_by_staff_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (end_date >= start_date),
  UNIQUE (school_id, id),
  UNIQUE (school_id, academic_year_id, id),
  UNIQUE (school_id, academic_year_id, name),
  FOREIGN KEY (school_id, academic_year_id) REFERENCES public.academic_years(school_id, id) ON DELETE CASCADE,
  FOREIGN KEY (school_id, published_by_staff_id) REFERENCES public.staff_profiles(school_id, id) ON DELETE SET NULL
);

CREATE UNIQUE INDEX uq_academic_terms_one_current_per_school
  ON public.academic_terms (school_id)
  WHERE is_current = true;
CREATE INDEX idx_academic_terms_school_year ON public.academic_terms (school_id, academic_year_id);

CREATE TABLE public.school_classes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  section_id uuid,
  grade_id uuid,
  name text NOT NULL CHECK (char_length(btrim(name)) >= 2),
  grade_level text NOT NULL DEFAULT '',
  section text NOT NULL CHECK (section IN ('ECD', 'Primary', 'Secondary')),
  capacity integer CHECK (capacity IS NULL OR capacity > 0),
  class_teacher_staff_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, id),
  UNIQUE (school_id, name),
  FOREIGN KEY (school_id, section_id) REFERENCES public.school_sections(school_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (school_id, grade_id) REFERENCES public.school_grades(school_id, id) ON DELETE SET NULL,
  FOREIGN KEY (school_id, class_teacher_staff_id) REFERENCES public.staff_profiles(school_id, id) ON DELETE SET NULL
);

CREATE TABLE public.subjects (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(btrim(name)) >= 2),
  code text NOT NULL CHECK (code ~ '^[A-Z0-9_-]{2,16}$'),
  category text NOT NULL DEFAULT 'Core' CHECK (category IN ('Core', 'Sciences', 'Humanities', 'Languages', 'Practical')),
  section text NOT NULL CHECK (section IN ('ECD', 'Primary', 'Secondary', 'All')),
  grades_applicable text[] NOT NULL DEFAULT '{}',
  is_core boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, id),
  UNIQUE (school_id, code)
);

CREATE TABLE public.staff_class_assignments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  staff_id uuid NOT NULL,
  class_id uuid NOT NULL,
  is_class_teacher boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (staff_id, class_id),
  FOREIGN KEY (school_id, staff_id) REFERENCES public.staff_profiles(school_id, id) ON DELETE CASCADE,
  FOREIGN KEY (school_id, class_id) REFERENCES public.school_classes(school_id, id) ON DELETE CASCADE
);

CREATE UNIQUE INDEX uq_one_class_teacher_per_class
  ON public.staff_class_assignments (class_id)
  WHERE is_class_teacher = true;
CREATE INDEX idx_staff_class_assignments_staff ON public.staff_class_assignments (school_id, staff_id);

CREATE TABLE public.staff_subject_assignments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  staff_id uuid NOT NULL,
  class_id uuid NOT NULL,
  subject_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (staff_id, class_id, subject_id),
  FOREIGN KEY (school_id, staff_id) REFERENCES public.staff_profiles(school_id, id) ON DELETE CASCADE,
  FOREIGN KEY (school_id, class_id) REFERENCES public.school_classes(school_id, id) ON DELETE CASCADE,
  FOREIGN KEY (school_id, subject_id) REFERENCES public.subjects(school_id, id) ON DELETE CASCADE
);

CREATE INDEX idx_staff_subject_assignments_staff_class
  ON public.staff_subject_assignments (staff_id, class_id);

-- ----------------------------------------------------------------------------
-- 4. LEARNERS, ENROLMENTS & AUTHORITATIVE EXPECTED SUBJECTS
-- ----------------------------------------------------------------------------
CREATE TABLE public.learners (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  student_id text NOT NULL CHECK (student_id ~ '^[A-Z0-9-]{4,32}$'),
  first_name text NOT NULL CHECK (char_length(btrim(first_name)) >= 1),
  last_name text NOT NULL CHECK (char_length(btrim(last_name)) >= 1),
  gender text NOT NULL CHECK (gender IN ('M', 'F')),
  date_of_birth date NOT NULL,
  current_class_id uuid NOT NULL,
  parent_name text NOT NULL DEFAULT '',
  parent_phone text NOT NULL DEFAULT '',
  parent_email text,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'transferred', 'graduated')),
  enrollment_year integer NOT NULL CHECK (enrollment_year >= 2000 AND enrollment_year <= 2100),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, id),
  UNIQUE (school_id, student_id),
  FOREIGN KEY (school_id, current_class_id) REFERENCES public.school_classes(school_id, id) ON DELETE RESTRICT
);

CREATE INDEX idx_learners_school_class ON public.learners (school_id, current_class_id);
CREATE UNIQUE INDEX uq_learners_student_id_global
  ON public.learners (upper(btrim(student_id)));

CREATE TABLE public.learner_enrollments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  learner_id uuid NOT NULL,
  academic_year_id uuid NOT NULL,
  class_id uuid NOT NULL,
  is_current boolean NOT NULL DEFAULT true,
  enrolled_at timestamptz NOT NULL DEFAULT now(),
  ended_at timestamptz,
  UNIQUE (learner_id, academic_year_id, class_id),
  FOREIGN KEY (school_id, learner_id) REFERENCES public.learners(school_id, id) ON DELETE CASCADE,
  FOREIGN KEY (school_id, academic_year_id) REFERENCES public.academic_years(school_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (school_id, class_id) REFERENCES public.school_classes(school_id, id) ON DELETE RESTRICT
);

CREATE UNIQUE INDEX uq_learner_one_current_enrollment
  ON public.learner_enrollments (learner_id)
  WHERE is_current = true;
CREATE INDEX idx_learner_enrollments_lookup
  ON public.learner_enrollments (learner_id, is_current);

-- Authoritative Class Curriculum Subjects (per class & academic term/year)
CREATE TABLE public.class_subjects (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  class_id uuid NOT NULL,
  subject_id uuid NOT NULL,
  academic_year_id uuid NOT NULL,
  academic_term_id uuid NOT NULL,
  is_compulsory boolean NOT NULL DEFAULT true,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (class_id, subject_id, academic_term_id),
  FOREIGN KEY (school_id, class_id) REFERENCES public.school_classes(school_id, id) ON DELETE CASCADE,
  FOREIGN KEY (school_id, subject_id) REFERENCES public.subjects(school_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (school_id, academic_year_id, academic_term_id)
    REFERENCES public.academic_terms(school_id, academic_year_id, id) ON DELETE CASCADE
);

CREATE INDEX idx_class_subjects_school_term ON public.class_subjects (school_id, academic_term_id, class_id);

-- Authoritative Learner-Specific Expected Subject Enrolments
CREATE TABLE public.learner_subject_enrollments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  learner_id uuid NOT NULL,
  class_id uuid NOT NULL,
  subject_id uuid NOT NULL,
  academic_year_id uuid NOT NULL,
  academic_term_id uuid NOT NULL,
  is_compulsory boolean NOT NULL DEFAULT true,
  status text NOT NULL DEFAULT 'enrolled' CHECK (status IN ('enrolled', 'exempt', 'dropped')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (learner_id, subject_id, academic_term_id),
  FOREIGN KEY (school_id, learner_id) REFERENCES public.learners(school_id, id) ON DELETE CASCADE,
  FOREIGN KEY (school_id, class_id) REFERENCES public.school_classes(school_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (school_id, subject_id) REFERENCES public.subjects(school_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (school_id, academic_year_id, academic_term_id)
    REFERENCES public.academic_terms(school_id, academic_year_id, id) ON DELETE CASCADE
);

CREATE INDEX idx_learner_subject_enrollments_term_class
  ON public.learner_subject_enrollments (school_id, academic_term_id, class_id, status);

-- ----------------------------------------------------------------------------
-- 5. VERSIONED / TERM-SCOPED ASSESSMENT CONFIGS & GRADING SCALES
-- ----------------------------------------------------------------------------
CREATE TABLE public.assessment_configs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  academic_year_id uuid,
  academic_term_id uuid,
  ca_weight integer NOT NULL DEFAULT 30 CHECK (ca_weight = 30),
  exam_weight integer NOT NULL DEFAULT 70 CHECK (exam_weight = 70),
  max_ca_mark integer NOT NULL DEFAULT 100 CHECK (max_ca_mark = 100),
  max_exam_mark integer NOT NULL DEFAULT 100 CHECK (max_exam_mark = 100),
  pass_mark numeric(5,2) NOT NULL DEFAULT 50 CHECK (pass_mark = 50),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (ca_weight + exam_weight = 100),
  CHECK (academic_term_id IS NULL OR academic_year_id IS NOT NULL),
  FOREIGN KEY (school_id, academic_year_id) REFERENCES public.academic_years(school_id, id) ON DELETE CASCADE,
  FOREIGN KEY (school_id, academic_term_id) REFERENCES public.academic_terms(school_id, id) ON DELETE CASCADE
);

CREATE UNIQUE INDEX uq_assessment_config_default_per_school
  ON public.assessment_configs (school_id)
  WHERE academic_year_id IS NULL AND academic_term_id IS NULL;
CREATE UNIQUE INDEX uq_assessment_config_per_term
  ON public.assessment_configs (school_id, academic_term_id)
  WHERE academic_term_id IS NOT NULL;

CREATE TABLE public.grading_scales (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  academic_year_id uuid,
  academic_term_id uuid,
  min_score numeric(5,2) NOT NULL CHECK (min_score >= 0 AND min_score <= 100),
  max_score numeric(5,2) NOT NULL CHECK (max_score >= 0 AND max_score <= 100),
  grade text NOT NULL CHECK (
    (grade = 'A*' AND min_score = 85 AND max_score = 100) OR
    (grade = 'A' AND min_score = 75 AND max_score = 84) OR
    (grade = 'B' AND min_score = 65 AND max_score = 74) OR
    (grade = 'C' AND min_score = 50 AND max_score = 64) OR
    (grade = 'D' AND min_score = 40 AND max_score = 49) OR
    (grade = 'U' AND min_score = 0 AND max_score = 39)
  ),
  gpa_point numeric(4,2) NOT NULL DEFAULT 0,
  descriptor text NOT NULL,
  sort_order integer NOT NULL DEFAULT 1,
  CHECK (max_score >= min_score),
  CHECK (academic_term_id IS NULL OR academic_year_id IS NOT NULL),
  FOREIGN KEY (school_id, academic_year_id) REFERENCES public.academic_years(school_id, id) ON DELETE CASCADE,
  FOREIGN KEY (school_id, academic_term_id) REFERENCES public.academic_terms(school_id, id) ON DELETE CASCADE
);

CREATE UNIQUE INDEX uq_grading_scale_default
  ON public.grading_scales (school_id, grade)
  WHERE academic_year_id IS NULL AND academic_term_id IS NULL;
CREATE UNIQUE INDEX uq_grading_scale_per_term
  ON public.grading_scales (school_id, academic_term_id, grade)
  WHERE academic_term_id IS NOT NULL;

-- ----------------------------------------------------------------------------
-- 6. RESULTS, SUBMISSIONS, CORRECTIONS, TERMINAL COMMENTS & ATTENDANCE
-- ----------------------------------------------------------------------------
CREATE TABLE public.subject_results (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  learner_id uuid NOT NULL,
  class_id uuid NOT NULL,
  subject_id uuid NOT NULL,
  academic_year_id uuid NOT NULL,
  term_id uuid NOT NULL,
  ca_mark numeric(6,2) CHECK (ca_mark IS NULL OR (ca_mark >= 0 AND ca_mark <= 100)),
  exam_mark numeric(6,2) CHECK (exam_mark IS NULL OR (exam_mark >= 0 AND exam_mark <= 100)),
  final_mark numeric(5,2) CHECK (final_mark IS NULL OR (final_mark >= 0 AND final_mark <= 100)),
  grade text NOT NULL DEFAULT '',
  subject_teacher_remarks text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'submitted', 'approved', 'published', 'correction_requested')),
  entered_by_staff_id uuid,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, id),
  UNIQUE (learner_id, subject_id, term_id),
  FOREIGN KEY (school_id, learner_id) REFERENCES public.learners(school_id, id) ON DELETE CASCADE,
  FOREIGN KEY (school_id, class_id) REFERENCES public.school_classes(school_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (school_id, subject_id) REFERENCES public.subjects(school_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (school_id, academic_year_id, term_id)
    REFERENCES public.academic_terms(school_id, academic_year_id, id) ON DELETE CASCADE,
  FOREIGN KEY (school_id, entered_by_staff_id) REFERENCES public.staff_profiles(school_id, id) ON DELETE SET NULL
);

CREATE INDEX idx_subject_results_class_sub_term
  ON public.subject_results (school_id, class_id, subject_id, term_id);
CREATE INDEX idx_subject_results_learner_term
  ON public.subject_results (learner_id, term_id);

CREATE TABLE public.class_result_submissions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  class_id uuid NOT NULL,
  subject_id uuid NOT NULL,
  academic_year_id uuid NOT NULL,
  term_id uuid NOT NULL,
  submitted_by_staff_id uuid NOT NULL,
  submitted_at timestamptz NOT NULL DEFAULT now(),
  total_learners integer NOT NULL DEFAULT 0 CHECK (total_learners >= 0),
  completed_learners integer NOT NULL DEFAULT 0 CHECK (completed_learners >= 0),
  status text NOT NULL DEFAULT 'submitted'
    CHECK (status IN ('submitted', 'approved', 'rejected', 'published', 'correction_requested')),
  headteacher_comments text,
  rejection_reason text,
  approved_by_staff_id uuid,
  approved_at timestamptz,
  published_at timestamptz,
  UNIQUE (school_id, id),
  UNIQUE (class_id, subject_id, term_id),
  FOREIGN KEY (school_id, class_id) REFERENCES public.school_classes(school_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (school_id, subject_id) REFERENCES public.subjects(school_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (school_id, academic_year_id, term_id)
    REFERENCES public.academic_terms(school_id, academic_year_id, id) ON DELETE CASCADE,
  FOREIGN KEY (school_id, submitted_by_staff_id) REFERENCES public.staff_profiles(school_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (school_id, approved_by_staff_id) REFERENCES public.staff_profiles(school_id, id) ON DELETE SET NULL
);

CREATE INDEX idx_class_submissions_school_term_status
  ON public.class_result_submissions (school_id, term_id, status);

CREATE TABLE public.correction_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  subject_result_id uuid NOT NULL,
  learner_id uuid NOT NULL,
  class_id uuid NOT NULL,
  subject_id uuid NOT NULL,
  term_id uuid NOT NULL,
  old_ca_mark numeric(6,2),
  old_exam_mark numeric(6,2),
  new_ca_mark numeric(6,2) NOT NULL CHECK (new_ca_mark >= 0 AND new_ca_mark <= 100),
  new_exam_mark numeric(6,2) NOT NULL CHECK (new_exam_mark >= 0 AND new_exam_mark <= 100),
  reason text NOT NULL CHECK (char_length(btrim(reason)) >= 5),
  requested_by_staff_id uuid NOT NULL,
  requested_at timestamptz NOT NULL DEFAULT now(),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'authorized', 'rejected')),
  authorized_by_staff_id uuid,
  authorized_at timestamptz,
  rejection_reason text,
  FOREIGN KEY (school_id, subject_result_id) REFERENCES public.subject_results(school_id, id) ON DELETE CASCADE,
  FOREIGN KEY (school_id, learner_id) REFERENCES public.learners(school_id, id) ON DELETE CASCADE,
  FOREIGN KEY (school_id, class_id) REFERENCES public.school_classes(school_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (school_id, subject_id) REFERENCES public.subjects(school_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (school_id, term_id) REFERENCES public.academic_terms(school_id, id) ON DELETE CASCADE,
  FOREIGN KEY (school_id, requested_by_staff_id) REFERENCES public.staff_profiles(school_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (school_id, authorized_by_staff_id) REFERENCES public.staff_profiles(school_id, id) ON DELETE SET NULL
);

CREATE INDEX idx_correction_requests_school_status
  ON public.correction_requests (school_id, status);

CREATE TABLE public.terminal_comments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  learner_id uuid NOT NULL,
  academic_year_id uuid NOT NULL,
  term_id uuid NOT NULL,
  class_teacher_comment text,
  class_teacher_staff_id uuid,
  class_teacher_name text,
  class_teacher_signed_date date,
  headteacher_comment text,
  headteacher_staff_id uuid,
  headteacher_name text,
  headteacher_signed_date date,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (learner_id, term_id),
  FOREIGN KEY (school_id, learner_id) REFERENCES public.learners(school_id, id) ON DELETE CASCADE,
  FOREIGN KEY (school_id, academic_year_id, term_id)
    REFERENCES public.academic_terms(school_id, academic_year_id, id) ON DELETE CASCADE,
  FOREIGN KEY (school_id, class_teacher_staff_id) REFERENCES public.staff_profiles(school_id, id) ON DELETE SET NULL,
  FOREIGN KEY (school_id, headteacher_staff_id) REFERENCES public.staff_profiles(school_id, id) ON DELETE SET NULL
);

CREATE INDEX idx_terminal_comments_school_term_learner
  ON public.terminal_comments (school_id, term_id, learner_id);

CREATE TABLE public.attendance_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  learner_id uuid NOT NULL,
  academic_year_id uuid NOT NULL,
  term_id uuid NOT NULL,
  class_id uuid NOT NULL,
  days_present integer NOT NULL CHECK (days_present >= 0),
  days_absent integer NOT NULL CHECK (days_absent >= 0),
  term_total_days integer GENERATED ALWAYS AS (days_present + days_absent) STORED,
  recorded_by_staff_id uuid NOT NULL,
  recorded_by_name text NOT NULL,
  correction_reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (learner_id, term_id),
  FOREIGN KEY (school_id, learner_id) REFERENCES public.learners(school_id, id) ON DELETE CASCADE,
  FOREIGN KEY (school_id, class_id) REFERENCES public.school_classes(school_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (school_id, academic_year_id, term_id)
    REFERENCES public.academic_terms(school_id, academic_year_id, id) ON DELETE CASCADE,
  FOREIGN KEY (school_id, recorded_by_staff_id) REFERENCES public.staff_profiles(school_id, id) ON DELETE RESTRICT
);

CREATE INDEX idx_attendance_class_term ON public.attendance_records (school_id, class_id, term_id);

-- ----------------------------------------------------------------------------
-- 7. IMMUTABLE PUBLISHED REPORT CARD SNAPSHOTS (WITH AMENDMENT HISTORY)
-- ----------------------------------------------------------------------------
CREATE TABLE public.report_card_snapshots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  learner_id uuid NOT NULL,
  academic_year_id uuid NOT NULL,
  academic_term_id uuid NOT NULL,
  class_id uuid NOT NULL,
  publication_version integer NOT NULL DEFAULT 1 CHECK (publication_version >= 1),
  is_current boolean NOT NULL DEFAULT true,
  status text NOT NULL DEFAULT 'published' CHECK (status IN ('published', 'superseded', 'retracted')),
  -- Frozen learner & period identity at publication
  student_id_snapshot text NOT NULL,
  learner_full_name text NOT NULL,
  gender_snapshot text NOT NULL CHECK (gender_snapshot IN ('M', 'F')),
  class_name_snapshot text NOT NULL,
  grade_level_snapshot text NOT NULL,
  academic_year_name text NOT NULL,
  academic_term_name text NOT NULL,
  -- Frozen configuration & subject results
  assessment_config_snapshot jsonb NOT NULL,
  grading_scale_snapshot jsonb NOT NULL,
  subject_results_snapshot jsonb NOT NULL,
  -- Frozen totals & ranking
  expected_subject_count integer NOT NULL CHECK (expected_subject_count >= 1),
  completed_subject_count integer NOT NULL CHECK (completed_subject_count >= 1),
  is_complete boolean NOT NULL DEFAULT true,
  total_marks numeric(8,2) NOT NULL,
  average_percentage numeric(5,2) NOT NULL,
  class_position integer,
  total_learners_in_class integer NOT NULL,
  position_suffix text NOT NULL,
  -- Frozen attendance
  attendance_recorded boolean NOT NULL DEFAULT false,
  days_present integer NOT NULL DEFAULT 0 CHECK (days_present >= 0),
  days_absent integer NOT NULL DEFAULT 0 CHECK (days_absent >= 0),
  term_total_days integer NOT NULL DEFAULT 0 CHECK (term_total_days >= 0),
  -- Frozen comments & sign-offs
  class_teacher_comment text NOT NULL DEFAULT '',
  class_teacher_name text NOT NULL DEFAULT '',
  class_teacher_signed_date date,
  headteacher_comment text NOT NULL DEFAULT '',
  headteacher_name text NOT NULL DEFAULT '',
  headteacher_signed_date date,
  -- Verification & authority
  verification_code text NOT NULL,
  published_at timestamptz NOT NULL DEFAULT now(),
  published_by_staff_id uuid NOT NULL,
  published_by_name text NOT NULL,
  approving_authorities jsonb NOT NULL DEFAULT '[]'::jsonb,
  superseded_at timestamptz,
  amendment_reason text,
  UNIQUE (learner_id, academic_term_id, publication_version),
  FOREIGN KEY (school_id, learner_id) REFERENCES public.learners(school_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (school_id, class_id) REFERENCES public.school_classes(school_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (school_id, academic_year_id, academic_term_id)
    REFERENCES public.academic_terms(school_id, academic_year_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (school_id, published_by_staff_id) REFERENCES public.staff_profiles(school_id, id) ON DELETE RESTRICT
);

CREATE UNIQUE INDEX uq_current_snapshot_per_learner_term
  ON public.report_card_snapshots (learner_id, academic_term_id)
  WHERE is_current = true AND status = 'published';
CREATE INDEX idx_report_snapshots_school_term
  ON public.report_card_snapshots (school_id, academic_term_id, is_current, status);

-- ----------------------------------------------------------------------------
-- 8. IMMUTABLE AUDIT LOGS
-- ----------------------------------------------------------------------------
CREATE TABLE public.audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  actor_staff_id uuid,
  actor_name text NOT NULL,
  actor_role text NOT NULL CHECK (actor_role IN ('admin', 'headteacher', 'teacher', 'parent', 'system')),
  action text NOT NULL CHECK (char_length(btrim(action)) >= 2),
  details text NOT NULL,
  target_id text,
  FOREIGN KEY (school_id, actor_staff_id) REFERENCES public.staff_profiles(school_id, id) ON DELETE SET NULL
);

CREATE INDEX idx_audit_logs_school_occurred ON public.audit_logs (school_id, occurred_at DESC);

-- ----------------------------------------------------------------------------
-- 9. PRIVATE AUTH, BOOTSTRAP LOCK, PIN & ATOMIC RATE-LIMIT TABLES (gma_private)
-- ----------------------------------------------------------------------------
CREATE TABLE gma_private.system_bootstrap_state (
  singleton_key boolean PRIMARY KEY DEFAULT true CHECK (singleton_key = true),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  first_admin_staff_id uuid NOT NULL REFERENCES public.staff_profiles(id) ON DELETE RESTRICT,
  locked_by_auth_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  bootstrapped_at timestamptz NOT NULL DEFAULT now(),
  is_locked boolean NOT NULL DEFAULT true CHECK (is_locked = true)
);

CREATE TABLE gma_private.staff_auth_identities (
  staff_id uuid PRIMARY KEY REFERENCES public.staff_profiles(id) ON DELETE CASCADE,
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  auth_user_id uuid NOT NULL UNIQUE REFERENCES auth.users(id) ON DELETE CASCADE,
  username text NOT NULL UNIQUE CHECK (username ~ '^[a-z0-9._-]{3,32}$'),
  internal_auth_email text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE gma_private.learner_pin_credentials (
  learner_id uuid PRIMARY KEY REFERENCES public.learners(id) ON DELETE CASCADE,
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  pin_hash text NOT NULL,
  must_change_pin boolean NOT NULL DEFAULT true,
  pin_session_version bigint NOT NULL DEFAULT 0 CHECK (pin_session_version >= 0),
  failed_attempts integer NOT NULL DEFAULT 0 CHECK (failed_attempts >= 0),
  locked_until timestamptz,
  last_rotated_at timestamptz NOT NULL DEFAULT now(),
  updated_by_staff_id uuid REFERENCES public.staff_profiles(id) ON DELETE SET NULL
);

CREATE TABLE gma_private.auth_rate_limits (
  bucket_key text PRIMARY KEY,
  scope text NOT NULL,
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  window_started_at timestamptz NOT NULL DEFAULT now(),
  locked_until timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_auth_rate_limits_updated_at
  ON gma_private.auth_rate_limits (updated_at);

-- ----------------------------------------------------------------------------
-- 10. NON-FORGEABLE IDENTITY & CALCULATION HELPERS
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.gma_actor_staff_id()
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT sp.id
  FROM public.staff_profiles sp
  WHERE sp.auth_user_id = auth.uid()
    AND sp.status = 'active'
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.gma_actor_school_id()
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT sp.school_id
  FROM public.staff_profiles sp
  WHERE sp.auth_user_id = auth.uid()
    AND sp.status = 'active'
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.gma_actor_role()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT sp.role
  FROM public.staff_profiles sp
  WHERE sp.auth_user_id = auth.uid()
    AND sp.status = 'active'
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.gma_is_active_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.staff_profiles sp
    WHERE sp.auth_user_id = auth.uid()
      AND sp.status = 'active'
      AND sp.role = 'admin'
  );
$$;

CREATE OR REPLACE FUNCTION public.gma_is_active_headteacher()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.staff_profiles sp
    WHERE sp.auth_user_id = auth.uid()
      AND sp.status = 'active'
      AND sp.role = 'headteacher'
  );
$$;

CREATE OR REPLACE FUNCTION public.gma_is_class_teacher(p_class_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.staff_profiles sp
    JOIN public.school_classes sc
      ON sc.id = p_class_id
     AND sc.school_id = sp.school_id
    WHERE sp.auth_user_id = auth.uid()
      AND sp.status = 'active'
      AND (
        sc.class_teacher_staff_id = sp.id
        OR EXISTS (
          SELECT 1
          FROM public.staff_class_assignments sca
          WHERE sca.staff_id = sp.id
            AND sca.class_id = p_class_id
            AND sca.is_class_teacher = true
        )
      )
  );
$$;

CREATE OR REPLACE FUNCTION public.gma_is_assigned_subject_teacher(
  p_class_id uuid,
  p_subject_id uuid
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.staff_profiles sp
    JOIN public.staff_subject_assignments ssa
      ON ssa.staff_id = sp.id
     AND ssa.school_id = sp.school_id
    WHERE sp.auth_user_id = auth.uid()
      AND sp.status = 'active'
      AND ssa.class_id = p_class_id
      AND ssa.subject_id = p_subject_id
  );
$$;

CREATE OR REPLACE FUNCTION public.gma_is_assigned_to_class(p_class_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT public.gma_is_class_teacher(p_class_id)
    OR EXISTS (
      SELECT 1
      FROM public.staff_profiles sp
      JOIN public.staff_subject_assignments ssa
        ON ssa.staff_id = sp.id
       AND ssa.school_id = sp.school_id
      WHERE sp.auth_user_id = auth.uid()
        AND sp.status = 'active'
        AND ssa.class_id = p_class_id
    );
$$;

CREATE OR REPLACE FUNCTION public.gma_resolve_assessment_config(
  p_school_id uuid,
  p_term_id uuid
)
RETURNS public.assessment_configs
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_cfg public.assessment_configs%ROWTYPE;
BEGIN
  SELECT * INTO v_cfg
  FROM public.assessment_configs
  WHERE school_id = p_school_id AND academic_term_id = p_term_id
  LIMIT 1;

  IF v_cfg.id IS NOT NULL THEN
    RETURN v_cfg;
  END IF;

  SELECT * INTO v_cfg
  FROM public.assessment_configs
  WHERE school_id = p_school_id AND academic_year_id IS NULL AND academic_term_id IS NULL
  LIMIT 1;

  IF v_cfg.id IS NULL THEN
    v_cfg.school_id := p_school_id;
    v_cfg.ca_weight := 30;
    v_cfg.exam_weight := 70;
    v_cfg.max_ca_mark := 100;
    v_cfg.max_exam_mark := 100;
    v_cfg.pass_mark := 50;
  END IF;

  RETURN v_cfg;
END;
$$;

CREATE OR REPLACE FUNCTION public.gma_compute_grade(
  p_school_id uuid,
  p_term_id uuid,
  p_final_mark numeric
)
RETURNS TABLE (grade text, descriptor text)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_rounded numeric;
  v_has_term_scale boolean;
BEGIN
  IF p_final_mark IS NULL THEN
    RETURN QUERY SELECT ''::text, 'Unassessed'::text;
    RETURN;
  END IF;

  v_rounded := round(least(100, greatest(0, p_final_mark)));

  SELECT EXISTS (
    SELECT 1 FROM public.grading_scales
    WHERE school_id = p_school_id AND academic_term_id = p_term_id
  ) INTO v_has_term_scale;

  RETURN QUERY
  SELECT gs.grade, gs.descriptor
  FROM public.grading_scales gs
  WHERE gs.school_id = p_school_id
    AND (
      (v_has_term_scale AND gs.academic_term_id = p_term_id)
      OR (NOT v_has_term_scale AND gs.academic_year_id IS NULL AND gs.academic_term_id IS NULL)
    )
    AND v_rounded >= gs.min_score
    AND v_rounded <= gs.max_score
  ORDER BY gs.min_score DESC
  LIMIT 1;

  IF NOT FOUND THEN
    IF v_rounded >= 85 THEN RETURN QUERY SELECT 'A*'::text, 'Distinction'::text;
    ELSIF v_rounded >= 75 THEN RETURN QUERY SELECT 'A'::text, 'Distinction'::text;
    ELSIF v_rounded >= 65 THEN RETURN QUERY SELECT 'B'::text, 'Merit'::text;
    ELSIF v_rounded >= 50 THEN RETURN QUERY SELECT 'C'::text, 'Credit'::text;
    ELSIF v_rounded >= 40 THEN RETURN QUERY SELECT 'D'::text, 'Pass'::text;
    ELSE RETURN QUERY SELECT 'U'::text, 'Ungraded'::text;
    END IF;
  END IF;
END;
$$;

-- ----------------------------------------------------------------------------
-- 11. DATA INTEGRITY, GOVERNANCE & IMMUTABILITY TRIGGERS
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.gma_enforce_audit_immutability()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  RAISE EXCEPTION 'Audit logs are immutable and cannot be updated or deleted.';
END;
$$;

CREATE TRIGGER trg_audit_logs_immutable
  BEFORE UPDATE OR DELETE ON public.audit_logs
  FOR EACH ROW
  EXECUTE FUNCTION public.gma_enforce_audit_immutability();

CREATE OR REPLACE FUNCTION public.gma_guard_staff_profile_mutations()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_remaining_admins integer;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.school_id IS DISTINCT FROM OLD.school_id
       OR NEW.auth_user_id IS DISTINCT FROM OLD.auth_user_id THEN
      IF pg_catalog.current_user NOT IN ('service_role', 'postgres', 'supabase_admin') THEN
        RAISE EXCEPTION 'Protected staff identity bindings can only be modified by server governance functions.';
      END IF;
    END IF;

    IF (NEW.role IS DISTINCT FROM OLD.role
        OR NEW.status IS DISTINCT FROM OLD.status
        OR NEW.username IS DISTINCT FROM OLD.username)
       AND pg_catalog.current_user NOT IN ('service_role', 'postgres', 'supabase_admin') THEN
      RAISE EXCEPTION 'Role, status, and username updates require an authenticated System Administrator governance Edge Function.';
    END IF;

    IF OLD.role = 'admin' AND OLD.status = 'active'
       AND (NEW.role <> 'admin' OR NEW.status <> 'active') THEN
      -- Per-school transaction lock prevents concurrent last-admin demotion/deactivation races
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

CREATE TRIGGER trg_staff_profiles_governance
  BEFORE UPDATE ON public.staff_profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.gma_guard_staff_profile_mutations();

CREATE OR REPLACE FUNCTION public.gma_guard_published_results()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF current_setting('gma.authorized_workflow_rpc', true) IS DISTINCT FROM '1'
     AND pg_catalog.current_user NOT IN ('service_role', 'postgres', 'supabase_admin') THEN
    RAISE EXCEPTION 'Subject results must only be mutated via authorized server workflow RPCs.';
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_subject_results_workflow_guard
  BEFORE INSERT OR UPDATE OR DELETE ON public.subject_results
  FOR EACH ROW
  EXECUTE FUNCTION public.gma_guard_published_results();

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
    IF current_setting('gma.authorized_workflow_rpc', true) IS DISTINCT FROM '1'
       AND pg_catalog.current_user NOT IN ('service_role', 'postgres', 'supabase_admin') THEN
      RAISE EXCEPTION 'Term publication state can only be updated via gma_publish_term_results().';
    END IF;
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_academic_terms_publish_guard
  BEFORE UPDATE ON public.academic_terms
  FOR EACH ROW
  EXECUTE FUNCTION public.gma_guard_academic_term_publish();

CREATE OR REPLACE FUNCTION public.gma_guard_snapshot_immutability()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Published report card snapshots cannot be deleted.';
  END IF;

  IF current_setting('gma.authorized_workflow_rpc', true) IS DISTINCT FROM '1' THEN
    RAISE EXCEPTION 'Published report card snapshots are immutable.';
  END IF;

  IF NEW.learner_id IS DISTINCT FROM OLD.learner_id
     OR NEW.academic_term_id IS DISTINCT FROM OLD.academic_term_id
     OR NEW.publication_version IS DISTINCT FROM OLD.publication_version
     OR NEW.subject_results_snapshot IS DISTINCT FROM OLD.subject_results_snapshot
     OR NEW.assessment_config_snapshot IS DISTINCT FROM OLD.assessment_config_snapshot
     OR NEW.grading_scale_snapshot IS DISTINCT FROM OLD.grading_scale_snapshot
     OR NEW.total_marks IS DISTINCT FROM OLD.total_marks
     OR NEW.average_percentage IS DISTINCT FROM OLD.average_percentage
     OR NEW.class_position IS DISTINCT FROM OLD.class_position
     OR NEW.published_at IS DISTINCT FROM OLD.published_at
     OR NEW.published_by_staff_id IS DISTINCT FROM OLD.published_by_staff_id THEN
    RAISE EXCEPTION 'Immutable historical snapshot payload cannot be overwritten; create a new publication_version instead.';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_report_card_snapshots_immutable
  BEFORE UPDATE OR DELETE ON public.report_card_snapshots
  FOR EACH ROW
  EXECUTE FUNCTION public.gma_guard_snapshot_immutability();

CREATE OR REPLACE FUNCTION public.gma_sync_class_teacher_assignment()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF TG_OP = 'INSERT' OR TG_OP = 'UPDATE' THEN
    IF NEW.is_class_teacher THEN
      UPDATE public.school_classes
      SET class_teacher_staff_id = NEW.staff_id, updated_at = now()
      WHERE id = NEW.class_id AND school_id = NEW.school_id;
    ELSIF TG_OP = 'UPDATE' AND OLD.is_class_teacher AND NOT NEW.is_class_teacher THEN
      UPDATE public.school_classes
      SET class_teacher_staff_id = NULL, updated_at = now()
      WHERE id = NEW.class_id AND class_teacher_staff_id = NEW.staff_id;
    END IF;
    RETURN NEW;
  ELSIF TG_OP = 'DELETE' AND OLD.is_class_teacher THEN
    UPDATE public.school_classes
    SET class_teacher_staff_id = NULL, updated_at = now()
    WHERE id = OLD.class_id AND class_teacher_staff_id = OLD.staff_id;
    RETURN OLD;
  END IF;
  RETURN NULL;
END;
$$;

CREATE TRIGGER trg_sync_class_teacher_assignment
  AFTER INSERT OR UPDATE OR DELETE ON public.staff_class_assignments
  FOR EACH ROW
  EXECUTE FUNCTION public.gma_sync_class_teacher_assignment();

-- ----------------------------------------------------------------------------
-- 12. AUTHORIZED WORKFLOW RPCs (MARKS, SUBMISSION, APPROVAL, CORRECTION,
--     PUBLICATION + SNAPSHOTS, COMMENTS, ATTENDANCE, AUDIT)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.gma_write_audit_log(
  p_action text,
  p_details text,
  p_target_id text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_staff public.staff_profiles%ROWTYPE;
  v_log_id uuid;
BEGIN
  SELECT * INTO v_staff
  FROM public.staff_profiles
  WHERE auth_user_id = auth.uid() AND status = 'active'
  LIMIT 1;

  IF v_staff.id IS NULL THEN
    RAISE EXCEPTION 'Authentication required to write audit log.';
  END IF;

  INSERT INTO public.audit_logs (
    school_id, actor_staff_id, actor_name, actor_role, action, details, target_id
  ) VALUES (
    v_staff.school_id, v_staff.id, v_staff.full_name, v_staff.role, p_action, p_details, p_target_id
  )
  RETURNING id INTO v_log_id;

  RETURN v_log_id;
END;
$$;

-- Teacher/Admin draft mark entry with server-side weighting, grading, and max-mark checks
CREATE OR REPLACE FUNCTION public.gma_save_subject_marks(
  p_class_id uuid,
  p_subject_id uuid,
  p_term_id uuid,
  p_entries jsonb
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_actor public.staff_profiles%ROWTYPE;
  v_term public.academic_terms%ROWTYPE;
  v_cfg public.assessment_configs%ROWTYPE;
  v_item jsonb;
  v_learner_id uuid;
  v_ca numeric;
  v_exam numeric;
  v_final numeric;
  v_grade text;
  v_remarks text;
  v_existing public.subject_results%ROWTYPE;
  v_saved_count integer := 0;
BEGIN
  SELECT * INTO v_actor
  FROM public.staff_profiles
  WHERE auth_user_id = auth.uid() AND status = 'active'
  LIMIT 1;

  IF v_actor.id IS NULL THEN
    RAISE EXCEPTION 'Authenticated active staff account required.';
  END IF;

  IF NOT (v_actor.role = 'admin' OR (v_actor.role = 'teacher' AND public.gma_is_assigned_subject_teacher(p_class_id, p_subject_id))) THEN
    RAISE EXCEPTION 'Access denied: you are not assigned to teach this subject for this class.';
  END IF;

  SELECT * INTO v_term
  FROM public.academic_terms
  WHERE id = p_term_id AND school_id = v_actor.school_id;
  IF v_term.id IS NULL THEN
    RAISE EXCEPTION 'Academic term not found in school boundary.';
  END IF;

  IF jsonb_typeof(p_entries) <> 'array' THEN
    RAISE EXCEPTION 'Marks payload must be a JSON array.';
  END IF;

  v_cfg := public.gma_resolve_assessment_config(v_actor.school_id, v_term.id);
  PERFORM set_config('gma.authorized_workflow_rpc', '1', true);

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_entries)
  LOOP
    v_learner_id := (v_item->>'learnerId')::uuid;
    v_ca := CASE WHEN v_item->>'caMark' IS NULL OR v_item->>'caMark' = '' THEN NULL ELSE (v_item->>'caMark')::numeric END;
    v_exam := CASE WHEN v_item->>'examMark' IS NULL OR v_item->>'examMark' = '' THEN NULL ELSE (v_item->>'examMark')::numeric END;
    v_remarks := coalesce(v_item->>'remarks', '');

    IF v_ca IS NOT NULL AND (v_ca < 0 OR v_ca > v_cfg.max_ca_mark) THEN
      RAISE EXCEPTION 'CA mark % exceeds allowed bounds (0..%).', v_ca, v_cfg.max_ca_mark;
    END IF;
    IF v_exam IS NOT NULL AND (v_exam < 0 OR v_exam > v_cfg.max_exam_mark) THEN
      RAISE EXCEPTION 'Exam mark % exceeds allowed bounds (0..%).', v_exam, v_cfg.max_exam_mark;
    END IF;

    IF NOT EXISTS (
      SELECT 1 FROM public.learners l
      WHERE l.id = v_learner_id AND l.school_id = v_actor.school_id AND l.current_class_id = p_class_id
    ) THEN
      RAISE EXCEPTION 'Learner % does not belong to class % in your school.', v_learner_id, p_class_id;
    END IF;

    -- Verify expected subject enrolment if learner_subject_enrollments exist for class/term
    IF EXISTS (
      SELECT 1 FROM public.learner_subject_enrollments lse
      WHERE lse.learner_id = v_learner_id AND lse.academic_term_id = p_term_id
        AND lse.subject_id = p_subject_id AND lse.status <> 'enrolled'
    ) THEN
      RAISE EXCEPTION 'Learner % is not actively enrolled in subject % for this term.', v_learner_id, p_subject_id;
    END IF;

    IF v_ca IS NULL AND v_exam IS NULL THEN
      v_final := NULL;
      v_grade := '';
    ELSE
      -- Scale raw marks to 100 before weighting if max_ca_mark / max_exam_mark != 100
      v_final := CASE
        WHEN v_ca IS NULL OR v_exam IS NULL THEN NULL::numeric
        ELSE round((
          ((v_ca / v_cfg.max_ca_mark) * 100) * (v_cfg.ca_weight / 100.0) +
          ((v_exam / v_cfg.max_exam_mark) * 100) * (v_cfg.exam_weight / 100.0)
        )::numeric, 1)
      END;
      SELECT g.grade INTO v_grade FROM public.gma_compute_grade(v_actor.school_id, v_term.id, v_final) g;
    END IF;

    SELECT * INTO v_existing
    FROM public.subject_results
    WHERE learner_id = v_learner_id AND subject_id = p_subject_id AND term_id = p_term_id;

    IF v_existing.id IS NOT NULL THEN
      IF v_existing.status IN ('submitted', 'approved', 'published', 'correction_requested') THEN
        RAISE EXCEPTION 'Cannot edit non-draft result (status: %) without authorization workflow.', v_existing.status;
      END IF;

      UPDATE public.subject_results
      SET ca_mark = v_ca,
          exam_mark = v_exam,
          final_mark = v_final,
          grade = coalesce(v_grade, ''),
          subject_teacher_remarks = v_remarks,
          entered_by_staff_id = v_actor.id,
          updated_at = now()
      WHERE id = v_existing.id;
    ELSE
      INSERT INTO public.subject_results (
        school_id, learner_id, class_id, subject_id, academic_year_id, term_id,
        ca_mark, exam_mark, final_mark, grade, subject_teacher_remarks, status, entered_by_staff_id
      ) VALUES (
        v_actor.school_id, v_learner_id, p_class_id, p_subject_id, v_term.academic_year_id, p_term_id,
        v_ca, v_exam, v_final, coalesce(v_grade, ''), v_remarks, 'draft', v_actor.id
      );
    END IF;

    v_saved_count := v_saved_count + 1;
  END LOOP;

  INSERT INTO public.audit_logs (school_id, actor_staff_id, actor_name, actor_role, action, details)
  VALUES (v_actor.school_id, v_actor.id, v_actor.full_name, v_actor.role, 'MARKS_DRAFT_SAVED',
    format('Saved %s draft mark record(s) for class %s, subject %s, term %s.', v_saved_count, p_class_id, p_subject_id, p_term_id));

  RETURN v_saved_count;
END;
$$;

-- Submit marks for Headteacher Approval (verifies ALL expected learners have complete CA + Exam marks)
CREATE OR REPLACE FUNCTION public.gma_submit_class_results(
  p_class_id uuid,
  p_subject_id uuid,
  p_term_id uuid
)
RETURNS public.class_result_submissions
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_actor public.staff_profiles%ROWTYPE;
  v_term public.academic_terms%ROWTYPE;
  v_expected_count integer;
  v_missing_count integer;
  v_submission public.class_result_submissions%ROWTYPE;
BEGIN
  SELECT * INTO v_actor
  FROM public.staff_profiles
  WHERE auth_user_id = auth.uid() AND status = 'active'
  LIMIT 1;

  IF v_actor.id IS NULL THEN
    RAISE EXCEPTION 'Authenticated active staff session required.';
  END IF;

  IF NOT (v_actor.role = 'admin' OR (v_actor.role = 'teacher' AND public.gma_is_assigned_subject_teacher(p_class_id, p_subject_id))) THEN
    RAISE EXCEPTION 'Only assigned Subject Teachers or Administrators may submit marks.';
  END IF;

  SELECT * INTO v_term
  FROM public.academic_terms
  WHERE id = p_term_id AND school_id = v_actor.school_id;
  IF v_term.id IS NULL THEN
    RAISE EXCEPTION 'Academic term not found.';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.class_subjects cs
    WHERE cs.school_id = v_actor.school_id AND cs.class_id = p_class_id
      AND cs.subject_id = p_subject_id AND cs.academic_term_id = p_term_id AND cs.is_active = true
  ) THEN
    RAISE EXCEPTION 'Subject % is not configured in class_subjects for class % and term %.', p_subject_id, p_class_id, p_term_id;
  END IF;

  -- Expected learners = enrolled in learner_subject_enrollments OR active learners in class if compulsory
  WITH expected_learners AS (
    SELECT DISTINCT l.id AS learner_id
    FROM public.learners l
    LEFT JOIN public.learner_subject_enrollments lse
      ON lse.learner_id = l.id
     AND lse.subject_id = p_subject_id
     AND lse.academic_term_id = p_term_id
    JOIN public.class_subjects cs
      ON cs.class_id = l.current_class_id
     AND cs.subject_id = p_subject_id
     AND cs.academic_term_id = p_term_id
     AND cs.is_active = true
    WHERE l.school_id = v_actor.school_id
      AND l.current_class_id = p_class_id
      AND l.status = 'active'
      AND (
        lse.status = 'enrolled'
        OR (lse.id IS NULL AND cs.is_compulsory = true)
      )
  )
  SELECT
    count(*)::integer,
    count(*) FILTER (
      WHERE sr.id IS NULL OR sr.ca_mark IS NULL OR sr.exam_mark IS NULL OR sr.final_mark IS NULL
    )::integer
  INTO v_expected_count, v_missing_count
  FROM expected_learners el
  LEFT JOIN public.subject_results sr
    ON sr.learner_id = el.learner_id
   AND sr.subject_id = p_subject_id
   AND sr.term_id = p_term_id;

  IF v_expected_count = 0 THEN
    RAISE EXCEPTION 'Submission blocked: no enrolled learners expected for this class and subject.';
  END IF;

  IF v_missing_count > 0 THEN
    RAISE EXCEPTION 'Submission blocked: % expected learner(s) have incomplete CA or Exam marks.', v_missing_count;
  END IF;

  PERFORM set_config('gma.authorized_workflow_rpc', '1', true);

  UPDATE public.subject_results
  SET status = 'submitted', updated_at = now()
  WHERE school_id = v_actor.school_id
    AND class_id = p_class_id
    AND subject_id = p_subject_id
    AND term_id = p_term_id
    AND status IN ('draft', 'submitted');

  INSERT INTO public.class_result_submissions (
    school_id, class_id, subject_id, academic_year_id, term_id,
    submitted_by_staff_id, submitted_at, total_learners, completed_learners, status
  ) VALUES (
    v_actor.school_id, p_class_id, p_subject_id, v_term.academic_year_id, p_term_id,
    v_actor.id, now(), v_expected_count, v_expected_count, 'submitted'
  )
  ON CONFLICT (class_id, subject_id, term_id) DO UPDATE
  SET submitted_by_staff_id = EXCLUDED.submitted_by_staff_id,
      submitted_at = now(),
      total_learners = v_expected_count,
      completed_learners = v_expected_count,
      status = 'submitted',
      rejection_reason = NULL
  RETURNING * INTO v_submission;

  INSERT INTO public.audit_logs (school_id, actor_staff_id, actor_name, actor_role, action, details, target_id)
  VALUES (v_actor.school_id, v_actor.id, v_actor.full_name, v_actor.role, 'RESULTS_SUBMITTED',
    format('Submitted class %s subject %s (%s/%s learners complete).', p_class_id, p_subject_id, v_expected_count, v_expected_count),
    v_submission.id::text);

  RETURN v_submission;
END;
$$;

-- Headteacher Approval / Rejection (Teachers cannot invoke; Headteachers approve/reject only, never publish)
CREATE OR REPLACE FUNCTION public.gma_review_submission(
  p_submission_id uuid,
  p_approve boolean,
  p_comments text DEFAULT NULL
)
RETURNS public.class_result_submissions
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_actor public.staff_profiles%ROWTYPE;
  v_subm public.class_result_submissions%ROWTYPE;
  v_updated public.class_result_submissions%ROWTYPE;
BEGIN
  SELECT * INTO v_actor
  FROM public.staff_profiles
  WHERE auth_user_id = auth.uid() AND status = 'active' AND role = 'headteacher'
  LIMIT 1;

  IF v_actor.id IS NULL THEN
    RAISE EXCEPTION 'Only an active Headteacher may approve or reject subject submissions.';
  END IF;

  SELECT * INTO v_subm
  FROM public.class_result_submissions
  WHERE id = p_submission_id AND school_id = v_actor.school_id;

  IF v_subm.id IS NULL THEN
    RAISE EXCEPTION 'Submission record not found in school boundary.';
  END IF;

  IF v_subm.status NOT IN ('submitted', 'correction_requested') THEN
    RAISE EXCEPTION 'Only submitted or correction-pending submissions may be reviewed (current: %).', v_subm.status;
  END IF;

  IF NOT p_approve AND char_length(btrim(coalesce(p_comments, ''))) < 3 THEN
    RAISE EXCEPTION 'Rejection reason is required.';
  END IF;

  PERFORM set_config('gma.authorized_workflow_rpc', '1', true);

  IF p_approve THEN
    UPDATE public.class_result_submissions
    SET status = 'approved',
        approved_by_staff_id = v_actor.id,
        approved_at = now(),
        headteacher_comments = nullif(btrim(coalesce(p_comments, '')), ''),
        rejection_reason = NULL
    WHERE id = v_subm.id
    RETURNING * INTO v_updated;

    UPDATE public.subject_results
    SET status = 'approved', updated_at = now()
    WHERE school_id = v_actor.school_id
      AND class_id = v_subm.class_id
      AND subject_id = v_subm.subject_id
      AND term_id = v_subm.term_id;

    INSERT INTO public.audit_logs (school_id, actor_staff_id, actor_name, actor_role, action, details, target_id)
    VALUES (v_actor.school_id, v_actor.id, v_actor.full_name, v_actor.role, 'RESULTS_APPROVED',
      format('Headteacher approved submission %s.', v_subm.id), v_subm.id::text);
  ELSE
    UPDATE public.class_result_submissions
    SET status = 'rejected',
        rejection_reason = btrim(p_comments)
    WHERE id = v_subm.id
    RETURNING * INTO v_updated;

    UPDATE public.subject_results
    SET status = 'draft', updated_at = now()
    WHERE school_id = v_actor.school_id
      AND class_id = v_subm.class_id
      AND subject_id = v_subm.subject_id
      AND term_id = v_subm.term_id
      AND status <> 'published';

    INSERT INTO public.audit_logs (school_id, actor_staff_id, actor_name, actor_role, action, details, target_id)
    VALUES (v_actor.school_id, v_actor.id, v_actor.full_name, v_actor.role, 'RESULTS_REJECTED',
      format('Headteacher rejected submission %s. Reason: %s', v_subm.id, btrim(p_comments)), v_subm.id::text);
  END IF;

  RETURN v_updated;
END;
$$;

-- Correction request & Headteacher authorization (requires mandatory reapproval before publication)
CREATE OR REPLACE FUNCTION public.gma_request_correction(
  p_subject_result_id uuid,
  p_new_ca_mark numeric,
  p_new_exam_mark numeric,
  p_reason text
)
RETURNS public.correction_requests
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_actor public.staff_profiles%ROWTYPE;
  v_res public.subject_results%ROWTYPE;
  v_cfg public.assessment_configs%ROWTYPE;
  v_req public.correction_requests%ROWTYPE;
BEGIN
  SELECT * INTO v_actor
  FROM public.staff_profiles
  WHERE auth_user_id = auth.uid() AND status = 'active'
  LIMIT 1;

  IF v_actor.id IS NULL THEN
    RAISE EXCEPTION 'Authenticated active staff session required.';
  END IF;

  SELECT * INTO v_res
  FROM public.subject_results
  WHERE id = p_subject_result_id AND school_id = v_actor.school_id;

  IF v_res.id IS NULL THEN
    RAISE EXCEPTION 'Target result record not found.';
  END IF;

  IF NOT (
    v_actor.role = 'admin'
    OR public.gma_is_assigned_subject_teacher(v_res.class_id, v_res.subject_id)
    OR public.gma_is_class_teacher(v_res.class_id)
  ) THEN
    RAISE EXCEPTION 'Access denied: not authorized to request corrections for this subject/class.';
  END IF;

  IF char_length(btrim(coalesce(p_reason, ''))) < 5 THEN
    RAISE EXCEPTION 'Correction reason must be at least 5 characters.';
  END IF;

  v_cfg := public.gma_resolve_assessment_config(v_actor.school_id, v_res.term_id);
  IF p_new_ca_mark < 0 OR p_new_ca_mark > v_cfg.max_ca_mark
     OR p_new_exam_mark < 0 OR p_new_exam_mark > v_cfg.max_exam_mark THEN
    RAISE EXCEPTION 'Amended marks exceed configured max marks (CA <= %, Exam <= %).', v_cfg.max_ca_mark, v_cfg.max_exam_mark;
  END IF;

  INSERT INTO public.correction_requests (
    school_id, subject_result_id, learner_id, class_id, subject_id, term_id,
    old_ca_mark, old_exam_mark, new_ca_mark, new_exam_mark,
    reason, requested_by_staff_id, status
  ) VALUES (
    v_actor.school_id, v_res.id, v_res.learner_id, v_res.class_id, v_res.subject_id, v_res.term_id,
    v_res.ca_mark, v_res.exam_mark, p_new_ca_mark, p_new_exam_mark,
    btrim(p_reason), v_actor.id, 'pending'
  )
  RETURNING * INTO v_req;

  INSERT INTO public.audit_logs (school_id, actor_staff_id, actor_name, actor_role, action, details, target_id)
  VALUES (v_actor.school_id, v_actor.id, v_actor.full_name, v_actor.role, 'CORRECTION_REQUESTED',
    format('Requested correction on result %s: Old (%s/%s) -> New (%s/%s). Reason: %s',
      v_res.id, v_res.ca_mark, v_res.exam_mark, p_new_ca_mark, p_new_exam_mark, btrim(p_reason)),
    v_req.id::text);

  RETURN v_req;
END;
$$;

CREATE OR REPLACE FUNCTION public.gma_authorize_correction(
  p_correction_id uuid,
  p_authorize boolean,
  p_rejection_reason text DEFAULT NULL
)
RETURNS public.correction_requests
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_actor public.staff_profiles%ROWTYPE;
  v_corr public.correction_requests%ROWTYPE;
  v_cfg public.assessment_configs%ROWTYPE;
  v_final numeric;
  v_grade text;
  v_updated public.correction_requests%ROWTYPE;
BEGIN
  SELECT * INTO v_actor
  FROM public.staff_profiles
  WHERE auth_user_id = auth.uid() AND status = 'active' AND role = 'headteacher'
  LIMIT 1;

  IF v_actor.id IS NULL THEN
    RAISE EXCEPTION 'Only an active Headteacher may authorize or reject mark corrections.';
  END IF;

  SELECT * INTO v_corr
  FROM public.correction_requests
  WHERE id = p_correction_id AND school_id = v_actor.school_id;

  IF v_corr.id IS NULL OR v_corr.status <> 'pending' THEN
    RAISE EXCEPTION 'Pending correction request not found.';
  END IF;

  IF NOT p_authorize THEN
    IF char_length(btrim(coalesce(p_rejection_reason, ''))) < 3 THEN
      RAISE EXCEPTION 'Rejection reason is required.';
    END IF;

    UPDATE public.correction_requests
    SET status = 'rejected', rejection_reason = btrim(p_rejection_reason)
    WHERE id = v_corr.id
    RETURNING * INTO v_updated;

    INSERT INTO public.audit_logs (school_id, actor_staff_id, actor_name, actor_role, action, details, target_id)
    VALUES (v_actor.school_id, v_actor.id, v_actor.full_name, v_actor.role, 'CORRECTION_REJECTED',
      format('Rejected correction %s. Reason: %s', v_corr.id, btrim(p_rejection_reason)), v_corr.id::text);
    RETURN v_updated;
  END IF;

  v_cfg := public.gma_resolve_assessment_config(v_actor.school_id, v_corr.term_id);
  v_final := round((
    ((v_corr.new_ca_mark / v_cfg.max_ca_mark) * 100) * (v_cfg.ca_weight / 100.0) +
    ((v_corr.new_exam_mark / v_cfg.max_exam_mark) * 100) * (v_cfg.exam_weight / 100.0)
  )::numeric, 1);
  SELECT g.grade INTO v_grade FROM public.gma_compute_grade(v_actor.school_id, v_corr.term_id, v_final) g;

  PERFORM set_config('gma.authorized_workflow_rpc', '1', true);

  UPDATE public.correction_requests
  SET status = 'authorized',
      authorized_by_staff_id = v_actor.id,
      authorized_at = now()
  WHERE id = v_corr.id
  RETURNING * INTO v_updated;

  -- Apply amended marks and force re-approval via class_result_submissions.status = 'submitted'
  UPDATE public.subject_results
  SET ca_mark = v_corr.new_ca_mark,
      exam_mark = v_corr.new_exam_mark,
      final_mark = v_final,
      grade = v_grade,
      status = 'submitted',
      updated_at = now()
  WHERE id = v_corr.subject_result_id;

  UPDATE public.class_result_submissions
  SET status = 'submitted',
      approved_by_staff_id = NULL,
      approved_at = NULL
  WHERE school_id = v_actor.school_id
    AND class_id = v_corr.class_id
    AND subject_id = v_corr.subject_id
    AND term_id = v_corr.term_id;

  INSERT INTO public.audit_logs (school_id, actor_staff_id, actor_name, actor_role, action, details, target_id)
  VALUES (v_actor.school_id, v_actor.id, v_actor.full_name, v_actor.role, 'CORRECTION_AUTHORIZED',
    format('Authorized mark amendment %s (%s/%s -> %s/%s). Submission transitioned to submitted for mandatory reapproval.',
      v_corr.id, v_corr.old_ca_mark, v_corr.old_exam_mark, v_corr.new_ca_mark, v_corr.new_exam_mark),
    v_corr.id::text);

  RETURN v_updated;
END;
$$;

-- Terminal comments separated strictly by role
CREATE OR REPLACE FUNCTION public.gma_save_class_teacher_comment(
  p_learner_id uuid,
  p_term_id uuid,
  p_comment text
)
RETURNS public.terminal_comments
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_actor public.staff_profiles%ROWTYPE;
  v_learner public.learners%ROWTYPE;
  v_term public.academic_terms%ROWTYPE;
  v_saved public.terminal_comments%ROWTYPE;
BEGIN
  SELECT * INTO v_actor
  FROM public.staff_profiles
  WHERE auth_user_id = auth.uid() AND status = 'active'
  LIMIT 1;

  IF v_actor.id IS NULL THEN
    RAISE EXCEPTION 'Authenticated active staff session required.';
  END IF;

  SELECT * INTO v_learner FROM public.learners WHERE id = p_learner_id AND school_id = v_actor.school_id;
  SELECT * INTO v_term FROM public.academic_terms WHERE id = p_term_id AND school_id = v_actor.school_id;
  IF v_learner.id IS NULL OR v_term.id IS NULL THEN
    RAISE EXCEPTION 'Learner or term not found in school boundary.';
  END IF;

  IF NOT (v_actor.role = 'admin' OR (v_actor.role = 'teacher' AND public.gma_is_class_teacher(v_learner.current_class_id))) THEN
    RAISE EXCEPTION 'Only the assigned Class Teacher or Administrator may record class teacher comments.';
  END IF;

  INSERT INTO public.terminal_comments (
    school_id, learner_id, academic_year_id, term_id,
    class_teacher_comment, class_teacher_staff_id, class_teacher_name, class_teacher_signed_date, updated_at
  ) VALUES (
    v_actor.school_id, v_learner.id, v_term.academic_year_id, v_term.id,
    btrim(coalesce(p_comment, '')), v_actor.id, v_actor.full_name, current_date, now()
  )
  ON CONFLICT (learner_id, term_id) DO UPDATE
  SET class_teacher_comment = EXCLUDED.class_teacher_comment,
      class_teacher_staff_id = v_actor.id,
      class_teacher_name = v_actor.full_name,
      class_teacher_signed_date = current_date,
      updated_at = now()
  RETURNING * INTO v_saved;

  INSERT INTO public.audit_logs (school_id, actor_staff_id, actor_name, actor_role, action, details, target_id)
  VALUES (v_actor.school_id, v_actor.id, v_actor.full_name, v_actor.role, 'CLASS_TEACHER_COMMENT_UPDATED',
    format('Recorded class teacher comment for learner %s (%s).', v_learner.student_id, v_term.name), v_learner.id::text);

  RETURN v_saved;
END;
$$;

CREATE OR REPLACE FUNCTION public.gma_save_headteacher_comment(
  p_learner_id uuid,
  p_term_id uuid,
  p_comment text
)
RETURNS public.terminal_comments
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_actor public.staff_profiles%ROWTYPE;
  v_learner public.learners%ROWTYPE;
  v_term public.academic_terms%ROWTYPE;
  v_saved public.terminal_comments%ROWTYPE;
BEGIN
  SELECT * INTO v_actor
  FROM public.staff_profiles
  WHERE auth_user_id = auth.uid() AND status = 'active' AND role = 'headteacher'
  LIMIT 1;

  IF v_actor.id IS NULL THEN
    RAISE EXCEPTION 'Only an active Headteacher may record headteacher comments.';
  END IF;

  SELECT * INTO v_learner FROM public.learners WHERE id = p_learner_id AND school_id = v_actor.school_id;
  SELECT * INTO v_term FROM public.academic_terms WHERE id = p_term_id AND school_id = v_actor.school_id;
  IF v_learner.id IS NULL OR v_term.id IS NULL THEN
    RAISE EXCEPTION 'Learner or term not found in school boundary.';
  END IF;

  INSERT INTO public.terminal_comments (
    school_id, learner_id, academic_year_id, term_id,
    headteacher_comment, headteacher_staff_id, headteacher_name, headteacher_signed_date, updated_at
  ) VALUES (
    v_actor.school_id, v_learner.id, v_term.academic_year_id, v_term.id,
    btrim(coalesce(p_comment, '')), v_actor.id, v_actor.full_name, current_date, now()
  )
  ON CONFLICT (learner_id, term_id) DO UPDATE
  SET headteacher_comment = EXCLUDED.headteacher_comment,
      headteacher_staff_id = v_actor.id,
      headteacher_name = v_actor.full_name,
      headteacher_signed_date = current_date,
      updated_at = now()
  RETURNING * INTO v_saved;

  INSERT INTO public.audit_logs (school_id, actor_staff_id, actor_name, actor_role, action, details, target_id)
  VALUES (v_actor.school_id, v_actor.id, v_actor.full_name, v_actor.role, 'HEADTEACHER_COMMENT_UPDATED',
    format('Recorded headteacher endorsement for learner %s (%s).', v_learner.student_id, v_term.name), v_learner.id::text);

  RETURN v_saved;
END;
$$;

-- Attendance upsert (authoritative RPC; enforces actual class enrolment & audit trail)
CREATE OR REPLACE FUNCTION public.gma_upsert_attendance(
  p_learner_id uuid,
  p_term_id uuid,
  p_days_present integer,
  p_days_absent integer,
  p_allow_correction boolean DEFAULT false,
  p_correction_reason text DEFAULT NULL
)
RETURNS public.attendance_records
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_actor public.staff_profiles%ROWTYPE;
  v_learner public.learners%ROWTYPE;
  v_term public.academic_terms%ROWTYPE;
  v_existing public.attendance_records%ROWTYPE;
  v_saved public.attendance_records%ROWTYPE;
BEGIN
  SELECT * INTO v_actor
  FROM public.staff_profiles
  WHERE auth_user_id = auth.uid() AND status = 'active'
  LIMIT 1;

  IF v_actor.id IS NULL THEN
    RAISE EXCEPTION 'Authenticated active staff session required.';
  END IF;

  IF p_days_present < 0 OR p_days_absent < 0 THEN
    RAISE EXCEPTION 'Attendance days must be non-negative integers.';
  END IF;

  SELECT * INTO v_learner FROM public.learners WHERE id = p_learner_id AND school_id = v_actor.school_id;
  IF v_learner.id IS NULL THEN
    RAISE EXCEPTION 'Learner not found within school boundary.';
  END IF;

  SELECT * INTO v_term FROM public.academic_terms WHERE id = p_term_id AND school_id = v_actor.school_id;
  IF v_term.id IS NULL THEN
    RAISE EXCEPTION 'Academic term not found within school boundary.';
  END IF;

  IF NOT (
    v_actor.role = 'admin'
    OR (v_actor.role = 'teacher' AND public.gma_is_class_teacher(v_learner.current_class_id))
  ) THEN
    RAISE EXCEPTION 'Only System Administrators or the assigned Class Teacher of the learner''s actual class may record attendance.';
  END IF;

  SELECT * INTO v_existing
  FROM public.attendance_records
  WHERE learner_id = p_learner_id AND term_id = p_term_id;

  IF v_existing.id IS NOT NULL THEN
    IF NOT p_allow_correction THEN
      RAISE EXCEPTION 'Duplicate attendance record blocked for learner and term.';
    END IF;
    IF char_length(btrim(coalesce(p_correction_reason, ''))) = 0 THEN
      RAISE EXCEPTION 'Correction reason is required when amending existing attendance.';
    END IF;

    UPDATE public.attendance_records
    SET days_present = p_days_present,
        days_absent = p_days_absent,
        class_id = v_learner.current_class_id,
        recorded_by_staff_id = v_actor.id,
        recorded_by_name = v_actor.full_name,
        correction_reason = btrim(p_correction_reason),
        updated_at = now()
    WHERE id = v_existing.id
    RETURNING * INTO v_saved;

    INSERT INTO public.audit_logs (
      school_id, actor_staff_id, actor_name, actor_role, action, details, target_id
    ) VALUES (
      v_actor.school_id, v_actor.id, v_actor.full_name, v_actor.role, 'ATTENDANCE_CORRECTED',
      format(
        'Corrected attendance for %s (%s): Present %s->%s, Absent %s->%s. Reason: %s',
        v_learner.first_name || ' ' || v_learner.last_name, v_learner.student_id,
        v_existing.days_present, p_days_present, v_existing.days_absent, p_days_absent,
        btrim(p_correction_reason)
      ),
      v_saved.id::text
    );
  ELSE
    INSERT INTO public.attendance_records (
      school_id, learner_id, academic_year_id, term_id, class_id,
      days_present, days_absent, recorded_by_staff_id, recorded_by_name
    ) VALUES (
      v_actor.school_id, v_learner.id, v_term.academic_year_id, v_term.id, v_learner.current_class_id,
      p_days_present, p_days_absent, v_actor.id, v_actor.full_name
    )
    RETURNING * INTO v_saved;

    INSERT INTO public.audit_logs (
      school_id, actor_staff_id, actor_name, actor_role, action, details, target_id
    ) VALUES (
      v_actor.school_id, v_actor.id, v_actor.full_name, v_actor.role, 'ATTENDANCE_RECORDED',
      format(
        'Recorded attendance for %s (%s): %s present, %s absent (%s total).',
        v_learner.first_name || ' ' || v_learner.last_name, v_learner.student_id,
        p_days_present, p_days_absent, p_days_present + p_days_absent
      ),
      v_saved.id::text
    );
  END IF;

  RETURN v_saved;
END;
$$;

-- Publication & Immutable Snapshot Generator (Admin-only; verifies 100% completeness & approvals)
CREATE OR REPLACE FUNCTION public.gma_publish_term_results(
  p_term_id uuid,
  p_publish boolean,
  p_amendment_reason text DEFAULT NULL
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_actor public.staff_profiles%ROWTYPE;
  v_term public.academic_terms%ROWTYPE;
  v_year public.academic_years%ROWTYPE;
  v_cfg public.assessment_configs%ROWTYPE;
  v_scale_json jsonb;
  v_cfg_json jsonb;
  v_expected_cs_count integer;
  v_unapproved_cs_count integer;
  v_pending_corr_count integer;
  v_incomplete_marks_count integer;
  v_snapshot_count integer := 0;
  v_rec record;
  v_next_ver integer;
BEGIN
  SELECT * INTO v_actor
  FROM public.staff_profiles
  WHERE auth_user_id = auth.uid() AND status = 'active' AND role = 'admin'
  LIMIT 1;

  IF v_actor.id IS NULL THEN
    RAISE EXCEPTION 'Only an active System Administrator may publish or retract term results.';
  END IF;

  SELECT * INTO v_term
  FROM public.academic_terms
  WHERE id = p_term_id AND school_id = v_actor.school_id;
  IF v_term.id IS NULL THEN
    RAISE EXCEPTION 'Academic term not found in school boundary.';
  END IF;

  SELECT * INTO v_year FROM public.academic_years WHERE id = v_term.academic_year_id;
  PERFORM set_config('gma.authorized_workflow_rpc', '1', true);

  IF NOT p_publish THEN
    UPDATE public.academic_terms
    SET results_published = false, updated_at = now()
    WHERE id = v_term.id;

    UPDATE public.class_result_submissions
    SET status = 'approved'
    WHERE term_id = v_term.id AND school_id = v_actor.school_id AND status = 'published';

    UPDATE public.subject_results
    SET status = 'approved', updated_at = now()
    WHERE term_id = v_term.id AND school_id = v_actor.school_id AND status = 'published';

    UPDATE public.report_card_snapshots
    SET is_current = false,
        status = 'retracted',
        superseded_at = now(),
        amendment_reason = coalesce(nullif(btrim(p_amendment_reason), ''), 'Term unpublished by administrator')
    WHERE academic_term_id = v_term.id
      AND school_id = v_actor.school_id
      AND is_current = true
      AND status = 'published';

    INSERT INTO public.audit_logs (school_id, actor_staff_id, actor_name, actor_role, action, details, target_id)
    VALUES (v_actor.school_id, v_actor.id, v_actor.full_name, v_actor.role, 'RESULTS_UNPUBLISHED',
      format('Retracted published results for %s.', v_term.name), v_term.id::text);
    RETURN 0;
  END IF;

  -- Gate 1: At least one expected class-subject must exist
  SELECT count(*)::integer INTO v_expected_cs_count
  FROM public.class_subjects cs
  WHERE cs.school_id = v_actor.school_id AND cs.academic_term_id = v_term.id AND cs.is_active = true;

  IF v_expected_cs_count = 0 THEN
    RAISE EXCEPTION 'Publication blocked: no class_subjects are configured for term %.', v_term.name;
  END IF;

  -- Gate 2: Every expected class-subject must have an approved/published submission
  SELECT count(*)::integer INTO v_unapproved_cs_count
  FROM public.class_subjects cs
  LEFT JOIN public.class_result_submissions crs
    ON crs.class_id = cs.class_id AND crs.subject_id = cs.subject_id AND crs.term_id = cs.academic_term_id
  WHERE cs.school_id = v_actor.school_id
    AND cs.academic_term_id = v_term.id
    AND cs.is_active = true
    AND coalesce(crs.status, 'missing') NOT IN ('approved', 'published');

  IF v_unapproved_cs_count > 0 THEN
    RAISE EXCEPTION 'Publication blocked: % expected class-subject submission(s) are missing, submitted, or rejected.', v_unapproved_cs_count;
  END IF;

  -- Gate 3: No pending corrections allowed
  SELECT count(*)::integer INTO v_pending_corr_count
  FROM public.correction_requests cr
  WHERE cr.school_id = v_actor.school_id AND cr.term_id = v_term.id AND cr.status = 'pending';

  IF v_pending_corr_count > 0 THEN
    RAISE EXCEPTION 'Publication blocked: % pending correction request(s) remain unresolved.', v_pending_corr_count;
  END IF;

  -- Gate 4: Every expected learner-subject enrolment must have complete approved CA & Exam marks
  WITH expected_pairs AS (
    SELECT l.id AS learner_id, l.current_class_id AS class_id, cs.subject_id
    FROM public.learners l
    JOIN public.class_subjects cs
      ON cs.class_id = l.current_class_id AND cs.academic_term_id = v_term.id AND cs.is_active = true
    LEFT JOIN public.learner_subject_enrollments lse
      ON lse.learner_id = l.id AND lse.subject_id = cs.subject_id AND lse.academic_term_id = v_term.id
    WHERE l.school_id = v_actor.school_id AND l.status = 'active'
      AND (lse.status = 'enrolled' OR (lse.id IS NULL AND cs.is_compulsory = true))
  )
  SELECT count(*)::integer INTO v_incomplete_marks_count
  FROM expected_pairs ep
  LEFT JOIN public.subject_results sr
    ON sr.learner_id = ep.learner_id AND sr.subject_id = ep.subject_id AND sr.term_id = v_term.id
  WHERE sr.id IS NULL
     OR sr.ca_mark IS NULL
     OR sr.exam_mark IS NULL
     OR sr.final_mark IS NULL
     OR sr.status NOT IN ('approved', 'published');

  IF v_incomplete_marks_count > 0 THEN
    RAISE EXCEPTION 'Publication blocked: % expected learner-subject mark(s) are missing or unapproved.', v_incomplete_marks_count;
  END IF;

  -- Freeze configuration and scale snapshots
  v_cfg := public.gma_resolve_assessment_config(v_actor.school_id, v_term.id);
  v_cfg_json := jsonb_build_object(
    'caWeight', v_cfg.ca_weight,
    'examWeight', v_cfg.exam_weight,
    'maxCaMark', v_cfg.max_ca_mark,
    'maxExamMark', v_cfg.max_exam_mark,
    'passMark', v_cfg.pass_mark
  );

  WITH approved_grades(grade, min_score, max_score, default_gpa_point, default_descriptor, sort_order) AS (
    VALUES
      ('A*', 85, 100, 1, 'Distinction - Exceptional Mastery', 1),
      ('A', 75, 84, 1, 'Distinction - Excellent Standard', 2),
      ('B', 65, 74, 2, 'Merit - Above Average Competence', 3),
      ('C', 50, 64, 3, 'Credit - Satisfactory Pass', 4),
      ('D', 40, 49, 4, 'Pass - Needs Targeted Remediation', 5),
      ('U', 0, 39, 5, 'Ungraded - Significant Support Required', 6)
  )
  SELECT jsonb_agg(
    jsonb_build_object(
      'grade', approved.grade,
      'minMark', approved.min_score,
      'maxMark', approved.max_score,
      'gpaPoint', coalesce(configured.gpa_point, approved.default_gpa_point),
      'descriptor', coalesce(configured.descriptor, approved.default_descriptor)
    ) ORDER BY approved.sort_order
  ) INTO v_scale_json
  FROM approved_grades approved
  LEFT JOIN LATERAL (
    SELECT gs.gpa_point, gs.descriptor
    FROM public.grading_scales gs
    WHERE gs.school_id = v_actor.school_id
      AND gs.grade = approved.grade
      AND (
        gs.academic_term_id = v_term.id
        OR (
          NOT EXISTS (
            SELECT 1 FROM public.grading_scales gs2
            WHERE gs2.school_id = v_actor.school_id AND gs2.academic_term_id = v_term.id
          )
          AND gs.academic_year_id IS NULL
          AND gs.academic_term_id IS NULL
        )
      )
    LIMIT 1
  ) configured ON true;

  -- Promote approved records to published
  UPDATE public.academic_terms
  SET results_published = true,
      published_at = now(),
      published_by_staff_id = v_actor.id,
      updated_at = now()
  WHERE id = v_term.id;

  UPDATE public.class_result_submissions
  SET status = 'published', published_at = now()
  WHERE term_id = v_term.id AND school_id = v_actor.school_id AND status = 'approved';

  UPDATE public.subject_results
  SET status = 'published', updated_at = now()
  WHERE term_id = v_term.id AND school_id = v_actor.school_id AND status = 'approved';

  -- Mark any existing current snapshots superseded while keeping history intact
  UPDATE public.report_card_snapshots
  SET is_current = false,
      status = 'superseded',
      superseded_at = now(),
      amendment_reason = coalesce(nullif(btrim(p_amendment_reason), ''), 'Republished after authorized updates')
  WHERE academic_term_id = v_term.id
    AND school_id = v_actor.school_id
    AND is_current = true
    AND status = 'published';

  -- Generate immutable report card snapshots ranked across ALL expected subjects
  FOR v_rec IN
    WITH learner_expected AS (
      SELECT
        l.id AS learner_id,
        l.student_id,
        l.first_name || ' ' || l.last_name AS learner_full_name,
        l.gender,
        l.current_class_id AS class_id,
        sc.name AS class_name,
        sc.grade_level,
        count(DISTINCT cs.subject_id)::integer AS expected_count,
        count(DISTINCT sr.id)::integer AS completed_count,
        coalesce(sum(sr.final_mark), 0) AS total_marks,
        round(avg(sr.final_mark)::numeric, 1) AS avg_pct
      FROM public.learners l
      JOIN public.school_classes sc ON sc.id = l.current_class_id
      JOIN public.class_subjects cs
        ON cs.class_id = l.current_class_id AND cs.academic_term_id = v_term.id AND cs.is_active = true
      LEFT JOIN public.learner_subject_enrollments lse
        ON lse.learner_id = l.id AND lse.subject_id = cs.subject_id AND lse.academic_term_id = v_term.id
      JOIN public.subject_results sr
        ON sr.learner_id = l.id AND sr.subject_id = cs.subject_id AND sr.term_id = v_term.id
      WHERE l.school_id = v_actor.school_id
        AND l.status = 'active'
        AND (lse.status = 'enrolled' OR (lse.id IS NULL AND cs.is_compulsory = true))
      GROUP BY l.id, l.student_id, l.first_name, l.last_name, l.gender, l.current_class_id, sc.name, sc.grade_level
    ),
    ranked AS (
      SELECT
        le.*,
        rank() OVER (PARTITION BY le.class_id ORDER BY le.avg_pct DESC)::integer AS class_pos,
        count(*) OVER (PARTITION BY le.class_id)::integer AS class_total,
        (count(*) OVER (PARTITION BY le.class_id, le.avg_pct) > 1) AS is_tied
      FROM learner_expected le
    )
    SELECT r.* FROM ranked r
  LOOP
    SELECT coalesce(max(publication_version), 0) + 1 INTO v_next_ver
    FROM public.report_card_snapshots
    WHERE learner_id = v_rec.learner_id AND academic_term_id = v_term.id;

    INSERT INTO public.report_card_snapshots (
      school_id, learner_id, academic_year_id, academic_term_id, class_id,
      publication_version, is_current, status,
      student_id_snapshot, learner_full_name, gender_snapshot, class_name_snapshot, grade_level_snapshot,
      academic_year_name, academic_term_name,
      assessment_config_snapshot, grading_scale_snapshot, subject_results_snapshot,
      expected_subject_count, completed_subject_count, is_complete,
      total_marks, average_percentage, class_position, total_learners_in_class, position_suffix,
      attendance_recorded, days_present, days_absent, term_total_days,
      class_teacher_comment, class_teacher_name, class_teacher_signed_date,
      headteacher_comment, headteacher_name, headteacher_signed_date,
      verification_code, published_at, published_by_staff_id, published_by_name, approving_authorities
    )
    SELECT
      v_actor.school_id,
      v_rec.learner_id,
      v_year.id,
      v_term.id,
      v_rec.class_id,
      v_next_ver,
      true,
      'published',
      v_rec.student_id,
      v_rec.learner_full_name,
      v_rec.gender,
      v_rec.class_name,
      v_rec.grade_level,
      v_year.name,
      v_term.name,
      v_cfg_json,
      v_scale_json,
      (
        SELECT coalesce(jsonb_agg(
          jsonb_build_object(
            'subjectName', ranked.subject_name,
            'subjectCode', ranked.subject_code,
            'caMark', ranked.ca_mark,
            'examMark', ranked.exam_mark,
            'finalMark', ranked.final_mark,
            'grade', ranked.grade,
            'descriptor', coalesce((SELECT g.descriptor FROM public.gma_compute_grade(v_actor.school_id, v_term.id, ranked.final_mark) g), ''),
            'subjectRank', ranked.subject_rank,
            'subjectRankTied', ranked.subject_rank_tied,
            'totalInClass', ranked.total_in_class,
            'classAverage', ranked.class_average,
            'teacherRemark', ranked.subject_teacher_remarks
          ) ORDER BY ranked.subject_name
        ), '[]'::jsonb)
        FROM (
          SELECT
            sr.learner_id,
            sr.subject_id,
            sub.name AS subject_name,
            sub.code AS subject_code,
            sr.ca_mark,
            sr.exam_mark,
            sr.final_mark,
            sr.grade,
            sr.subject_teacher_remarks,
            rank() OVER (PARTITION BY sr.class_id, sr.subject_id ORDER BY sr.final_mark DESC)::integer AS subject_rank,
            (count(*) OVER (PARTITION BY sr.class_id, sr.subject_id, sr.final_mark) > 1) AS subject_rank_tied,
            count(*) OVER (PARTITION BY sr.class_id, sr.subject_id)::integer AS total_in_class,
            round(avg(sr.final_mark) OVER (PARTITION BY sr.class_id, sr.subject_id)::numeric, 1) AS class_average
          FROM public.subject_results sr
          JOIN public.subjects sub ON sub.id = sr.subject_id
          JOIN public.class_subjects cs
            ON cs.class_id = sr.class_id
           AND cs.subject_id = sr.subject_id
           AND cs.academic_term_id = v_term.id
           AND cs.is_active = true
          LEFT JOIN public.learner_subject_enrollments lse
            ON lse.learner_id = sr.learner_id
           AND lse.subject_id = sr.subject_id
           AND lse.academic_term_id = v_term.id
          WHERE sr.class_id = v_rec.class_id
            AND sr.term_id = v_term.id
            AND sr.status = 'published'
            AND (lse.status = 'enrolled' OR (lse.id IS NULL AND cs.is_compulsory = true))
        ) ranked
        WHERE ranked.learner_id = v_rec.learner_id
      ),
      v_rec.expected_count,
      v_rec.completed_count,
      true,
      v_rec.total_marks,
      v_rec.avg_pct,
      v_rec.class_pos,
      v_rec.class_total,
      v_rec.class_pos::text || CASE WHEN v_rec.is_tied THEN ' (tied)' ELSE '' END,
      (att.id IS NOT NULL),
      coalesce(att.days_present, 0),
      coalesce(att.days_absent, 0),
      coalesce(att.term_total_days, v_term.total_days, 0),
      coalesce(tc.class_teacher_comment, ''),
      coalesce(tc.class_teacher_name, ''),
      tc.class_teacher_signed_date,
      coalesce(tc.headteacher_comment, ''),
      coalesce(tc.headteacher_name, ''),
      tc.headteacher_signed_date,
      format('GMA-VERIFY-V%s-%s-%s', v_next_ver, right(v_term.id::text, 4), v_rec.student_id),
      now(),
      v_actor.id,
      v_actor.full_name,
      (
        SELECT coalesce(jsonb_agg(DISTINCT sp.full_name), '[]'::jsonb)
        FROM public.class_result_submissions crs
        JOIN public.staff_profiles sp ON sp.id = crs.approved_by_staff_id
        WHERE crs.class_id = v_rec.class_id AND crs.term_id = v_term.id
      )
    FROM (SELECT 1) _dummy
    LEFT JOIN public.attendance_records att ON att.learner_id = v_rec.learner_id AND att.term_id = v_term.id
    LEFT JOIN public.terminal_comments tc ON tc.learner_id = v_rec.learner_id AND tc.term_id = v_term.id;

    v_snapshot_count := v_snapshot_count + 1;
  END LOOP;

  INSERT INTO public.audit_logs (school_id, actor_staff_id, actor_name, actor_role, action, details, target_id)
  VALUES (v_actor.school_id, v_actor.id, v_actor.full_name, v_actor.role, 'RESULTS_PUBLISHED',
    format('Published term %s with %s immutable report card snapshot(s).', v_term.name, v_snapshot_count),
    v_term.id::text);

  RETURN v_snapshot_count;
END;
$$;

-- ----------------------------------------------------------------------------
-- 13. PRIVATE CREDENTIAL & ATOMIC RATE-LIMIT HELPERS (service_role ONLY)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION gma_private.consume_rate_limit(
  p_bucket_key text,
  p_scope text,
  p_max_attempts integer DEFAULT 5,
  p_lock_minutes integer DEFAULT 15
)
RETURNS TABLE (
  blocked boolean,
  attempts integer,
  retry_after_minutes integer
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, gma_private
AS $$
DECLARE
  v_now timestamptz := now();
  v_row gma_private.auth_rate_limits%ROWTYPE;
  v_retry integer := 0;
BEGIN
  WITH stale_buckets AS (
    SELECT bucket_key
    FROM gma_private.auth_rate_limits
    WHERE updated_at < v_now - interval '24 hours'
      AND (locked_until IS NULL OR locked_until <= v_now)
    ORDER BY updated_at
    LIMIT 500
    FOR UPDATE SKIP LOCKED
  )
  DELETE FROM gma_private.auth_rate_limits AS rate_limit
  USING stale_buckets
  WHERE rate_limit.bucket_key = stale_buckets.bucket_key;

  INSERT INTO gma_private.auth_rate_limits (bucket_key, scope, attempts, window_started_at, locked_until, updated_at)
  VALUES (p_bucket_key, p_scope, 1, v_now, NULL, v_now)
  ON CONFLICT (bucket_key) DO UPDATE
  SET attempts = CASE
        WHEN gma_private.auth_rate_limits.locked_until IS NOT NULL AND gma_private.auth_rate_limits.locked_until > v_now
          THEN gma_private.auth_rate_limits.attempts
        WHEN gma_private.auth_rate_limits.window_started_at < v_now - make_interval(mins => p_lock_minutes)
          THEN 1
        ELSE gma_private.auth_rate_limits.attempts + 1
      END,
      window_started_at = CASE
        WHEN gma_private.auth_rate_limits.window_started_at < v_now - make_interval(mins => p_lock_minutes)
             AND (gma_private.auth_rate_limits.locked_until IS NULL OR gma_private.auth_rate_limits.locked_until <= v_now)
          THEN v_now
        ELSE gma_private.auth_rate_limits.window_started_at
      END,
      locked_until = CASE
        WHEN gma_private.auth_rate_limits.locked_until IS NOT NULL AND gma_private.auth_rate_limits.locked_until > v_now
          THEN gma_private.auth_rate_limits.locked_until
        WHEN (
          CASE
            WHEN gma_private.auth_rate_limits.window_started_at < v_now - make_interval(mins => p_lock_minutes) THEN 1
            ELSE gma_private.auth_rate_limits.attempts + 1
          END
        ) >= p_max_attempts
          THEN v_now + make_interval(mins => p_lock_minutes)
        ELSE NULL
      END,
      updated_at = v_now
  RETURNING * INTO v_row;

  IF v_row.locked_until IS NOT NULL AND v_row.locked_until > v_now THEN
    v_retry := greatest(1, ceil(extract(epoch FROM (v_row.locked_until - v_now)) / 60.0)::integer);
    RETURN QUERY SELECT true, v_row.attempts, v_retry;
  ELSE
    RETURN QUERY SELECT false, v_row.attempts, 0;
  END IF;
END;
$$;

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
  IF p_plain_pin !~ '^\d{4}$' THEN
    RAISE EXCEPTION 'Parent PIN must be exactly 4 numeric digits.';
  END IF;

  SELECT school_id INTO v_school_id FROM public.learners WHERE id = p_learner_id;
  IF v_school_id IS NULL THEN
    RAISE EXCEPTION 'Learner record not found.';
  END IF;

  INSERT INTO gma_private.learner_pin_credentials (
    learner_id, school_id, pin_hash, must_change_pin, pin_session_version, failed_attempts, locked_until, last_rotated_at, updated_by_staff_id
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
    v_cred.failed_attempts := 0;
    v_cred.locked_until := NULL;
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
  SELECT * INTO v_lrn
  FROM public.learners
  WHERE upper(btrim(student_id)) = upper(btrim(p_student_id))
  LIMIT 1;

  IF v_lrn.id IS NULL THEN
    RETURN QUERY SELECT false, 'Invalid Student ID or PIN.', NULL::uuid, NULL::uuid, false, 0::bigint;
    RETURN;
  END IF;

  SELECT * INTO v_cred
  FROM gma_private.learner_pin_credentials
  WHERE learner_id = v_lrn.id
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

CREATE OR REPLACE FUNCTION gma_private.revoke_auth_user_sessions(p_auth_user_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, auth, gma_private
AS $$
BEGIN
  IF p_auth_user_id IS NULL THEN
    RETURN false;
  END IF;
  DELETE FROM auth.sessions WHERE user_id = p_auth_user_id;
  RETURN true;
EXCEPTION WHEN insufficient_privilege OR undefined_table THEN
  -- On hosted Supabase where auth.sessions is owned by supabase_auth_admin,
  -- RLS gma_actor_staff_id() immediately blocks inactive staff and ban_duration blocks refresh.
  RETURN false;
END;
$$;

-- ----------------------------------------------------------------------------
-- 14. ENABLE & FORCE ROW LEVEL SECURITY + STRICT SCOPED POLICIES
-- ----------------------------------------------------------------------------
DO $$
DECLARE
  tbl text;
BEGIN
  FOR tbl IN
    SELECT tablename FROM pg_tables WHERE schemaname = 'public'
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', tbl);
    EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY', tbl);
  END LOOP;
END $$;

-- Structural read & admin-write policies (anon receives ZERO rows)
CREATE POLICY p_schools_staff_select ON public.schools
  FOR SELECT TO authenticated USING (id = public.gma_actor_school_id());

CREATE POLICY p_school_settings_select ON public.school_settings
  FOR SELECT TO authenticated USING (school_id = public.gma_actor_school_id());
CREATE POLICY p_school_settings_admin ON public.school_settings
  FOR ALL TO authenticated
  USING (school_id = public.gma_actor_school_id() AND public.gma_is_active_admin())
  WITH CHECK (school_id = public.gma_actor_school_id() AND public.gma_is_active_admin());

CREATE POLICY p_sections_select ON public.school_sections
  FOR SELECT TO authenticated USING (school_id = public.gma_actor_school_id());
CREATE POLICY p_sections_admin ON public.school_sections
  FOR ALL TO authenticated
  USING (school_id = public.gma_actor_school_id() AND public.gma_is_active_admin())
  WITH CHECK (school_id = public.gma_actor_school_id() AND public.gma_is_active_admin());

CREATE POLICY p_grades_select ON public.school_grades
  FOR SELECT TO authenticated USING (school_id = public.gma_actor_school_id());
CREATE POLICY p_grades_admin ON public.school_grades
  FOR ALL TO authenticated
  USING (school_id = public.gma_actor_school_id() AND public.gma_is_active_admin())
  WITH CHECK (school_id = public.gma_actor_school_id() AND public.gma_is_active_admin());

CREATE POLICY p_years_select ON public.academic_years
  FOR SELECT TO authenticated USING (school_id = public.gma_actor_school_id());
CREATE POLICY p_years_admin ON public.academic_years
  FOR ALL TO authenticated
  USING (school_id = public.gma_actor_school_id() AND public.gma_is_active_admin())
  WITH CHECK (school_id = public.gma_actor_school_id() AND public.gma_is_active_admin());

CREATE POLICY p_terms_select ON public.academic_terms
  FOR SELECT TO authenticated USING (school_id = public.gma_actor_school_id());
CREATE POLICY p_terms_admin ON public.academic_terms
  FOR ALL TO authenticated
  USING (school_id = public.gma_actor_school_id() AND public.gma_is_active_admin())
  WITH CHECK (school_id = public.gma_actor_school_id() AND public.gma_is_active_admin());

-- Staff PII restricted: own record OR active admin/headteacher
CREATE POLICY p_staff_select ON public.staff_profiles
  FOR SELECT TO authenticated
  USING (
    school_id = public.gma_actor_school_id()
    AND (
      id = public.gma_actor_staff_id()
      OR public.gma_is_active_admin()
      OR public.gma_is_active_headteacher()
    )
  );
CREATE POLICY p_staff_admin_update ON public.staff_profiles
  FOR UPDATE TO authenticated
  USING (school_id = public.gma_actor_school_id() AND public.gma_is_active_admin())
  WITH CHECK (school_id = public.gma_actor_school_id() AND public.gma_is_active_admin());

CREATE POLICY p_classes_select ON public.school_classes
  FOR SELECT TO authenticated USING (school_id = public.gma_actor_school_id());
CREATE POLICY p_classes_admin ON public.school_classes
  FOR ALL TO authenticated
  USING (school_id = public.gma_actor_school_id() AND public.gma_is_active_admin())
  WITH CHECK (school_id = public.gma_actor_school_id() AND public.gma_is_active_admin());

CREATE POLICY p_subjects_select ON public.subjects
  FOR SELECT TO authenticated USING (school_id = public.gma_actor_school_id());
CREATE POLICY p_subjects_admin ON public.subjects
  FOR ALL TO authenticated
  USING (school_id = public.gma_actor_school_id() AND public.gma_is_active_admin())
  WITH CHECK (school_id = public.gma_actor_school_id() AND public.gma_is_active_admin());

CREATE POLICY p_class_subjects_select ON public.class_subjects
  FOR SELECT TO authenticated USING (school_id = public.gma_actor_school_id());
CREATE POLICY p_class_subjects_admin ON public.class_subjects
  FOR ALL TO authenticated
  USING (school_id = public.gma_actor_school_id() AND public.gma_is_active_admin())
  WITH CHECK (school_id = public.gma_actor_school_id() AND public.gma_is_active_admin());

CREATE POLICY p_class_assign_select ON public.staff_class_assignments
  FOR SELECT TO authenticated
  USING (
    school_id = public.gma_actor_school_id()
    AND (staff_id = public.gma_actor_staff_id() OR public.gma_is_active_admin() OR public.gma_is_active_headteacher())
  );
CREATE POLICY p_class_assign_admin ON public.staff_class_assignments
  FOR ALL TO authenticated
  USING (school_id = public.gma_actor_school_id() AND public.gma_is_active_admin())
  WITH CHECK (school_id = public.gma_actor_school_id() AND public.gma_is_active_admin());

CREATE POLICY p_sub_assign_select ON public.staff_subject_assignments
  FOR SELECT TO authenticated
  USING (
    school_id = public.gma_actor_school_id()
    AND (staff_id = public.gma_actor_staff_id() OR public.gma_is_active_admin() OR public.gma_is_active_headteacher())
  );
CREATE POLICY p_sub_assign_admin ON public.staff_subject_assignments
  FOR ALL TO authenticated
  USING (school_id = public.gma_actor_school_id() AND public.gma_is_active_admin())
  WITH CHECK (school_id = public.gma_actor_school_id() AND public.gma_is_active_admin());

-- Learner PII scoped: admin/headteacher read all in school; teachers read ONLY classes they teach or lead
CREATE POLICY p_learners_select ON public.learners
  FOR SELECT TO authenticated
  USING (
    school_id = public.gma_actor_school_id()
    AND (
      public.gma_is_active_admin()
      OR public.gma_is_active_headteacher()
      OR public.gma_is_assigned_to_class(current_class_id)
    )
  );
CREATE POLICY p_learners_admin ON public.learners
  FOR ALL TO authenticated
  USING (school_id = public.gma_actor_school_id() AND public.gma_is_active_admin())
  WITH CHECK (school_id = public.gma_actor_school_id() AND public.gma_is_active_admin());

CREATE POLICY p_enrollments_select ON public.learner_enrollments
  FOR SELECT TO authenticated
  USING (
    school_id = public.gma_actor_school_id()
    AND (
      public.gma_is_active_admin()
      OR public.gma_is_active_headteacher()
      OR public.gma_is_assigned_to_class(class_id)
    )
  );
CREATE POLICY p_enrollments_admin ON public.learner_enrollments
  FOR ALL TO authenticated
  USING (school_id = public.gma_actor_school_id() AND public.gma_is_active_admin())
  WITH CHECK (school_id = public.gma_actor_school_id() AND public.gma_is_active_admin());

CREATE POLICY p_lse_select ON public.learner_subject_enrollments
  FOR SELECT TO authenticated
  USING (
    school_id = public.gma_actor_school_id()
    AND (
      public.gma_is_active_admin()
      OR public.gma_is_active_headteacher()
      OR public.gma_is_assigned_to_class(class_id)
    )
  );
CREATE POLICY p_lse_admin ON public.learner_subject_enrollments
  FOR ALL TO authenticated
  USING (school_id = public.gma_actor_school_id() AND public.gma_is_active_admin())
  WITH CHECK (school_id = public.gma_actor_school_id() AND public.gma_is_active_admin());

CREATE POLICY p_assessment_cfg_select ON public.assessment_configs
  FOR SELECT TO authenticated USING (school_id = public.gma_actor_school_id());
CREATE POLICY p_assessment_cfg_admin ON public.assessment_configs
  FOR ALL TO authenticated
  USING (school_id = public.gma_actor_school_id() AND public.gma_is_active_admin())
  WITH CHECK (school_id = public.gma_actor_school_id() AND public.gma_is_active_admin());

CREATE POLICY p_grading_scales_select ON public.grading_scales
  FOR SELECT TO authenticated USING (school_id = public.gma_actor_school_id());
CREATE POLICY p_grading_scales_admin ON public.grading_scales
  FOR ALL TO authenticated
  USING (school_id = public.gma_actor_school_id() AND public.gma_is_active_admin())
  WITH CHECK (school_id = public.gma_actor_school_id() AND public.gma_is_active_admin());

-- Workflow tables: SELECT-only via RLS (all mutations strictly through RPCs)
CREATE POLICY p_results_select ON public.subject_results
  FOR SELECT TO authenticated
  USING (
    school_id = public.gma_actor_school_id()
    AND (
      public.gma_is_active_admin()
      OR public.gma_is_active_headteacher()
      OR public.gma_is_class_teacher(class_id)
      OR public.gma_is_assigned_subject_teacher(class_id, subject_id)
    )
  );

CREATE POLICY p_submissions_select ON public.class_result_submissions
  FOR SELECT TO authenticated
  USING (
    school_id = public.gma_actor_school_id()
    AND (
      public.gma_is_active_admin()
      OR public.gma_is_active_headteacher()
      OR public.gma_is_assigned_subject_teacher(class_id, subject_id)
      OR public.gma_is_class_teacher(class_id)
    )
  );

CREATE POLICY p_corrections_select ON public.correction_requests
  FOR SELECT TO authenticated
  USING (
    school_id = public.gma_actor_school_id()
    AND (
      public.gma_is_active_admin()
      OR public.gma_is_active_headteacher()
      OR requested_by_staff_id = public.gma_actor_staff_id()
    )
  );

CREATE POLICY p_comments_select ON public.terminal_comments
  FOR SELECT TO authenticated
  USING (
    school_id = public.gma_actor_school_id()
    AND (
      public.gma_is_active_admin()
      OR public.gma_is_active_headteacher()
      OR EXISTS (
        SELECT 1 FROM public.learners l
        WHERE l.id = learner_id AND public.gma_is_class_teacher(l.current_class_id)
      )
    )
  );

CREATE POLICY p_attendance_select ON public.attendance_records
  FOR SELECT TO authenticated
  USING (
    school_id = public.gma_actor_school_id()
    AND (
      public.gma_is_active_admin()
      OR public.gma_is_active_headteacher()
      OR public.gma_is_class_teacher(class_id)
    )
  );

CREATE POLICY p_snapshots_select ON public.report_card_snapshots
  FOR SELECT TO authenticated
  USING (
    school_id = public.gma_actor_school_id()
    AND (
      public.gma_is_active_admin()
      OR public.gma_is_active_headteacher()
      OR public.gma_is_class_teacher(class_id)
    )
  );

CREATE POLICY p_audit_logs_select ON public.audit_logs
  FOR SELECT TO authenticated
  USING (
    school_id = public.gma_actor_school_id()
    AND (public.gma_is_active_admin() OR public.gma_is_active_headteacher())
  );

-- ----------------------------------------------------------------------------
-- 15. LEAST-PRIVILEGE GRANTS & FUNCTION EXECUTE MATRIX
-- ----------------------------------------------------------------------------
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC, anon, authenticated;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM PUBLIC, anon, authenticated;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM PUBLIC, anon, authenticated;

GRANT USAGE ON SCHEMA public TO authenticated, service_role;

GRANT SELECT ON
  public.schools,
  public.school_settings,
  public.school_sections,
  public.school_grades,
  public.academic_years,
  public.academic_terms,
  public.staff_profiles,
  public.school_classes,
  public.subjects,
  public.class_subjects,
  public.staff_class_assignments,
  public.staff_subject_assignments,
  public.learners,
  public.learner_enrollments,
  public.learner_subject_enrollments,
  public.assessment_configs,
  public.grading_scales,
  public.subject_results,
  public.class_result_submissions,
  public.correction_requests,
  public.terminal_comments,
  public.attendance_records,
  public.report_card_snapshots,
  public.audit_logs
TO authenticated;

-- Only admin structural configuration tables allow authenticated DML; workflow tables are RPC-only
GRANT INSERT, UPDATE, DELETE ON
  public.school_settings,
  public.school_sections,
  public.school_grades,
  public.academic_years,
  public.academic_terms,
  public.school_classes,
  public.subjects,
  public.class_subjects,
  public.staff_class_assignments,
  public.staff_subject_assignments,
  public.learners,
  public.learner_enrollments,
  public.learner_subject_enrollments,
  public.assessment_configs,
  public.grading_scales
TO authenticated;

GRANT UPDATE (full_name, contact_email, phone, updated_at) ON public.staff_profiles TO authenticated;

GRANT EXECUTE ON FUNCTION
  public.gma_actor_staff_id(),
  public.gma_actor_school_id(),
  public.gma_actor_role(),
  public.gma_is_active_admin(),
  public.gma_is_active_headteacher(),
  public.gma_is_class_teacher(uuid),
  public.gma_is_assigned_subject_teacher(uuid, uuid),
  public.gma_is_assigned_to_class(uuid),
  public.gma_resolve_assessment_config(uuid, uuid),
  public.gma_compute_grade(uuid, uuid, numeric),
  public.gma_write_audit_log(text, text, text),
  public.gma_save_subject_marks(uuid, uuid, uuid, jsonb),
  public.gma_submit_class_results(uuid, uuid, uuid),
  public.gma_review_submission(uuid, boolean, text),
  public.gma_request_correction(uuid, numeric, numeric, text),
  public.gma_authorize_correction(uuid, boolean, text),
  public.gma_save_class_teacher_comment(uuid, uuid, text),
  public.gma_save_headteacher_comment(uuid, uuid, text),
  public.gma_upsert_attendance(uuid, uuid, integer, integer, boolean, text),
  public.gma_publish_term_results(uuid, boolean, text)
TO authenticated;

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA gma_private FROM PUBLIC, anon, authenticated;
GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role;
GRANT ALL ON ALL TABLES IN SCHEMA gma_private TO service_role;
GRANT EXECUTE ON FUNCTION
  gma_private.consume_rate_limit(text, text, integer, integer),
  gma_private.set_learner_pin(uuid, text, uuid, boolean),
  gma_private.change_learner_pin(uuid, uuid, text, text),
  gma_private.verify_learner_pin(text, text),
  gma_private.revoke_auth_user_sessions(uuid)
TO service_role;

-- END SOURCE: 202611230001_gma_production_core_v2.sql

-- BEGIN SOURCE: 202612170001_parent_pin_atomic_verification.sql
-- ============================================================================
-- GMA PARENT PIN ATOMIC VERIFICATION - FORWARD MIGRATION CANDIDATE
-- ============================================================================
-- Independent review required. Do not execute without authorization.
-- Use this forward migration only if 202611230001_gma_production_core_v2.sql
-- or an equivalent migration is already recorded as applied.
-- ============================================================================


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

-- END SOURCE: 202612170001_parent_pin_atomic_verification.sql

-- BEGIN SOURCE: 202612210001_forward_migration_remediation.sql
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

-- END SOURCE: 202612210001_forward_migration_remediation.sql

-- BEGIN SOURCE: 202612210002_parent_pin_verifier_update_qualification.sql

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

-- END SOURCE: 202612210002_parent_pin_verifier_update_qualification.sql

-- BEGIN SOURCE: 202612210003_restrict_academic_term_publication_updates.sql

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

-- END SOURCE: 202612210003_restrict_academic_term_publication_updates.sql

-- BEGIN SOURCE: 202612210004_staff_profile_governance_guard.sql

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

-- END SOURCE: 202612210004_staff_profile_governance_guard.sql

COMMIT;
