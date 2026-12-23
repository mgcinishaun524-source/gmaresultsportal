/**
 * Growing Minds Academy Results Portal — Supabase Repository & Workflow RPC Layer
 *
 * Strictly bound to the approved V2.1 PostgreSQL schema and Edge Functions:
 * - Zero direct DML on RPC-governed workflow tables (subject_results,
 *   class_result_submissions, correction_requests, terminal_comments,
 *   attendance_records, report_card_snapshots, audit_logs).
 * - Never writes publish columns (results_published, published_at, published_by_staff_id)
 *   directly on academic_terms; exclusively invokes gma_publish_term_results.
 * - Accepts an injectable SupabaseClient so both runtime and isolated integration tests
 *   exercise identical query, RPC, and error-normalization contracts.
 */

import type { SupabaseClient } from '@supabase/supabase-js';
import type {
  AcademicTerm,
  AcademicYear,
  ApprovingAuthorityEntry,
  AssessmentConfig,
  AttendanceRecord,
  AuditLogEntry,
  ClassResultSubmission,
  ClassSubjectMapping,
  CorrectionRequest,
  GradingScaleTier,
  Learner,
  LearnerEnrollmentHistory,
  LearnerReportCard,
  LearnerSubjectEnrollment,
  ReportCardSnapshot,
  ReportCardSubjectItem,
  SchoolClass,
  SchoolGrade,
  SchoolSectionCode,
  SchoolSectionEntity,
  SchoolSettings,
  StaffMember,
  Subject,
  SubjectResult,
  TerminalComment,
  UserRole,
} from '../../types';
import { EMPTY_SCHOOL_SETTINGS, DEFAULT_ASSESSMENT_CONFIG, DEFAULT_GRADING_SCALE } from './portalDefaults';
import { normalizeSupabaseError } from './portalDataBoundary';
import { getAssessmentPolicyError, getGradingPolicyError } from '../../utils/academicCalculations';

export interface HydratedSchoolWorkspace {
  schoolId: string;
  settings: SchoolSettings;
  sections: SchoolSectionEntity[];
  grades: SchoolGrade[];
  years: AcademicYear[];
  terms: AcademicTerm[];
  classes: SchoolClass[];
  subjects: Subject[];
  classSubjects: ClassSubjectMapping[];
  staff: StaffMember[];
  learners: Learner[];
  enrollments: LearnerEnrollmentHistory[];
  learnerSubjectEnrollments: LearnerSubjectEnrollment[];
  assessmentConfig: AssessmentConfig;
  gradingScale: GradingScaleTier[];
  results: SubjectResult[];
  submissions: ClassResultSubmission[];
  corrections: CorrectionRequest[];
  comments: TerminalComment[];
  attendance: AttendanceRecord[];
  snapshots: ReportCardSnapshot[];
  auditLogs: AuditLogEntry[];
}

export function mapSnapshotRowToReportCardSnapshot(row: Record<string, unknown>): ReportCardSnapshot {
  const rawSubjects = Array.isArray(row.subject_results_snapshot)
    ? (row.subject_results_snapshot as Record<string, unknown>[])
    : [];

  const mappedSubjects: ReportCardSubjectItem[] = rawSubjects.map(item => ({
    subjectName: String(item.subjectName ?? item.subject_name ?? ''),
    subjectCode: String(item.subjectCode ?? item.subject_code ?? 'SUB'),
    caMark: item.caMark !== null && item.caMark !== undefined ? Number(item.caMark) : null,
    examMark: item.examMark !== null && item.examMark !== undefined ? Number(item.examMark) : null,
    finalMark: item.finalMark !== null && item.finalMark !== undefined ? Number(item.finalMark) : null,
    grade: String(item.grade ?? '—'),
    descriptor: String(item.descriptor ?? ''),
    subjectRank:
      item.subjectRank !== null && item.subjectRank !== undefined ? Number(item.subjectRank) : null,
    subjectRankTied: Boolean(item.subjectRankTied ?? item.subject_rank_tied),
    totalInClass:
      item.totalInClass !== null && item.totalInClass !== undefined ? Number(item.totalInClass) : null,
    classAverage:
      item.classAverage !== null && item.classAverage !== undefined ? Number(item.classAverage) : null,
    teacherRemark: String(item.teacherRemark ?? item.teacher_remark ?? ''),
  }));

  return {
    id: String(row.id || ''),
    schoolId: String(row.school_id || ''),
    learnerId: String(row.learner_id || ''),
    yearId: String(row.academic_year_id || ''),
    termId: String(row.academic_term_id || ''),
    classId: String(row.class_id || ''),
    publicationVersion: Number(row.publication_version || 1),
    isCurrent: Boolean(row.is_current),
    status: (row.status as ReportCardSnapshot['status']) || 'published',
    studentIdSnapshot: String(row.student_id_snapshot || ''),
    learnerFullName: String(row.learner_full_name || ''),
    genderSnapshot: row.gender_snapshot === 'F' ? 'F' : 'M',
    classNameSnapshot: String(row.class_name_snapshot || ''),
    gradeLevelSnapshot: String(row.grade_level_snapshot || ''),
    academicYearName: String(row.academic_year_name || ''),
    academicTermName: String(row.academic_term_name || ''),
    assessmentConfigSnapshot:
      (row.assessment_config_snapshot as AssessmentConfig) || DEFAULT_ASSESSMENT_CONFIG,
    gradingScaleSnapshot:
      (row.grading_scale_snapshot as GradingScaleTier[]) || DEFAULT_GRADING_SCALE,
    policySnapshotsAvailable:
      Boolean(
        row.assessment_config_snapshot &&
        typeof row.assessment_config_snapshot === 'object' &&
        !getAssessmentPolicyError(row.assessment_config_snapshot as AssessmentConfig)
      ) &&
      Array.isArray(row.grading_scale_snapshot) &&
      !getGradingPolicyError(row.grading_scale_snapshot as GradingScaleTier[]),
    subjectResultsSnapshot: mappedSubjects,
    expectedSubjectCount: Number(row.expected_subject_count || 0),
    completedSubjectCount: Number(row.completed_subject_count || 0),
    isComplete: Boolean(row.is_complete),
    totalMarks: Number(row.total_marks || 0),
    averagePercentage: Number(row.average_percentage || 0),
    classPosition:
      row.class_position !== null && row.class_position !== undefined
        ? Number(row.class_position)
        : null,
    totalLearnersInClass: Number(row.total_learners_in_class || 0),
    positionSuffix: String(row.position_suffix || '—'),
    attendanceRecorded: Boolean(row.attendance_recorded),
    daysPresent: Number(row.days_present || 0),
    daysAbsent: Number(row.days_absent || 0),
    termTotalDays: Number(row.term_total_days || 0),
    classTeacherComment: String(row.class_teacher_comment || ''),
    classTeacherName: String(row.class_teacher_name || ''),
    classTeacherSignedDate: row.class_teacher_signed_date
      ? String(row.class_teacher_signed_date)
      : undefined,
    headteacherComment: String(row.headteacher_comment || ''),
    headteacherName: String(row.headteacher_name || ''),
    headteacherSignedDate: row.headteacher_signed_date
      ? String(row.headteacher_signed_date)
      : undefined,
    verificationCode: String(row.verification_code || ''),
    publishedAt: String(row.published_at || ''),
    publishedByStaffId: String(row.published_by_staff_id || ''),
    publishedByName: String(row.published_by_name || ''),
    approvingAuthorities: Array.isArray(row.approving_authorities)
      ? (row.approving_authorities as ApprovingAuthorityEntry[])
      : [],
    supersededAt: row.superseded_at ? String(row.superseded_at) : undefined,
    amendmentReason: row.amendment_reason ? String(row.amendment_reason) : undefined,
  };
}

export function snapshotToLearnerReportCard(
  snapshot: ReportCardSnapshot,
  learnerOverride?: Learner
): LearnerReportCard {
  const [firstName, ...rest] = snapshot.learnerFullName.split(' ');
  const lastName = rest.join(' ');
  const learner: Learner = learnerOverride || {
    id: snapshot.learnerId,
    schoolId: snapshot.schoolId,
    studentId: snapshot.studentIdSnapshot,
    firstName: firstName || snapshot.learnerFullName,
    lastName,
    gender: snapshot.genderSnapshot,
    dob: '',
    classId: snapshot.classId,
    className: snapshot.classNameSnapshot,
    gradeLevel: snapshot.gradeLevelSnapshot,
    parentName: '',
    parentPhone: '',
    status: 'active',
    enrollmentYear: Number(snapshot.academicYearName) || new Date().getFullYear(),
  };

  return {
    learner,
    academicYear: snapshot.academicYearName,
    academicTerm: snapshot.academicTermName,
    termTotalDays: snapshot.termTotalDays,
    daysPresent: snapshot.daysPresent,
    daysAbsent: snapshot.daysAbsent,
    attendanceRecorded: snapshot.attendanceRecorded,
    subjectResults: snapshot.subjectResultsSnapshot,
    totalMarks: snapshot.totalMarks,
    averagePercentage: snapshot.averagePercentage,
    classPosition: snapshot.classPosition,
    totalLearnersInClass: snapshot.totalLearnersInClass,
    positionSuffix: snapshot.positionSuffix,
    classTeacherComment: snapshot.classTeacherComment,
    classTeacherName: snapshot.classTeacherName,
    classTeacherSignedDate: snapshot.classTeacherSignedDate || '',
    headteacherComment: snapshot.headteacherComment,
    headteacherName: snapshot.headteacherName,
    headteacherSignedDate: snapshot.headteacherSignedDate || '',
    status: snapshot.status === 'published' ? 'published' : 'approved',
    publishedDate: snapshot.publishedAt,
    verificationCode: snapshot.verificationCode,
    publicationVersion: snapshot.publicationVersion,
    isHistoricalSnapshot: true,
    assessmentConfigSnapshot: snapshot.assessmentConfigSnapshot,
    gradingScaleSnapshot: snapshot.gradingScaleSnapshot,
    policySnapshotsAvailable: snapshot.policySnapshotsAvailable,
  };
}

