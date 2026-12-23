/**
 * Growing Minds Academy Results Portal — Service Integration Boundary
 *
 * Purpose:
 * Defines the domain-level persistence and backend readiness contract separating UI/service
 * workflows from browser-only storage (`localStorage` + IndexedDB) so Supabase-backed
 * operations execute cleanly across online/offline transitions.
 *
 * Project Guardrails:
 * - Global default `workflowsSwitchedToRemote` remains `false` until production cutover.
 * - Per-module `RemoteModuleFlags` default to `false` locally and can be activated selectively
 *   for controlled verification and phased cutover without affecting default behaviour.
 * - Preserves IndexedDB/offline synchronization contracts intact.
 */

import {
  AcademicTerm,
  AcademicYear,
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
  PortalErrorCode,
  PortalOperationResult,
  PublicationPreview,
  RemoteModuleFlags,
  ReportCardSnapshot,
  SchoolClass,
  SchoolGrade,
  SchoolSectionEntity,
  SchoolSettings,
  StaffMember,
  Subject,
  SubjectResult,
  TerminalComment,
  UserRole,
  UserSession,
} from '../../types';
import { getSupabaseStatus, type SupabaseConfigurationStatus } from '../../lib/supabase';

export type PortalPersistenceMode = 'local' | 'supabase';

export const DEFAULT_REMOTE_MODULE_FLAGS: RemoteModuleFlags = {
  schoolConfig: false,
  learners: false,
  staffHydration: false,
  marksAndSubmissions: false,
  approvalsAndCorrections: false,
  comments: false,
  attendance: false,
  publicationAndSnapshots: false,
};

export interface PortalBackendReadiness {
  activeMode: PortalPersistenceMode;
  supabase: SupabaseConfigurationStatus;
  workflowsSwitchedToRemote: false;
  remoteModules: RemoteModuleFlags;
}

export function getPortalBackendReadiness(
  remoteModules: RemoteModuleFlags = DEFAULT_REMOTE_MODULE_FLAGS
): PortalBackendReadiness {
  return {
    activeMode: 'local',
    supabase: getSupabaseStatus(),
    // Strictly false across Phase 2 source code prior to production deployment approval
    workflowsSwitchedToRemote: false,
    remoteModules: { ...remoteModules },
  };
}

export function normalizeSupabaseError(
  err: unknown,
  fallbackMessage = 'An unexpected server error occurred.'
): { message: string; errorCode: PortalErrorCode } {
  const raw =
    typeof err === 'string'
      ? err
      : err && typeof err === 'object' && 'message' in err
      ? String((err as { message?: unknown }).message || '')
      : '';

  const lower = raw.toLowerCase();

  if (!raw.trim()) {
    return { message: fallbackMessage, errorCode: 'REMOTE_ERROR' };
  }

  if (
    lower.includes('jwt expired') ||
    lower.includes('token expired') ||
    lower.includes('session expired') ||
    lower.includes('parent verification token') ||
    lower.includes('parent session token') ||
    lower.includes('invalid or expired')
  ) {
    return {
      message: 'Your session has expired. Please sign in again to continue.',
      errorCode: 'SESSION_EXPIRED',
    };
  }

  if (
    lower.includes('authentication required') ||
    lower.includes('authenticated active staff') ||
    lower.includes('not authenticated')
  ) {
    return {
      message: 'Authentication is required to perform this action.',
      errorCode: 'UNAUTHENTICATED',
    };
  }

  if (
    lower.includes('access denied') ||
    lower.includes('row-level security') ||
    lower.includes('permission denied') ||
    lower.includes('only an active headteacher') ||
    lower.includes('only an active system administrator') ||
    lower.includes('only assigned subject teachers') ||
    lower.includes('only the assigned class teacher') ||
    lower.includes('insufficient')
  ) {
    return {
      message: raw.replace(/^rpc error:\s*/i, '').trim() || 'You do not have permission for this operation.',
      errorCode: 'FORBIDDEN',
    };
  }

  if (lower.includes('rate limit') || lower.includes('too many')) {
    return {
      message: raw,
      errorCode: 'RATE_LIMITED',
    };
  }

  if (
    lower.includes('duplicate') ||
    lower.includes('unique constraint') ||
    lower.includes('already exists') ||
    lower.includes('already assigned')
  ) {
    return {
      message: raw.includes('student_id')
        ? 'That Student ID is already assigned to another learner.'
        : raw.includes('code')
        ? 'A record with that institutional code already exists.'
        : raw.includes('attendance')
        ? 'Attendance already exists for this learner and term. Authorize a correction to update it.'
        : raw,
      errorCode: 'CONFLICT',
    };
  }

  if (lower.includes('not found')) {
    return { message: raw, errorCode: 'NOT_FOUND' };
  }

  if (
    lower.includes('blocked:') ||
    lower.includes('exceeds allowed bounds') ||
    lower.includes('check constraint') ||
    lower.includes('invalid') ||
    lower.includes('required')
  ) {
    return { message: raw, errorCode: 'VALIDATION_ERROR' };
  }

  if (lower.includes('failed to fetch') || lower.includes('network') || lower.includes('offline')) {
    return {
      message: 'Network unavailable. Pending changes remain protected locally.',
      errorCode: 'OFFLINE',
    };
  }

  // Strip potentially noisy PostgreSQL internals while keeping actionable domain text
  const sanitized = raw
    .replace(/insert into .*|update public\..*|delete from .*/gi, '')
    .trim();

  return {
    message: sanitized || fallbackMessage,
    errorCode: 'REMOTE_ERROR',
  };
}

export async function getSupabaseFunctionErrorMessage(error: unknown): Promise<string | undefined> {
  if (!error || typeof error !== 'object' || !('context' in error)) {
    return undefined;
  }

  const context = (error as { context?: unknown }).context;
  if (!(context instanceof Response)) {
    return undefined;
  }

  try {
    const body: unknown = await context.clone().json();
    if (body && typeof body === 'object' && 'error' in body && typeof body.error === 'string') {
      return body.error;
    }
  } catch {
    return undefined;
  }

  return undefined;
}

export interface BootstrapStatusResult {
  configured: boolean;
  bootstrapped: boolean;
  reason?: string;
}

export interface FirstAdminBootstrapInput {
  setupToken: string;
  fullName: string;
  username: string;
  password: string;
  contactEmail?: string;
  phone?: string;
}

export interface RemoteStaffProvisionInput {
  fullName: string;
  staffId: string;
  username: string;
  password: string;
  role: 'teacher' | 'headteacher' | 'admin';
  contactEmail?: string;
  phone: string;
  status?: 'active' | 'inactive';
  assignedClasses?: StaffMember['assignedClasses'];
  mustChangePassword?: boolean;
}

export interface RemoteStaffGovernanceInput {
  staffId: string;
  staffCode?: string;
  fullName?: string;
  username?: string;
  contactEmail?: string;
  phone?: string;
  role?: 'teacher' | 'headteacher' | 'admin';
  status?: 'active' | 'inactive';
  assignedClasses?: StaffMember['assignedClasses'];
}

export interface PortalSessionBoundary {
  getCurrentSession(): UserSession | null;
  setSession(session: UserSession | null): void;
  logout(): void;
  loginParent(
    studentId: string,
    pin: string
  ): Promise<{ success: boolean; learner?: Learner; mustChangePin?: boolean; error?: string }>;
  loginStaff(
    username: string,
    password: string
  ): Promise<{
    success: boolean;
    staff?: StaffMember;
    requiresPasswordChange?: boolean;
    error?: string;
  }>;
  changeStaffPasswordRemote(
    currentPassword: string,
    newPassword: string
  ): Promise<{ success: boolean; error?: string }>;
  getBootstrapStatus(): Promise<BootstrapStatusResult>;
  bootstrapFirstAdmin(
    input: FirstAdminBootstrapInput
  ): Promise<{ success: boolean; error?: string }>;
  provisionStaffAccountRemote(
    input: RemoteStaffProvisionInput
  ): Promise<{ success: boolean; staff?: StaffMember; error?: string }>;
  resetStaffPasswordRemote(input: {
    staffId: string;
    newPassword: string;
    mustChangePassword?: boolean;
  }): Promise<{ success: boolean; error?: string }>;
  updateStaffAccountGovernanceRemote(
    input: RemoteStaffGovernanceInput
  ): Promise<{ success: boolean; staff?: StaffMember; error?: string }>;
  changePin(
    learnerId: string,
    oldPin: string,
    newPin: string
  ): Promise<{ success: boolean; error?: string }>;
  hydrateFromRemote(options?: { force?: boolean }): Promise<PortalOperationResult<{ hydratedAt: string }>>;
}