export class SupabasePortalRepository {
  constructor(private readonly client: SupabaseClient) {}

  private throwNormalized(err: unknown, fallback: string): never {
    const normalized = normalizeSupabaseError(err, fallback);
    const wrapped = new Error(normalized.message) as Error & { errorCode?: string };
    wrapped.errorCode = normalized.errorCode;
    throw wrapped;
  }

  public async resolveActorSchoolId(): Promise<string> {
    const { data, error } = await this.client.rpc('gma_actor_school_id');
    if (error || !data) {
      // Fallback via school_settings if RPC not stubbed
      const settingsRes = await this.client.from('school_settings').select('school_id').limit(1).maybeSingle();
      if (settingsRes.data?.school_id) {
        return String(settingsRes.data.school_id);
      }
      this.throwNormalized(error || new Error('Unable to resolve institutional school ID.'), 'Unable to resolve school context.');
    }
    return String(data);
  }

  public async fetchSchoolClasses(schoolId: string): Promise<SchoolClass[]> {
    const { data, error } = await this.client
      .from('school_classes')
      .select(
        'id, school_id, section_id, grade_id, name, grade_level, section, class_teacher_staff_id, capacity'
      )
      .eq('school_id', schoolId)
      .order('name', { ascending: true });

    if (error) {
      this.throwNormalized(error, 'Failed to retrieve school classes.');
    }

    return (data || []).map((row: any) => ({
      id: String(row.id),
      schoolId: String(row.school_id),
      sectionId: row.section_id ? String(row.section_id) : undefined,
      gradeId: row.grade_id ? String(row.grade_id) : undefined,
      name: String(row.name),
      gradeLevel: String(row.grade_level || ''),
      section: String(row.section || 'Secondary'),
      classTeacherId: row.class_teacher_staff_id ? String(row.class_teacher_staff_id) : '',
      classTeacherName: '',
      learnerCount: 0,
      capacity: row.capacity !== null && row.capacity !== undefined ? Number(row.capacity) : undefined,
    }));
  }

  public async hydrateSchoolWorkspace(actorRole?: UserRole): Promise<HydratedSchoolWorkspace> {
    const [
      settingsRes,
      sectionsRes,
      gradesRes,
      yearsRes,
      termsRes,
      classesRes,
      subjectsRes,
      classSubjectsRes,
      staffRes,
      staffClassRes,
      staffSubjectRes,
      learnersRes,
      enrollmentsRes,
      lseRes,
      cfgRes,
      scaleRes,
      resultsRes,
      submissionsRes,
      correctionsRes,
      commentsRes,
      attendanceRes,
    ] = await Promise.all([
      this.client.from('school_settings').select('*').limit(1),
      this.client.from('school_sections').select('*').order('sort_order', { ascending: true }),
      this.client.from('school_grades').select('*').order('sort_order', { ascending: true }),
      this.client.from('academic_years').select('*').order('start_date', { ascending: false }),
      this.client.from('academic_terms').select('*').order('start_date', { ascending: true }),
      this.client.from('school_classes').select('*').order('name', { ascending: true }),
      this.client.from('subjects').select('*').order('name', { ascending: true }),
      this.client.from('class_subjects').select('*'),
      this.client.from('staff_profiles').select('*').order('full_name', { ascending: true }),
      this.client.from('staff_class_assignments').select('*'),
      this.client.from('staff_subject_assignments').select('*'),
      this.client.from('learners').select('*').order('first_name', { ascending: true }),
      this.client.from('learner_enrollments').select('*'),
      this.client.from('learner_subject_enrollments').select('*'),
      this.client.from('assessment_configs').select('*'),
      this.client.from('grading_scales').select('*').order('sort_order', { ascending: true }),
      this.client.from('subject_results').select('*'),
      this.client.from('class_result_submissions').select('*').order('submitted_at', { ascending: false }),
      this.client.from('correction_requests').select('*').order('requested_at', { ascending: false }),
      this.client.from('terminal_comments').select('*'),
      this.client.from('attendance_records').select('*'),
    ]);

    const firstCriticalError =
      settingsRes.error ||
      yearsRes.error ||
      termsRes.error ||
      classesRes.error ||
      subjectsRes.error ||
      staffRes.error ||
      learnersRes.error;

    if (firstCriticalError) {
      this.throwNormalized(firstCriticalError, 'Failed to hydrate institutional data from Supabase.');
    }

    // Audit logs and snapshots may be role-restricted cleanly
    const [snapshotsRes, auditLogsRes] = await Promise.all([
      this.client.from('report_card_snapshots').select('*').order('published_at', { ascending: false }),
      actorRole === 'admin' || actorRole === 'headteacher'
        ? this.client.from('audit_logs').select('*').order('occurred_at', { ascending: false }).limit(250)
        : Promise.resolve({ data: [], error: null }),
    ]);

    const settingsRow = (settingsRes.data?.[0] || null) as Record<string, unknown> | null;
    const schoolId = String(
      settingsRow?.school_id ||
        yearsRes.data?.[0]?.school_id ||
        staffRes.data?.[0]?.school_id ||
        (await this.resolveActorSchoolId())
    );

    const settings: SchoolSettings = settingsRow
      ? {
          schoolId,
          schoolName: String(settingsRow.school_name || EMPTY_SCHOOL_SETTINGS.schoolName),
          schoolMotto: String(settingsRow.motto || ''),
          schoolAddress: String(settingsRow.address || ''),
          schoolPhone: String(settingsRow.phone || ''),
          schoolEmail: String(settingsRow.email || ''),
          schoolWebsite: String(settingsRow.website || ''),
          headteacherName: String(settingsRow.headteacher_name || ''),
          headteacherTitle: String(settingsRow.headteacher_title || 'Headteacher'),
          officialRegNumber: String(settingsRow.official_reg_number || ''),
          examCentreNumber: String(settingsRow.exam_centre_number || ''),
        }
      : { ...EMPTY_SCHOOL_SETTINGS, schoolId };

    const sections: SchoolSectionEntity[] = (sectionsRes.data || []).map((row: any) => ({
      id: String(row.id),
      schoolId: String(row.school_id),
      code: row.code as SchoolSectionCode,
      name: String(row.name),
      sortOrder: Number(row.sort_order || 1),
    }));

    const grades: SchoolGrade[] = (gradesRes.data || []).map((row: any) => ({
      id: String(row.id),
      schoolId: String(row.school_id),
      sectionId: String(row.section_id),
      name: String(row.name),
      sortOrder: Number(row.sort_order || 1),
    }));

    const years: AcademicYear[] = (yearsRes.data || []).map((row: any) => ({
      id: String(row.id),
      schoolId: String(row.school_id),
      name: String(row.name),
      isCurrent: Boolean(row.is_current),
      startDate: String(row.start_date),
      endDate: String(row.end_date),
    }));

    const terms: AcademicTerm[] = (termsRes.data || []).map((row: any) => ({
      id: String(row.id),
      schoolId: String(row.school_id),
      yearId: String(row.academic_year_id),
      name: String(row.name),
      isCurrent: Boolean(row.is_current),
      totalDays: Number(row.total_days || 0),
      startDate: String(row.start_date),
      endDate: String(row.end_date),
      resultsPublished: Boolean(row.results_published),
      publishedAt: row.published_at ? String(row.published_at) : undefined,
      publishedByStaffId: row.published_by_staff_id ? String(row.published_by_staff_id) : undefined,
    }));

    const classRows = classesRes.data || [];
    const staffRows = staffRes.data || [];
    const staffMap = new Map<string, any>(staffRows.map((s: any) => [String(s.id), s]));
    const classMap = new Map<string, any>(classRows.map((c: any) => [String(c.id), c]));

    const learnerRows = learnersRes.data || [];
    const learnerCountByClass = new Map<string, number>();
    for (const l of learnerRows) {
      const cid = String(l.current_class_id);
      learnerCountByClass.set(cid, (learnerCountByClass.get(cid) || 0) + 1);
    }

    const classes: SchoolClass[] = classRows.map((row: any) => {
      const teacherId = row.class_teacher_staff_id ? String(row.class_teacher_staff_id) : '';
      const teacher = teacherId ? staffMap.get(teacherId) : undefined;
      return {
        id: String(row.id),
        schoolId: String(row.school_id),
        sectionId: row.section_id ? String(row.section_id) : undefined,
        gradeId: row.grade_id ? String(row.grade_id) : undefined,
        name: String(row.name),
        gradeLevel: String(row.grade_level || ''),
        section: String(row.section || 'Secondary'),
        classTeacherId: teacherId,
        classTeacherName: teacher ? String(teacher.full_name) : '',
        learnerCount: learnerCountByClass.get(String(row.id)) || 0,
        capacity: row.capacity !== null && row.capacity !== undefined ? Number(row.capacity) : undefined,
      };
    });

    const subjects: Subject[] = (subjectsRes.data || []).map((row: any) => ({
      id: String(row.id),
      schoolId: String(row.school_id),
      code: String(row.code),
      name: String(row.name),
      category: (row.category || 'Core') as Subject['category'],
      section: (row.section || 'All') as Subject['section'],
      gradesApplicable: Array.isArray(row.grades_applicable) ? row.grades_applicable : [],
      isCore: row.is_core !== false,
    }));
    const subjectMap = new Map<string, Subject>(subjects.map(s => [s.id, s]));

    const classAssignRows = staffClassRes.data || [];
    const subAssignRows = staffSubjectRes.data || [];

    const staff: StaffMember[] = staffRows.map((row: any) => {
      const sid = String(row.id);
      const clsAssigns = classAssignRows.filter((a: any) => String(a.staff_id) === sid);
      const subAssigns = subAssignRows.filter((a: any) => String(a.staff_id) === sid);
      const classIds = Array.from(
        new Set([
          ...clsAssigns.map((a: any) => String(a.class_id)),
          ...subAssigns.map((a: any) => String(a.class_id)),
        ])
      );

      return {
        id: sid,
        schoolId: String(row.school_id),
        staffId: String(row.staff_code),
        username: String(row.username),
        authUserId: row.auth_user_id ? String(row.auth_user_id) : undefined,
        fullName: String(row.full_name),
        email: String(row.contact_email || ''),
        role: row.role as StaffMember['role'],
        phone: String(row.phone || ''),
        status: row.status as StaffMember['status'],
        mustChangePassword: Boolean(row.must_change_password),
        lastLoginAt: row.last_login_at ? String(row.last_login_at) : undefined,
        assignedClasses: classIds.map(classId => {
          const cls = classMap.get(classId);
          const clsMeta = clsAssigns.find((a: any) => String(a.class_id) === classId);
          const subjectIds = subAssigns
            .filter((a: any) => String(a.class_id) === classId)
            .map((a: any) => String(a.subject_id));
          return {
            classId,
            className: cls ? String(cls.name) : classId,
            subjectIds,
            isClassTeacher: Boolean(clsMeta?.is_class_teacher) || String(cls?.class_teacher_staff_id || '') === sid,
          };
        }),
      };
    });

    const learners: Learner[] = learnerRows.map((row: any) => {
      const cls = classMap.get(String(row.current_class_id));
      return {
        id: String(row.id),
        schoolId: String(row.school_id),
        studentId: String(row.student_id),
        firstName: String(row.first_name),
        lastName: String(row.last_name),
        gender: row.gender === 'F' ? 'F' : 'M',
        dob: String(row.date_of_birth || ''),
        classId: String(row.current_class_id),
        className: cls ? String(cls.name) : '',
        gradeLevel: cls ? String(cls.grade_level || '') : '',
        parentName: String(row.parent_name || ''),
        parentPhone: String(row.parent_phone || ''),
        parentEmail: row.parent_email ? String(row.parent_email) : undefined,
        status: (row.status || 'active') as Learner['status'],
        enrollmentYear: Number(row.enrollment_year || new Date().getFullYear()),
      };
    });
    const learnerMap = new Map<string, Learner>(learners.map(l => [l.id, l]));

    const enrollments: LearnerEnrollmentHistory[] = (enrollmentsRes.data || []).map((row: any) => ({
      id: String(row.id),
      schoolId: String(row.school_id),
      learnerId: String(row.learner_id),
      academicYearId: String(row.academic_year_id),
      classId: String(row.class_id),
      isCurrent: Boolean(row.is_current),
      enrolledAt: String(row.enrolled_at),
      endedAt: row.ended_at ? String(row.ended_at) : undefined,
    }));

    const classSubjects: ClassSubjectMapping[] = (classSubjectsRes.data || []).map((row: any) => ({
      id: String(row.id),
      schoolId: String(row.school_id),
      classId: String(row.class_id),
      subjectId: String(row.subject_id),
      yearId: String(row.academic_year_id),
      termId: String(row.academic_term_id),
      isCompulsory: Boolean(row.is_compulsory),
      isActive: Boolean(row.is_active),
    }));

    const learnerSubjectEnrollments: LearnerSubjectEnrollment[] = (lseRes.data || []).map((row: any) => ({
      id: String(row.id),
      schoolId: String(row.school_id),
      learnerId: String(row.learner_id),
      classId: String(row.class_id),
      subjectId: String(row.subject_id),
      yearId: String(row.academic_year_id),
      termId: String(row.academic_term_id),
      isCompulsory: Boolean(row.is_compulsory),
      status: (row.status || 'enrolled') as LearnerSubjectEnrollment['status'],
    }));

    const currentTerm = terms.find(t => t.isCurrent);
    const cfgRows = cfgRes.data || [];
    const matchedCfg =
      (currentTerm && cfgRows.find((c: any) => String(c.academic_term_id || '') === currentTerm.id)) ||
      cfgRows.find((c: any) => !c.academic_term_id && !c.academic_year_id) ||
      cfgRows[0];

    const assessmentConfig: AssessmentConfig = matchedCfg
      ? {
          id: String(matchedCfg.id),
          yearId: matchedCfg.academic_year_id ? String(matchedCfg.academic_year_id) : null,
          termId: matchedCfg.academic_term_id ? String(matchedCfg.academic_term_id) : null,
          caWeight: Number(matchedCfg.ca_weight),
          examWeight: Number(matchedCfg.exam_weight),
          maxCaMark: Number(matchedCfg.max_ca_mark),
          maxExamMark: Number(matchedCfg.max_exam_mark),
          passMark: Number(matchedCfg.pass_mark),
        }
      : { ...DEFAULT_ASSESSMENT_CONFIG };

    const scaleRows = scaleRes.data || [];
    const termScaleRows = currentTerm
      ? scaleRows.filter((g: any) => String(g.academic_term_id || '') === currentTerm.id)
      : [];
    const activeScaleRows =
      termScaleRows.length > 0
        ? termScaleRows
        : scaleRows.filter((g: any) => !g.academic_term_id && !g.academic_year_id);

    const gradingScale: GradingScaleTier[] =
      activeScaleRows.length > 0
        ? activeScaleRows.map((row: any) => ({
            id: String(row.id),
            yearId: row.academic_year_id ? String(row.academic_year_id) : null,
            termId: row.academic_term_id ? String(row.academic_term_id) : null,
            grade: String(row.grade),
            minMark: Number(row.min_score),
            maxMark: Number(row.max_score),
            gpaPoint: Number(row.gpa_point),
            descriptor: String(row.descriptor),
            sortOrder: Number(row.sort_order || 1),
          }))
        : [...DEFAULT_GRADING_SCALE];

    const results: SubjectResult[] = (resultsRes.data || []).map((row: any) => {
      const lrn = learnerMap.get(String(row.learner_id));
      const sub = subjectMap.get(String(row.subject_id));
      return {
        id: String(row.id),
        learnerId: String(row.learner_id),
        learnerStudentId: lrn?.studentId || '',
        learnerName: lrn ? `${lrn.firstName} ${lrn.lastName}` : '',
        subjectId: String(row.subject_id),
        subjectName: sub?.name || '',
        classId: String(row.class_id),
        yearId: String(row.academic_year_id),
        termId: String(row.term_id),
        caMark: row.ca_mark !== null && row.ca_mark !== undefined ? Number(row.ca_mark) : null,
        examMark: row.exam_mark !== null && row.exam_mark !== undefined ? Number(row.exam_mark) : null,
        finalMark: row.final_mark !== null && row.final_mark !== undefined ? Number(row.final_mark) : null,
        grade: row.grade ? String(row.grade) : null,
        subjectTeacherRemarks: String(row.subject_teacher_remarks || ''),
        teacherId: row.entered_by_staff_id ? String(row.entered_by_staff_id) : '',
        status: row.status as SubjectResult['status'],
        updatedAt: String(row.updated_at),
      };
    });

    const submissions: ClassResultSubmission[] = (submissionsRes.data || []).map((row: any) => {
      const cls = classMap.get(String(row.class_id));
      const sub = subjectMap.get(String(row.subject_id));
      const submitter = staffMap.get(String(row.submitted_by_staff_id));
      const approver = row.approved_by_staff_id ? staffMap.get(String(row.approved_by_staff_id)) : undefined;
      return {
        id: String(row.id),
        classId: String(row.class_id),
        className: cls ? String(cls.name) : String(row.class_id),
        subjectId: String(row.subject_id),
        subjectName: sub?.name || String(row.subject_id),
        teacherId: String(row.submitted_by_staff_id),
        teacherName: submitter ? String(submitter.full_name) : '',
        yearId: String(row.academic_year_id),
        termId: String(row.term_id),
        totalLearners: Number(row.total_learners || 0),
        completedLearners: Number(row.completed_learners || 0),
        status: row.status as ClassResultSubmission['status'],
        submittedAt: row.submitted_at ? String(row.submitted_at) : undefined,
        approvedAt: row.approved_at ? String(row.approved_at) : undefined,
        approvedBy: approver ? String(approver.full_name) : undefined,
        headteacherComments: row.headteacher_comments ? String(row.headteacher_comments) : undefined,
        rejectionReason: row.rejection_reason ? String(row.rejection_reason) : undefined,
        publishedAt: row.published_at ? String(row.published_at) : undefined,
      };
    });

    const corrections: CorrectionRequest[] = (correctionsRes.data || []).map((row: any) => {
      const lrn = learnerMap.get(String(row.learner_id));
      const cls = classMap.get(String(row.class_id));
      const sub = subjectMap.get(String(row.subject_id));
      const requester = staffMap.get(String(row.requested_by_staff_id));
      const authorizer = row.authorized_by_staff_id
        ? staffMap.get(String(row.authorized_by_staff_id))
        : undefined;
      return {
        id: String(row.id),
        subjectResultId: String(row.subject_result_id),
        learnerId: String(row.learner_id),
        learnerName: lrn ? `${lrn.firstName} ${lrn.lastName}` : '',
        studentId: lrn?.studentId || '',
        subjectId: String(row.subject_id),
        subjectName: sub?.name || '',
        classId: String(row.class_id),
        className: cls ? String(cls.name) : '',
        termId: String(row.term_id),
        oldCaMark: row.old_ca_mark !== null && row.old_ca_mark !== undefined ? Number(row.old_ca_mark) : null,
        oldExamMark:
          row.old_exam_mark !== null && row.old_exam_mark !== undefined ? Number(row.old_exam_mark) : null,
        newCaMark: Number(row.new_ca_mark),
        newExamMark: Number(row.new_exam_mark),
        reason: String(row.reason || ''),
        requestedBy: requester ? String(requester.full_name) : String(row.requested_by_staff_id),
        requestedAt: String(row.requested_at),
        status: row.status as CorrectionRequest['status'],
        authorizedBy: authorizer ? String(authorizer.full_name) : undefined,
        authorizedAt: row.authorized_at ? String(row.authorized_at) : undefined,
        rejectionReason: row.rejection_reason ? String(row.rejection_reason) : undefined,
      };
    });

    const comments: TerminalComment[] = (commentsRes.data || []).map((row: any) => ({
      id: String(row.id),
      learnerId: String(row.learner_id),
      yearId: String(row.academic_year_id),
      termId: String(row.term_id),
      classTeacherComment: row.class_teacher_comment ?? undefined,
      classTeacherName: row.class_teacher_name ?? undefined,
      classTeacherSignedDate: row.class_teacher_signed_date ?? undefined,
      headteacherComment: row.headteacher_comment ?? undefined,
      headteacherName: row.headteacher_name ?? undefined,
      headteacherSignedDate: row.headteacher_signed_date ?? undefined,
      updatedAt: String(row.updated_at),
    }));

    const attendance: AttendanceRecord[] = (attendanceRes.data || []).map((row: any) => ({
      id: String(row.id),
      learnerId: String(row.learner_id),
      yearId: String(row.academic_year_id),
      termId: String(row.term_id),
      classId: String(row.class_id),
      termTotalDays:
        row.term_total_days !== undefined
          ? Number(row.term_total_days)
          : Number(row.days_present || 0) + Number(row.days_absent || 0),
      daysPresent: Number(row.days_present || 0),
      daysAbsent: Number(row.days_absent || 0),
      recordedBy: String(row.recorded_by_name || ''),
      correctionReason: row.correction_reason ?? undefined,
      updatedAt: String(row.updated_at),
    }));

    const snapshots: ReportCardSnapshot[] = Array.isArray(snapshotsRes.data)
      ? snapshotsRes.data.map(r => mapSnapshotRowToReportCardSnapshot(r as Record<string, unknown>))
      : [];

    const auditLogs: AuditLogEntry[] = Array.isArray(auditLogsRes.data)
      ? auditLogsRes.data.map((row: any) => ({
          id: String(row.id),
          timestamp: String(row.occurred_at),
          userId: String(row.actor_staff_id || 'system'),
          userName: String(row.actor_name || 'System'),
          userRole: (row.actor_role || 'system') as AuditLogEntry['userRole'],
          action: String(row.action),
          details: String(row.details),
          targetId: row.target_id ? String(row.target_id) : undefined,
        }))
      : [];

    return {
      schoolId,
      settings,
      sections,
      grades,
      years,
      terms,
      classes,
      subjects,
      classSubjects,
      staff,
      learners,
      enrollments,
      learnerSubjectEnrollments,
      assessmentConfig,
      gradingScale,
      results,
      submissions,
      corrections,
      comments,
      attendance,
      snapshots,
      auditLogs,
    };
  }