export interface PortalAuditBoundary {
  logAudit(
    userId: string,
    userName: string,
    userRole: UserRole,
    action: string,
    details: string,
    targetId?: string
  ): void;
  getAuditLogs(): AuditLogEntry[];
}

export interface PortalConfigurationBoundary {
  getSchoolSettings(): SchoolSettings;
  updateSchoolSettings(settings: SchoolSettings): void;
  updateSchoolSettingsAsync(settings: SchoolSettings): Promise<PortalOperationResult<SchoolSettings>>;
  getSections(): SchoolSectionEntity[];
  getGrades(): SchoolGrade[];
  ensureGradeAsync(sectionCode: 'ECD' | 'Primary' | 'Secondary', gradeName: string): Promise<PortalOperationResult<SchoolGrade>>;
  getAcademicYears(): AcademicYear[];
  addAcademicYear(yearData: Omit<AcademicYear, 'id'>): AcademicYear;
  addAcademicYearAsync(yearData: Omit<AcademicYear, 'id'>): Promise<PortalOperationResult<AcademicYear>>;
  setCurrentAcademicYearAsync(yearId: string): Promise<PortalOperationResult<void>>;
  getAcademicTerms(): AcademicTerm[];
  addAcademicTerm(termData: Omit<AcademicTerm, 'id'>): AcademicTerm;
  addAcademicTermAsync(termData: Omit<AcademicTerm, 'id'>): Promise<PortalOperationResult<AcademicTerm>>;
  updateAcademicTerm(termId: string, updates: Partial<AcademicTerm>): boolean;
  updateAcademicTermAsync(termId: string, updates: Partial<AcademicTerm>): Promise<PortalOperationResult<AcademicTerm>>;
  getClasses(): SchoolClass[];
  hydrateAdminClasses(): Promise<PortalOperationResult<{ count: number }>>;
  addClass(classData: Omit<SchoolClass, 'id' | 'learnerCount'>): SchoolClass;
  addClassAsync(classData: Omit<SchoolClass, 'id' | 'learnerCount'>): Promise<PortalOperationResult<SchoolClass>>;
  updateClass(classId: string, updates: Partial<SchoolClass>): boolean;
  updateClassAsync(classId: string, updates: Partial<SchoolClass>): Promise<PortalOperationResult<SchoolClass>>;
  assignClassTeacher(classId: string, teacherId: string): boolean;
  assignClassTeacherAsync(classId: string, teacherId: string): Promise<PortalOperationResult<void>>;
  getSubjects(): Subject[];
  addSubject(subjectData: Omit<Subject, 'id'>): Subject;
  addSubjectAsync(subjectData: Omit<Subject, 'id'>): Promise<PortalOperationResult<Subject>>;
  getClassSubjects(classId: string, termId: string): ClassSubjectMapping[];
  setClassSubjectsAsync(
    classId: string,
    termId: string,
    mappings: { subjectId: string; isCompulsory: boolean; isActive?: boolean }[]
  ): Promise<PortalOperationResult<ClassSubjectMapping[]>>;
  getGradingScale(): GradingScaleTier[];
  updateGradingScale(scale: GradingScaleTier[]): void;
  updateGradingScaleAsync(scale: GradingScaleTier[]): Promise<PortalOperationResult<GradingScaleTier[]>>;
  getAssessmentConfig(): AssessmentConfig;
  updateAssessmentConfig(config: AssessmentConfig): void;
  updateAssessmentConfigAsync(config: AssessmentConfig): Promise<PortalOperationResult<AssessmentConfig>>;
}