  // --- Institutional Config & Structure (Admin RLS) ---
  public async updateSchoolSettings(schoolId: string, settings: SchoolSettings): Promise<SchoolSettings> {
    const payload = {
      school_id: schoolId,
      school_name: settings.schoolName,
      motto: settings.schoolMotto,
      address: settings.schoolAddress,
      phone: settings.schoolPhone,
      email: settings.schoolEmail,
      website: settings.schoolWebsite,
      headteacher_name: settings.headteacherName,
      headteacher_title: settings.headteacherTitle || 'Headteacher',
      official_reg_number: settings.officialRegNumber,
      exam_centre_number: settings.examCentreNumber,
      updated_at: new Date().toISOString(),
    };

    const existing = await this.client
      .from('school_settings')
      .select('id')
      .eq('school_id', schoolId)
      .maybeSingle();

    const { error } = existing.data?.id
      ? await this.client.from('school_settings').update(payload).eq('id', existing.data.id)
      : await this.client.from('school_settings').insert(payload);

    if (error) {
      this.throwNormalized(error, 'Failed to save school settings.');
    }

    await this.writeAuditLog('SETTINGS_UPDATED', 'Updated institutional profile and signature settings.');
    return { ...settings, schoolId };
  }

  public async ensureSchoolSection(schoolId: string, code: SchoolSectionCode): Promise<SchoolSectionEntity> {
    const { data: existing, error: selErr } = await this.client
      .from('school_sections')
      .select('*')
      .eq('school_id', schoolId)
      .eq('code', code)
      .maybeSingle();

    if (selErr) this.throwNormalized(selErr, 'Failed to verify school section.');
    if (existing) {
      return {
        id: String(existing.id),
        schoolId: String(existing.school_id),
        code: existing.code as SchoolSectionCode,
        name: String(existing.name),
        sortOrder: Number(existing.sort_order || 1),
      };
    }

    const sortMap: Record<SchoolSectionCode, number> = { ECD: 1, Primary: 2, Secondary: 3 };
    const { data: inserted, error: insErr } = await this.client
      .from('school_sections')
      .insert({
        school_id: schoolId,
        code,
        name: `${code} Section`,
        sort_order: sortMap[code],
      })
      .select('*')
      .single();

    if (insErr || !inserted) this.throwNormalized(insErr, 'Failed to create school section.');
    return {
      id: String(inserted.id),
      schoolId: String(inserted.school_id),
      code: inserted.code as SchoolSectionCode,
      name: String(inserted.name),
      sortOrder: Number(inserted.sort_order || 1),
    };
  }

  public async ensureSchoolGrade(
    schoolId: string,
    sectionCode: SchoolSectionCode,
    gradeName: string
  ): Promise<SchoolGrade> {
    const trimmed = gradeName.trim();
    const { data: existing, error: selErr } = await this.client
      .from('school_grades')
      .select('*')
      .eq('school_id', schoolId)
      .eq('name', trimmed)
      .maybeSingle();

    if (selErr) this.throwNormalized(selErr, 'Failed to inspect school grades.');
    if (existing) {
      return {
        id: String(existing.id),
        schoolId: String(existing.school_id),
        sectionId: String(existing.section_id),
        name: String(existing.name),
        sortOrder: Number(existing.sort_order || 1),
      };
    }

    const section = await this.ensureSchoolSection(schoolId, sectionCode);
    const { data: inserted, error: insErr } = await this.client
      .from('school_grades')
      .insert({
        school_id: schoolId,
        section_id: section.id,
        name: trimmed,
        sort_order: 1,
      })
      .select('*')
      .single();

    if (insErr || !inserted) this.throwNormalized(insErr, 'Failed to create grade definition.');
    return {
      id: String(inserted.id),
      schoolId: String(inserted.school_id),
      sectionId: String(inserted.section_id),
      name: String(inserted.name),
      sortOrder: Number(inserted.sort_order || 1),
    };
  }

  public async addAcademicYear(schoolId: string, yearData: Omit<AcademicYear, 'id'>): Promise<AcademicYear> {
    if (yearData.isCurrent) {
      await this.client
        .from('academic_years')
        .update({ is_current: false })
        .eq('school_id', schoolId)
        .eq('is_current', true);
    }

    const { data, error } = await this.client
      .from('academic_years')
      .insert({
        school_id: schoolId,
        name: yearData.name.trim(),
        start_date: yearData.startDate,
        end_date: yearData.endDate,
        is_current: Boolean(yearData.isCurrent),
      })
      .select('*')
      .single();

    if (error || !data) this.throwNormalized(error, 'Failed to create academic year.');
    await this.writeAuditLog('ACADEMIC_YEAR_ADDED', `Registered academic year ${data.name}`, String(data.id));
    return {
      id: String(data.id),
      schoolId: String(data.school_id),
      name: String(data.name),
      isCurrent: Boolean(data.is_current),
      startDate: String(data.start_date),
      endDate: String(data.end_date),
    };
  }

  public async setCurrentAcademicYear(schoolId: string, yearId: string): Promise<void> {
    const { error: resetErr } = await this.client
      .from('academic_years')
      .update({ is_current: false })
      .eq('school_id', schoolId)
      .eq('is_current', true);
    if (resetErr) this.throwNormalized(resetErr, 'Failed to clear current academic year flag.');

    const { error: setErr } = await this.client
      .from('academic_years')
      .update({ is_current: true })
      .eq('school_id', schoolId)
      .eq('id', yearId);
    if (setErr) this.throwNormalized(setErr, 'Failed to activate selected academic year.');

    await this.writeAuditLog('ACADEMIC_YEAR_ACTIVATED', 'Updated active academic year.', yearId);
  }

  public async addAcademicTerm(schoolId: string, termData: Omit<AcademicTerm, 'id'>): Promise<AcademicTerm> {
    if (termData.isCurrent) {
      await this.client
        .from('academic_terms')
        .update({ is_current: false })
        .eq('school_id', schoolId)
        .eq('is_current', true);
    }

    // Never include results_published / published_at / published_by_staff_id (trigger guard)
    const { data, error } = await this.client
      .from('academic_terms')
      .insert({
        school_id: schoolId,
        academic_year_id: termData.yearId,
        name: termData.name.trim(),
        start_date: termData.startDate,
        end_date: termData.endDate,
        total_days: termData.totalDays ?? 0,
        is_current: Boolean(termData.isCurrent),
      })
      .select('*')
      .single();

    if (error || !data) this.throwNormalized(error, 'Failed to create academic term.');
    await this.writeAuditLog('ACADEMIC_TERM_ADDED', `Configured academic term ${data.name}`, String(data.id));
    return {
      id: String(data.id),
      schoolId: String(data.school_id),
      yearId: String(data.academic_year_id),
      name: String(data.name),
      isCurrent: Boolean(data.is_current),
      totalDays: Number(data.total_days || 0),
      startDate: String(data.start_date),
      endDate: String(data.end_date),
      resultsPublished: Boolean(data.results_published),
      publishedAt: data.published_at ? String(data.published_at) : undefined,
      publishedByStaffId: data.published_by_staff_id ? String(data.published_by_staff_id) : undefined,
    };
  }

  public async updateAcademicTerm(
    schoolId: string,
    termId: string,
    updates: Partial<AcademicTerm>
  ): Promise<AcademicTerm> {
    if (updates.isCurrent) {
      await this.client
        .from('academic_terms')
        .update({ is_current: false })
        .eq('school_id', schoolId)
        .eq('is_current', true);
    }

    // Explicitly strip publication governance columns (only gma_publish_term_results may touch them)
    const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (updates.name !== undefined) patch.name = updates.name.trim();
    if (updates.startDate !== undefined) patch.start_date = updates.startDate;
    if (updates.endDate !== undefined) patch.end_date = updates.endDate;
    if (updates.totalDays !== undefined) patch.total_days = updates.totalDays;
    if (updates.isCurrent !== undefined) patch.is_current = updates.isCurrent;
    if (updates.yearId !== undefined) patch.academic_year_id = updates.yearId;

    const { data, error } = await this.client
      .from('academic_terms')
      .update(patch)
      .eq('school_id', schoolId)
      .eq('id', termId)
      .select('*')
      .single();

    if (error || !data) this.throwNormalized(error, 'Failed to update academic term.');
    await this.writeAuditLog('ACADEMIC_TERM_UPDATED', `Updated configuration for ${data.name}`, termId);
    return {
      id: String(data.id),
      schoolId: String(data.school_id),
      yearId: String(data.academic_year_id),
      name: String(data.name),
      isCurrent: Boolean(data.is_current),
      totalDays: Number(data.total_days || 0),
      startDate: String(data.start_date),
      endDate: String(data.end_date),
      resultsPublished: Boolean(data.results_published),
      publishedAt: data.published_at ? String(data.published_at) : undefined,
      publishedByStaffId: data.published_by_staff_id ? String(data.published_by_staff_id) : undefined,
    };
  }

  private normalizeSectionCode(raw: string): SchoolSectionCode {
    const val = (raw || '').trim().toLowerCase();
    if (val === 'ecd') return 'ECD';
    if (val === 'primary') return 'Primary';
    return 'Secondary';
  }

  public async addClass(
    schoolId: string,
    classData: Omit<SchoolClass, 'id' | 'learnerCount'>
  ): Promise<SchoolClass> {
    const sectionCode = this.normalizeSectionCode(classData.section);
    const section = await this.ensureSchoolSection(schoolId, sectionCode);
    const grade = classData.gradeLevel.trim()
      ? await this.ensureSchoolGrade(schoolId, sectionCode, classData.gradeLevel)
      : undefined;

    const { data, error } = await this.client
      .from('school_classes')
      .insert({
        school_id: schoolId,
        section_id: classData.sectionId || section.id,
        grade_id: classData.gradeId || grade?.id || null,
        name: classData.name.trim(),
        grade_level: classData.gradeLevel.trim(),
        section: sectionCode,
        capacity: classData.capacity ?? null,
        class_teacher_staff_id: classData.classTeacherId || null,
      })
      .select('*')
      .single();

    if (error || !data) this.throwNormalized(error, 'Failed to create class.');

    if (classData.classTeacherId) {
      await this.assignClassTeacher(schoolId, String(data.id), classData.classTeacherId);
    }

    await this.writeAuditLog('CLASS_CREATED', `Created class ${data.name}`, String(data.id));
    return {
      id: String(data.id),
      schoolId: String(data.school_id),
      sectionId: data.section_id ? String(data.section_id) : undefined,
      gradeId: data.grade_id ? String(data.grade_id) : undefined,
      name: String(data.name),
      gradeLevel: String(data.grade_level || ''),
      section: String(data.section || sectionCode),
      classTeacherId: classData.classTeacherId || '',
      classTeacherName: classData.classTeacherName || '',
      learnerCount: 0,
      capacity: data.capacity !== null && data.capacity !== undefined ? Number(data.capacity) : undefined,
    };
  }

  public async updateClass(
    schoolId: string,
    classId: string,
    updates: Partial<SchoolClass>
  ): Promise<SchoolClass> {
    const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (updates.name !== undefined) patch.name = updates.name.trim();
    if (updates.gradeLevel !== undefined) patch.grade_level = updates.gradeLevel.trim();
    if (updates.section !== undefined) {
      const code = this.normalizeSectionCode(updates.section);
      const sec = await this.ensureSchoolSection(schoolId, code);
      patch.section = code;
      patch.section_id = sec.id;
    }
    if (updates.capacity !== undefined) patch.capacity = updates.capacity;

    const { data, error } = await this.client
      .from('school_classes')
      .update(patch)
      .eq('school_id', schoolId)
      .eq('id', classId)
      .select('*')
      .single();

    if (error || !data) this.throwNormalized(error, 'Failed to update class details.');
    await this.writeAuditLog('CLASS_UPDATED', `Updated details for ${data.name}`, classId);
    return {
      id: String(data.id),
      schoolId: String(data.school_id),
      sectionId: data.section_id ? String(data.section_id) : undefined,
      gradeId: data.grade_id ? String(data.grade_id) : undefined,
      name: String(data.name),
      gradeLevel: String(data.grade_level || ''),
      section: String(data.section),
      classTeacherId: data.class_teacher_staff_id ? String(data.class_teacher_staff_id) : '',
      classTeacherName: updates.classTeacherName || '',
      learnerCount: updates.learnerCount || 0,
      capacity: data.capacity !== null && data.capacity !== undefined ? Number(data.capacity) : undefined,
    };
  }