export interface PortalRegistryBoundary {
  getLearners(classId?: string): Learner[];
  getLearnerById(id: string): Learner | undefined;
  getLearnerByStudentId(studentId: string): Learner | undefined;
  addLearner(
    learnerData: Omit<Learner, 'id' | 'studentId' | 'status' | 'enrollmentYear'> & {
      studentId?: string;
    }
  ): Learner;
  addLearnerAsync(
    learnerData: Omit<Learner, 'id' | 'studentId' | 'status' | 'enrollmentYear'> & {
      studentId?: string;
    }
  ): Promise<PortalOperationResult<Learner>>;
  updateLearner(
    learnerId: string,
    updates: Partial<Omit<Learner, 'id'>>
  ): { success: boolean; error?: string };
  updateLearnerAsync(
    learnerId: string,
    updates: Partial<Omit<Learner, 'id'>>
  ): Promise<PortalOperationResult<Learner>>;
  promoteLearnerAsync(
    learnerId: string,
    targetClassId: string,
    academicYearId: string
  ): Promise<PortalOperationResult<LearnerEnrollmentHistory>>;
  getLearnerEnrollmentHistory(learnerId: string): LearnerEnrollmentHistory[];
  getLearnerSubjectEnrollments(learnerId: string, termId: string): LearnerSubjectEnrollment[];
  setLearnerSubjectEnrollmentsAsync(
    learnerId: string,
    classId: string,
    termId: string,
    enrollments: { subjectId: string; status: 'enrolled' | 'exempt' | 'dropped'; isCompulsory?: boolean }[]
  ): Promise<PortalOperationResult<LearnerSubjectEnrollment[]>>;
  resetLearnerPin(learnerId: string): string;
  resetLearnerPinRemote(
    learnerId: string
  ): Promise<{ success: boolean; temporaryPin?: string; error?: string }>;
  getStaff(): StaffMember[];
  getStaffById(id: string): StaffMember | undefined;
  addStaff(staffData: Omit<StaffMember, 'id'>): StaffMember;
  updateStaff(staffId: string, updates: Partial<StaffMember>): boolean;
  toggleStaffStatus(staffId: string): boolean;
}

export interface PortalTerminalCommentBoundary {
  getTerminalComment(learnerId: string, termId: string): TerminalComment | undefined;
  getTerminalCommentsForClass(
    classId: string,
    termId: string
  ): Record<string, TerminalComment>;
  updateHeadteacherComment(
    learnerId: string,
    yearId: string,
    termId: string,
    comment: string
  ): void;
  updateHeadteacherCommentAsync(
    learnerId: string,
    yearId: string,
    termId: string,
    comment: string
  ): Promise<PortalOperationResult<TerminalComment>>;
  updateHeadteacherCommentsBatch(
    updates: { learnerId: string; comment: string }[],
    yearId: string,
    termId: string
  ): void;
  updateHeadteacherCommentsBatchAsync(
    updates: { learnerId: string; comment: string }[],
    yearId: string,
    termId: string
  ): Promise<PortalOperationResult<{ count: number }>>;
  updateClassTeacherComment(
    learnerId: string,
    yearId: string,
    termId: string,
    comment: string
  ): void;
  updateClassTeacherCommentAsync(
    learnerId: string,
    yearId: string,
    termId: string,
    comment: string
  ): Promise<PortalOperationResult<TerminalComment>>;
  updateClassTeacherCommentsBatch(
    updates: { learnerId: string; comment: string }[],
    yearId: string,
    termId: string
  ): void;
  updateClassTeacherCommentsBatchAsync(
    updates: { learnerId: string; comment: string }[],
    yearId: string,
    termId: string
  ): Promise<PortalOperationResult<{ count: number }>>;
}