  public async assignClassTeacher(schoolId: string, classId: string, teacherId: string): Promise<void> {
    // Clear prior class teacher flag for this class so uq_one_class_teacher_per_class never collides
    await this.client
      .from('staff_class_assignments')
      .update({ is_class_teacher: false })
      .eq('school_id', schoolId)
      .eq('class_id', classId)
      .eq('is_class_teacher', true);

    const { data: existingAssign } = await this.client
      .from('staff_class_assignments')
      .select('id')
      .eq('school_id', schoolId)
      .eq('class_id', classId)
      .eq('staff_id', teacherId)
      .maybeSingle();

    const { error: assignErr } = existingAssign?.id
      ? await this.client
          .from('staff_class_assignments')
          .update({ is_class_teacher: true })
          .eq('id', existingAssign.id)
      : await this.client.from('staff_class_assignments').insert({
          school_id: schoolId,
          staff_id: teacherId,
          class_id: classId,
          is_class_teacher: true,
        });

    if (assignErr) this.throwNormalized(assignErr, 'Failed to assign Class Teacher.');

    // trg_sync_class_teacher_assignment also updates school_classes, keep class row updated cleanly too
    await this.client
      .from('school_classes')
      .update({ class_teacher_staff_id: teacherId, updated_at: new Date().toISOString() })
      .eq('school_id', schoolId)
      .eq('id', classId);

    await this.writeAuditLog('CLASS_TEACHER_ASSIGNED', 'Assigned Class Teacher for class.', classId);
  }

  public async addSubject(schoolId: string, subjectData: Omit<Subject, 'id'>): Promise<Subject> {
    const normalizedCode = subjectData.code.trim().toUpperCase();
    const { data, error } = await this.client
      .from('subjects')
      .insert({
        school_id: schoolId,
        name: subjectData.name.trim(),
        code: normalizedCode,
        category: subjectData.category || 'Core',
        section: subjectData.section || 'All',
        grades_applicable: subjectData.gradesApplicable || [],
        is_core: subjectData.isCore ?? subjectData.category === 'Core',
      })
      .select('*')
      .single();

    if (error || !data) this.throwNormalized(error, 'Failed to create subject.');
    await this.writeAuditLog('SUBJECT_CREATED', `Added subject ${data.name} (${data.code})`, String(data.id));
    return {
      id: String(data.id),
      schoolId: String(data.school_id),
      code: String(data.code),
      name: String(data.name),
      category: data.category as Subject['category'],
      section: data.section as Subject['section'],
      gradesApplicable: Array.isArray(data.grades_applicable) ? data.grades_applicable : [],
      isCore: Boolean(data.is_core),
    };
  }

  public async setClassSubjects(
    schoolId: string,
    classId: string,
    yearId: string,
    termId: string,
    mappings: { subjectId: string; isCompulsory: boolean; isActive?: boolean }[]
  ): Promise<ClassSubjectMapping[]> {
    const { data: existingRows, error: fetchErr } = await this.client
      .from('class_subjects')
      .select('*')
      .eq('school_id', schoolId)
      .eq('class_id', classId)
      .eq('academic_term_id', termId);

    if (fetchErr) this.throwNormalized(fetchErr, 'Failed to inspect class subject curriculum.');

    const desiredMap = new Map(mappings.map(m => [m.subjectId, m]));

    // Deactivate subjects removed from active class curriculum
    for (const row of existingRows || []) {
      if (!desiredMap.has(String(row.subject_id)) && row.is_active) {
        const { error: deactErr } = await this.client
          .from('class_subjects')
          .update({ is_active: false })
          .eq('id', row.id);
        if (deactErr) this.throwNormalized(deactErr, 'Failed to update class curriculum.');
      }
    }

    const saved: ClassSubjectMapping[] = [];
    for (const m of mappings) {
      const existing = (existingRows || []).find((r: any) => String(r.subject_id) === m.subjectId);
      const isActive = m.isActive ?? true;
      if (existing) {
        const { data, error } = await this.client
          .from('class_subjects')
          .update({ is_compulsory: m.isCompulsory, is_active: isActive })
          .eq('id', existing.id)
          .select('*')
          .single();
        if (error || !data) this.throwNormalized(error, 'Failed to update class subject mapping.');
        saved.push({
          id: String(data.id),
          schoolId: String(data.school_id),
          classId: String(data.class_id),
          subjectId: String(data.subject_id),
          yearId: String(data.academic_year_id),
          termId: String(data.academic_term_id),
          isCompulsory: Boolean(data.is_compulsory),
          isActive: Boolean(data.is_active),
        });
      } else {
        const { data, error } = await this.client
          .from('class_subjects')
          .insert({
            school_id: schoolId,
            class_id: classId,
            subject_id: m.subjectId,
            academic_year_id: yearId,
            academic_term_id: termId,
            is_compulsory: m.isCompulsory,
            is_active: isActive,
          })
          .select('*')
          .single();
        if (error || !data) this.throwNormalized(error, 'Failed to create class subject mapping.');
        saved.push({
          id: String(data.id),
          schoolId: String(data.school_id),
          classId: String(data.class_id),
          subjectId: String(data.subject_id),
          yearId: String(data.academic_year_id),
          termId: String(data.academic_term_id),
          isCompulsory: Boolean(data.is_compulsory),
          isActive: Boolean(data.is_active),
        });
      }
    }

    await this.writeAuditLog(
      'CLASS_CURRICULUM_UPDATED',
      `Configured ${saved.filter(s => s.isActive).length} curriculum subject(s) for class ${classId} in term ${termId}.`,
      classId
    );
    return saved;
  }

  public async updateAssessmentConfig(
    schoolId: string,
    config: AssessmentConfig
  ): Promise<AssessmentConfig> {
    const policyError = getAssessmentPolicyError(config);
    if (policyError) throw new Error(policyError);

    const query = this.client.from('assessment_configs').select('id').eq('school_id', schoolId);
    const { data: existing, error: selErr } = config.termId
      ? await query.eq('academic_term_id', config.termId).maybeSingle()
      : await query.is('academic_year_id', null).is('academic_term_id', null).maybeSingle();

    if (selErr) this.throwNormalized(selErr, 'Failed to read assessment configuration.');

    const payload = {
      school_id: schoolId,
      academic_year_id: config.termId ? config.yearId || null : null,
      academic_term_id: config.termId || null,
      ca_weight: config.caWeight,
      exam_weight: config.examWeight,
      max_ca_mark: config.maxCaMark,
      max_exam_mark: config.maxExamMark,
      pass_mark: config.passMark,
      updated_at: new Date().toISOString(),
    };

    const { data, error } = existing?.id
      ? await this.client.from('assessment_configs').update(payload).eq('id', existing.id).select('*').single()
      : await this.client.from('assessment_configs').insert(payload).select('*').single();

    if (error || !data) this.throwNormalized(error, 'Failed to save assessment configuration.');

    await this.writeAuditLog(
      'ASSESSMENT_CONFIG_UPDATED',
      `Configured CA Weight: ${config.caWeight}%, Exam Weight: ${config.examWeight}%`
    );

    return {
      id: String(data.id),
      yearId: data.academic_year_id ? String(data.academic_year_id) : null,
      termId: data.academic_term_id ? String(data.academic_term_id) : null,
      caWeight: Number(data.ca_weight),
      examWeight: Number(data.exam_weight),
      maxCaMark: Number(data.max_ca_mark),
      maxExamMark: Number(data.max_exam_mark),
      passMark: Number(data.pass_mark),
    };
  }

  public async updateGradingScale(
    schoolId: string,
    scale: GradingScaleTier[],
    scope?: { yearId?: string | null; termId?: string | null }
  ): Promise<GradingScaleTier[]> {
    const policyError = getGradingPolicyError(scale);
    if (policyError) throw new Error(policyError);

    const termId = scope?.termId || null;
    const yearId = termId ? scope?.yearId || null : null;

    let delQuery = this.client.from('grading_scales').delete().eq('school_id', schoolId);
    delQuery = termId
      ? delQuery.eq('academic_term_id', termId)
      : delQuery.is('academic_year_id', null).is('academic_term_id', null);

    const { error: delErr } = await delQuery;
    if (delErr) this.throwNormalized(delErr, 'Failed to clear previous grading scale tiers.');

    const rows = scale.map((tier, idx) => ({
      school_id: schoolId,
      academic_year_id: yearId,
      academic_term_id: termId,
      min_score: tier.minMark,
      max_score: tier.maxMark,
      grade: tier.grade.trim(),
      gpa_point: tier.gpaPoint,
      descriptor: tier.descriptor.trim(),
      sort_order: tier.sortOrder ?? idx + 1,
    }));

    const { data, error } = await this.client.from('grading_scales').insert(rows).select('*');
    if (error || !data) this.throwNormalized(error, 'Failed to save grading scale definitions.');

    await this.writeAuditLog(
      'GRADING_SCALE_UPDATED',
      `Updated grading boundary definitions (${data.length} tiers)`
    );

    return data.map((row: any) => ({
      id: String(row.id),
      yearId: row.academic_year_id ? String(row.academic_year_id) : null,
      termId: row.academic_term_id ? String(row.academic_term_id) : null,
      grade: String(row.grade),
      minMark: Number(row.min_score),
      maxMark: Number(row.max_score),
      gpaPoint: Number(row.gpa_point),
      descriptor: String(row.descriptor),
      sortOrder: Number(row.sort_order || 1),
    }));
  }

  // --- Learners & Enrolments ---
  public async addLearner(
    schoolId: string,
    learnerData: Omit<Learner, 'id' | 'studentId' | 'status' | 'enrollmentYear'> & {
      studentId?: string;
    },
    currentYearId?: string
  ): Promise<{ learner: Learner; enrollment?: LearnerEnrollmentHistory }> {
    const yearNum = new Date().getFullYear();
    const studentId =
      learnerData.studentId?.trim().toUpperCase() ||
      `GMA-${yearNum}-${String(Math.floor(100 + Math.random() * 900))}`;

    const { data, error } = await this.client
      .from('learners')
      .insert({
        school_id: schoolId,
        student_id: studentId,
        first_name: learnerData.firstName.trim(),
        last_name: learnerData.lastName.trim(),
        gender: learnerData.gender,
        date_of_birth: learnerData.dob,
        current_class_id: learnerData.classId,
        parent_name: learnerData.parentName.trim(),
        parent_phone: learnerData.parentPhone.trim(),
        parent_email: learnerData.parentEmail?.trim() || null,
        status: 'active',
        enrollment_year: yearNum,
      })
      .select('*')
      .single();

    if (error || !data) this.throwNormalized(error, 'Failed to register learner.');

    let enrollment: LearnerEnrollmentHistory | undefined;
    if (currentYearId) {
      const { data: enrRow, error: enrErr } = await this.client
        .from('learner_enrollments')
        .insert({
          school_id: schoolId,
          learner_id: data.id,
          academic_year_id: currentYearId,
          class_id: learnerData.classId,
          is_current: true,
        })
        .select('*')
        .single();

      if (!enrErr && enrRow) {
        enrollment = {
          id: String(enrRow.id),
          schoolId: String(enrRow.school_id),
          learnerId: String(enrRow.learner_id),
          academicYearId: String(enrRow.academic_year_id),
          classId: String(enrRow.class_id),
          isCurrent: Boolean(enrRow.is_current),
          enrolledAt: String(enrRow.enrolled_at),
        };
      }
    }

    await this.writeAuditLog(
      'LEARNER_REGISTERED',
      `Enrolled learner ${data.first_name} ${data.last_name} (${data.student_id})`,
      String(data.id)
    );

    return {
      learner: {
        id: String(data.id),
        schoolId: String(data.school_id),
        studentId: String(data.student_id),
        firstName: String(data.first_name),
        lastName: String(data.last_name),
        gender: data.gender === 'F' ? 'F' : 'M',
        dob: String(data.date_of_birth || ''),
        classId: String(data.current_class_id),
        className: learnerData.className,
        gradeLevel: learnerData.gradeLevel,
        parentName: String(data.parent_name || ''),
        parentPhone: String(data.parent_phone || ''),
        parentEmail: data.parent_email ? String(data.parent_email) : undefined,
        status: (data.status || 'active') as Learner['status'],
        enrollmentYear: Number(data.enrollment_year || yearNum),
      },
      enrollment,
    };
  }

  public async updateLearner(
    schoolId: string,
    learnerId: string,
    updates: Partial<Omit<Learner, 'id'>>,
    meta?: { className?: string; gradeLevel?: string }
  ): Promise<Learner> {
    const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (updates.studentId !== undefined) patch.student_id = updates.studentId.trim().toUpperCase();
    if (updates.firstName !== undefined) patch.first_name = updates.firstName.trim();
    if (updates.lastName !== undefined) patch.last_name = updates.lastName.trim();
    if (updates.gender !== undefined) patch.gender = updates.gender;
    if (updates.dob !== undefined) patch.date_of_birth = updates.dob;
    if (updates.classId !== undefined) patch.current_class_id = updates.classId;
    if (updates.parentName !== undefined) patch.parent_name = updates.parentName.trim();
    if (updates.parentPhone !== undefined) patch.parent_phone = updates.parentPhone.trim();
    if (updates.parentEmail !== undefined) patch.parent_email = updates.parentEmail?.trim() || null;
    if (updates.status !== undefined) patch.status = updates.status;

    const { data, error } = await this.client
      .from('learners')
      .update(patch)
      .eq('school_id', schoolId)
      .eq('id', learnerId)
      .select('*')
      .single();

    if (error || !data) this.throwNormalized(error, 'Failed to update learner record.');

    await this.writeAuditLog(
      'LEARNER_UPDATED',
      `Updated profile for ${data.first_name} ${data.last_name} (${data.student_id})`,
      learnerId
    );

    return {
      id: String(data.id),
      schoolId: String(data.school_id),
      studentId: String(data.student_id),
      firstName: String(data.first_name),
      lastName: String(data.last_name),
      gender: data.gender === 'F' ? 'F' : 'M',
      dob: String(data.date_of_birth || ''),
      classId: String(data.current_class_id),
      className: meta?.className || updates.className || '',
      gradeLevel: meta?.gradeLevel || updates.gradeLevel || '',
      parentName: String(data.parent_name || ''),
      parentPhone: String(data.parent_phone || ''),
      parentEmail: data.parent_email ? String(data.parent_email) : undefined,
      status: (data.status || 'active') as Learner['status'],
      enrollmentYear: Number(data.enrollment_year),
    };
  }

  public async promoteLearner(
    schoolId: string,
    learnerId: string,
    targetClassId: string,
    academicYearId: string
  ): Promise<LearnerEnrollmentHistory> {
    await this.client
      .from('learner_enrollments')
      .update({ is_current: false, ended_at: new Date().toISOString() })
      .eq('school_id', schoolId)
      .eq('learner_id', learnerId)
      .eq('is_current', true);

    const { data: enr, error: enrErr } = await this.client
      .from('learner_enrollments')
      .insert({
        school_id: schoolId,
        learner_id: learnerId,
        academic_year_id: academicYearId,
        class_id: targetClassId,
        is_current: true,
      })
      .select('*')
      .single();

    if (enrErr || !enr) this.throwNormalized(enrErr, 'Failed to record learner class promotion/transfer.');

    const { error: lrnErr } = await this.client
      .from('learners')
      .update({ current_class_id: targetClassId, updated_at: new Date().toISOString() })
      .eq('school_id', schoolId)
      .eq('id', learnerId);

    if (lrnErr) this.throwNormalized(lrnErr, 'Failed to update learner current class.');

    await this.writeAuditLog(
      'LEARNER_PROMOTED_OR_TRANSFERRED',
      `Moved learner ${learnerId} to class ${targetClassId} for academic year ${academicYearId}.`,
      learnerId
    );

    return {
      id: String(enr.id),
      schoolId: String(enr.school_id),
      learnerId: String(enr.learner_id),
      academicYearId: String(enr.academic_year_id),
      classId: String(enr.class_id),
      isCurrent: Boolean(enr.is_current),
      enrolledAt: String(enr.enrolled_at),
    };
  }

  public async setLearnerSubjectEnrollments(
    schoolId: string,
    learnerId: string,
    classId: string,
    yearId: string,
    termId: string,
    enrollments: { subjectId: string; status: 'enrolled' | 'exempt' | 'dropped'; isCompulsory?: boolean }[]
  ): Promise<LearnerSubjectEnrollment[]> {
    const { data: existingRows, error: fetchErr } = await this.client
      .from('learner_subject_enrollments')
      .select('*')
      .eq('school_id', schoolId)
      .eq('learner_id', learnerId)
      .eq('academic_term_id', termId);

    if (fetchErr) this.throwNormalized(fetchErr, 'Failed to fetch learner subject enrollments.');

    const saved: LearnerSubjectEnrollment[] = [];
    for (const entry of enrollments) {
      const existing = (existingRows || []).find((r: any) => String(r.subject_id) === entry.subjectId);
      if (existing) {
        const { data, error } = await this.client
          .from('learner_subject_enrollments')
          .update({
            class_id: classId,
            status: entry.status,
            is_compulsory: entry.isCompulsory ?? existing.is_compulsory,
            updated_at: new Date().toISOString(),
          })
          .eq('id', existing.id)
          .select('*')
          .single();
        if (error || !data) this.throwNormalized(error, 'Failed to update learner subject enrollment.');
        saved.push({
          id: String(data.id),
          schoolId: String(data.school_id),
          learnerId: String(data.learner_id),
          classId: String(data.class_id),
          subjectId: String(data.subject_id),
          yearId: String(data.academic_year_id),
          termId: String(data.academic_term_id),
          isCompulsory: Boolean(data.is_compulsory),
          status: data.status as LearnerSubjectEnrollment['status'],
        });
      } else {
        const { data, error } = await this.client
          .from('learner_subject_enrollments')
          .insert({
            school_id: schoolId,
            learner_id: learnerId,
            class_id: classId,
            subject_id: entry.subjectId,
            academic_year_id: yearId,
            academic_term_id: termId,
            is_compulsory: entry.isCompulsory ?? true,
            status: entry.status,
          })
          .select('*')
          .single();
        if (error || !data) this.throwNormalized(error, 'Failed to create learner subject enrollment.');
        saved.push({
          id: String(data.id),
          schoolId: String(data.school_id),
          learnerId: String(data.learner_id),
          classId: String(data.class_id),
          subjectId: String(data.subject_id),
          yearId: String(data.academic_year_id),
          termId: String(data.academic_term_id),
          isCompulsory: Boolean(data.is_compulsory),
          status: data.status as LearnerSubjectEnrollment['status'],
        });
      }
    }

    await this.writeAuditLog(
      'LEARNER_SUBJECT_ENROLLMENTS_UPDATED',
      `Updated subject enrolments for learner ${learnerId} in term ${termId}.`,
      learnerId
    );
    return saved;
  }