export interface PortalAssessmentBoundary {
  getPublishedResultsForLearner(learnerId: string, termId?: string): SubjectResult[];
  getAllResults(): SubjectResult[];
  getResults(classId: string, subjectId: string, termId: string): SubjectResult[];
  saveSubjectMarks(
    classId: string,
    subjectId: string,
    termId: string,
    updatedMarks: {
      learnerId: string;
      caMark: number | null;
      examMark: number | null;
      remarks?: string;
    }[]
  ): Promise<{ synced: boolean; count: number; error?: string; errorCode?: PortalErrorCode }>;
  submitClassResults(
    classId: string,
    subjectId: string,
    termId: string
  ): Promise<{ success: boolean; error?: string; errorCode?: PortalErrorCode; synced?: boolean }>;
  getSubmissions(status?: string): ClassResultSubmission[];
  approveSubmission(submissionId: string, comments?: string): boolean;
  approveSubmissionAsync(submissionId: string, comments?: string): Promise<PortalOperationResult<ClassResultSubmission>>;
  rejectSubmission(submissionId: string, reason: string): boolean;
  rejectSubmissionAsync(submissionId: string, reason: string): Promise<PortalOperationResult<ClassResultSubmission>>;
  getPublicationPreview(termId: string): PublicationPreview;
  publishTermResults(termId: string): { success: boolean; error?: string };
  publishTermResultsAsync(
    termId: string,
    amendmentReason?: string
  ): Promise<PortalOperationResult<{ snapshotCount: number }>>;
  unpublishTermResults(termId: string): { success: boolean; error?: string };
  unpublishTermResultsAsync(
    termId: string,
    reason?: string
  ): Promise<PortalOperationResult<void>>;
  getCorrectionRequests(): CorrectionRequest[];
  requestCorrection(
    req: Omit<CorrectionRequest, 'id' | 'requestedAt' | 'status'>
  ): CorrectionRequest;
  requestCorrectionAsync(
    req: Omit<CorrectionRequest, 'id' | 'requestedAt' | 'status'>
  ): Promise<PortalOperationResult<CorrectionRequest>>;
  authorizeCorrection(correctionId: string): boolean;
  authorizeCorrectionAsync(correctionId: string): Promise<PortalOperationResult<CorrectionRequest>>;
  rejectCorrection(correctionId: string, reason: string): boolean;
  rejectCorrectionAsync(correctionId: string, reason: string): Promise<PortalOperationResult<CorrectionRequest>>;
}

export interface AttendanceUpsertInput {
  learnerId: string;
  yearId?: string;
  termId: string;
  daysPresent: number;
  daysAbsent: number;
  allowCorrection?: boolean;
  correctionReason?: string;
}

export interface AttendanceUpsertResult {
  success: boolean;
  record?: AttendanceRecord;
  synced?: boolean;
  isCorrection?: boolean;
  error?: string;
  errorCode?: PortalErrorCode;
}

export interface PortalReportCardBoundary {
  generateReportCard(learnerId: string, termId: string): LearnerReportCard | null;
  getPublishedReportCardAsync(
    learnerId: string,
    termId: string
  ): Promise<PortalOperationResult<{ reportCard: LearnerReportCard | null; snapshot?: ReportCardSnapshot; source: 'remote_snapshot' | 'offline_cache' | 'local' }>>;
  getPublishedSnapshotsForLearner(learnerId: string, termId?: string): ReportCardSnapshot[];
  fetchPublishedReportSnapshotRemote(
    termId?: string
  ): Promise<{ success: boolean; snapshots?: ReportCardSnapshot[]; error?: string; errorCode?: PortalErrorCode }>;
  getAttendanceRecord(learnerId: string, termId: string): AttendanceRecord | undefined;
  getAttendanceRecordsForClass(classId: string, termId: string): AttendanceRecord[];
  upsertAttendanceRecord(input: AttendanceUpsertInput): Promise<AttendanceUpsertResult>;
}

export interface PortalOfflineSyncBoundary {
  isOffline(): boolean;
  setSimulatedOffline(status: boolean): void;
  getPendingSyncCount(): Promise<number>;
  processSyncQueue(): Promise<{ processed: number; failed: number }>;
  resolveSyncConflict(itemId: string, resolution: 'keep_local' | 'discard_local'): Promise<PortalOperationResult<void>>;
}

export interface PortalDataBoundary
  extends PortalSessionBoundary,
    PortalAuditBoundary,
    PortalConfigurationBoundary,
    PortalRegistryBoundary,
    PortalTerminalCommentBoundary,
    PortalAssessmentBoundary,
    PortalReportCardBoundary,
    PortalOfflineSyncBoundary {
  getBackendReadiness(): PortalBackendReadiness;
  getRemoteModuleFlags(): RemoteModuleFlags;
  setRemoteModuleFlags(flags: Partial<RemoteModuleFlags>): void;
}