  // --- Workflow RPC Callers ---
  public async saveSubjectMarksRpc(
    classId: string,
    subjectId: string,
    termId: string,
    entries: { learnerId: string; caMark: number | null; examMark: number | null; remarks?: string }[]
  ): Promise<number> {
    const { data, error } = await this.client.rpc('gma_save_subject_marks', {
      p_class_id: classId,
      p_subject_id: subjectId,
      p_term_id: termId,
      p_entries: entries.map(e => ({
        learnerId: e.learnerId,
        caMark: e.caMark,
        examMark: e.examMark,
        remarks: e.remarks ?? '',
      })),
    });

    if (error) this.throwNormalized(error, 'Failed to save marks to Supabase.');
    return Number(data ?? entries.length);
  }

  public async submitClassResultsRpc(
    classId: string,
    subjectId: string,
    termId: string
  ): Promise<Record<string, unknown>> {
    const { data, error } = await this.client.rpc('gma_submit_class_results', {
      p_class_id: classId,
      p_subject_id: subjectId,
      p_term_id: termId,
    });

    if (error || !data) this.throwNormalized(error, 'Submission blocked or failed.');
    return data as Record<string, unknown>;
  }

  public async reviewSubmissionRpc(
    submissionId: string,
    approve: boolean,
    comments?: string
  ): Promise<Record<string, unknown>> {
    const { data, error } = await this.client.rpc('gma_review_submission', {
      p_submission_id: submissionId,
      p_approve: approve,
      p_comments: comments ?? null,
    });

    if (error || !data) this.throwNormalized(error, 'Failed to review class submission.');
    return data as Record<string, unknown>;
  }

  public async requestCorrectionRpc(
    subjectResultId: string,
    newCaMark: number,
    newExamMark: number,
    reason: string
  ): Promise<Record<string, unknown>> {
    const { data, error } = await this.client.rpc('gma_request_correction', {
      p_subject_result_id: subjectResultId,
      p_new_ca_mark: newCaMark,
      p_new_exam_mark: newExamMark,
      p_reason: reason,
    });

    if (error || !data) this.throwNormalized(error, 'Failed to submit mark correction request.');
    return data as Record<string, unknown>;
  }

  public async authorizeCorrectionRpc(
    correctionId: string,
    authorize: boolean,
    rejectionReason?: string
  ): Promise<Record<string, unknown>> {
    const { data, error } = await this.client.rpc('gma_authorize_correction', {
      p_correction_id: correctionId,
      p_authorize: authorize,
      p_rejection_reason: rejectionReason ?? null,
    });

    if (error || !data) this.throwNormalized(error, 'Failed to process correction request.');
    return data as Record<string, unknown>;
  }

  public async saveClassTeacherCommentRpc(
    learnerId: string,
    termId: string,
    comment: string
  ): Promise<TerminalComment> {
    const { data, error } = await this.client.rpc('gma_save_class_teacher_comment', {
      p_learner_id: learnerId,
      p_term_id: termId,
      p_comment: comment,
    });

    if (error || !data) this.throwNormalized(error, 'Failed to save class teacher comment.');
    const row = data as Record<string, unknown>;
    return {
      id: String(row.id),
      learnerId: String(row.learner_id),
      yearId: String(row.academic_year_id),
      termId: String(row.term_id),
      classTeacherComment: row.class_teacher_comment ? String(row.class_teacher_comment) : '',
      classTeacherName: row.class_teacher_name ? String(row.class_teacher_name) : undefined,
      classTeacherSignedDate: row.class_teacher_signed_date
        ? String(row.class_teacher_signed_date)
        : undefined,
      headteacherComment: row.headteacher_comment ? String(row.headteacher_comment) : undefined,
      headteacherName: row.headteacher_name ? String(row.headteacher_name) : undefined,
      headteacherSignedDate: row.headteacher_signed_date
        ? String(row.headteacher_signed_date)
        : undefined,
      updatedAt: String(row.updated_at),
    };
  }

  public async saveHeadteacherCommentRpc(
    learnerId: string,
    termId: string,
    comment: string
  ): Promise<TerminalComment> {
    const { data, error } = await this.client.rpc('gma_save_headteacher_comment', {
      p_learner_id: learnerId,
      p_term_id: termId,
      p_comment: comment,
    });

    if (error || !data) this.throwNormalized(error, 'Failed to save headteacher endorsement.');
    const row = data as Record<string, unknown>;
    return {
      id: String(row.id),
      learnerId: String(row.learner_id),
      yearId: String(row.academic_year_id),
      termId: String(row.term_id),
      classTeacherComment: row.class_teacher_comment ? String(row.class_teacher_comment) : undefined,
      classTeacherName: row.class_teacher_name ? String(row.class_teacher_name) : undefined,
      classTeacherSignedDate: row.class_teacher_signed_date
        ? String(row.class_teacher_signed_date)
        : undefined,
      headteacherComment: row.headteacher_comment ? String(row.headteacher_comment) : '',
      headteacherName: row.headteacher_name ? String(row.headteacher_name) : undefined,
      headteacherSignedDate: row.headteacher_signed_date
        ? String(row.headteacher_signed_date)
        : undefined,
      updatedAt: String(row.updated_at),
    };
  }

  public async upsertAttendanceRpc(params: {
    learnerId: string;
    termId: string;
    daysPresent: number;
    daysAbsent: number;
    allowCorrection?: boolean;
    correctionReason?: string;
  }): Promise<AttendanceRecord> {
    const { data, error } = await this.client.rpc('gma_upsert_attendance', {
      p_learner_id: params.learnerId,
      p_term_id: params.termId,
      p_days_present: params.daysPresent,
      p_days_absent: params.daysAbsent,
      p_allow_correction: Boolean(params.allowCorrection),
      p_correction_reason: params.correctionReason ?? null,
    });

    if (error || !data) this.throwNormalized(error, 'Failed to save attendance record.');
    const row = data as Record<string, unknown>;
    return {
      id: String(row.id),
      learnerId: String(row.learner_id),
      yearId: String(row.academic_year_id),
      termId: String(row.term_id),
      classId: String(row.class_id),
      termTotalDays:
        row.term_total_days !== undefined
          ? Number(row.term_total_days)
          : Number(row.days_present || 0) + Number(row.days_absent || 0),
      daysPresent: Number(row.days_present || 0),
      daysAbsent: Number(row.days_absent || 0),
      recordedBy: String(row.recorded_by_name || ''),
      correctionReason: row.correction_reason ? String(row.correction_reason) : undefined,
      updatedAt: String(row.updated_at),
    };
  }

  public async publishTermResultsRpc(
    termId: string,
    publish: boolean,
    amendmentReason?: string
  ): Promise<number> {
    const { data, error } = await this.client.rpc('gma_publish_term_results', {
      p_term_id: termId,
      p_publish: publish,
      p_amendment_reason: amendmentReason ?? null,
    });

    if (error) this.throwNormalized(error, 'Failed to publish or retract term results.');
    return Number(data ?? 0);
  }

  public async writeAuditLog(action: string, details: string, targetId?: string): Promise<void> {
    try {
      await this.client.rpc('gma_write_audit_log', {
        p_action: action,
        p_details: details,
        p_target_id: targetId ?? null,
      });
    } catch {
      // Non-fatal if audit RPC fails on read-only fallback
    }
  }

  // --- Conflict Timestamp Checks for Offline Sync ---
  public async fetchLatestMarkUpdatedAt(
    classId: string,
    subjectId: string,
    termId: string
  ): Promise<string | null> {
    const { data, error } = await this.client
      .from('subject_results')
      .select('updated_at')
      .eq('class_id', classId)
      .eq('subject_id', subjectId)
      .eq('term_id', termId)
      .order('updated_at', { ascending: false })
      .limit(1);

    if (error || !data || data.length === 0) return null;
    return data[0].updated_at ? String(data[0].updated_at) : null;
  }

  public async fetchAttendanceUpdatedAt(learnerId: string, termId: string): Promise<string | null> {
    const { data, error } = await this.client
      .from('attendance_records')
      .select('updated_at')
      .eq('learner_id', learnerId)
      .eq('term_id', termId)
      .maybeSingle();

    if (error || !data) return null;
    return data.updated_at ? String(data.updated_at) : null;
  }

  public async fetchTerminalCommentUpdatedAt(learnerId: string, termId: string): Promise<string | null> {
    const { data, error } = await this.client
      .from('terminal_comments')
      .select('updated_at')
      .eq('learner_id', learnerId)
      .eq('term_id', termId)
      .maybeSingle();

    if (error || !data) return null;
    return data.updated_at ? String(data.updated_at) : null;
  }
}
