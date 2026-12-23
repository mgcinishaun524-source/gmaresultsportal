/**
 * GMA Portal Service — Typed API Service Layer (Online + Offline Unified)
 * Enforces business rules:
 * 1. Results follow: Teacher Submission -> Headteacher Approval -> Administrator Publication.
 * 2. Parents must NEVER see unpublished results or store plaintext PINs / HMAC parentTokens in browser storage.
 * 3. Published class position is the mean across each learner's complete published subject set.
 * 4. Published results cannot be silently edited; corrections require authorization.
 * 5. Full audit logging for sensitive actions.
 * 6. Zero hardcoded demo records, demo sessions, or service_role secrets.
 */

import type { SupabaseClient } from '@supabase/supabase-js';
import {
  Learner,
  LearnerEnrollmentHistory,
  LearnerSubjectEnrollment,
  StaffMember,
  AcademicYear,
  AcademicTerm,
  SchoolClass,
  SchoolGrade,
  SchoolSectionCode,
  SchoolSectionEntity,
  Subject,
  ClassSubjectMapping,
  GradingScaleTier,
  AssessmentConfig,
  SubjectResult,
  ClassResultSubmission,
  CorrectionRequest,
  AuditLogEntry,
  SchoolSettings,
  UserRole,
  UserSession,
  LearnerReportCard,
  ReportCardSnapshot,
  OfflineSyncItem,
  TerminalComment,
  AttendanceRecord,
  PublicationPreview,
  PublicationPreviewItem,
  RemoteModuleFlags,
  PortalOperationResult,
  PortalErrorCode,
} from '../../types';
import { isSupabaseConfigured, supabase } from '../../lib/supabase';
import {
  calculateCompetitionRanks,
  calculateGrade,
  calculateFinalMark,
  calculatePublishedClassRanks,
  getAssessmentPolicyError,
  getGradingPolicyError,
} from '../../utils/academicCalculations';
import {
  EMPTY_SCHOOL_SETTINGS,
  DEFAULT_ASSESSMENT_CONFIG,
  DEFAULT_GRADING_SCALE,
} from './portalDefaults';
import { offlineStorage } from '../db/indexedDB';
import { runVersionedLocalStorageCleanup } from '../db/storageCleanup';
import {
  DEFAULT_REMOTE_MODULE_FLAGS,
  getSupabaseFunctionErrorMessage,
  getPortalBackendReadiness,
  normalizeSupabaseError,
  type AttendanceUpsertInput,
  type AttendanceUpsertResult,
  type BootstrapStatusResult,
  type FirstAdminBootstrapInput,
  type PortalBackendReadiness,
  type PortalDataBoundary,
  type RemoteStaffGovernanceInput,
  type RemoteStaffProvisionInput,
} from './portalDataBoundary';
import {
  mapSnapshotRowToReportCardSnapshot,
  snapshotToLearnerReportCard,
  SupabasePortalRepository,
} from './supabaseRepository';

const STORAGE_KEYS = {
  SETTINGS: 'gma_settings',
  SECTIONS: 'gma_sections',
  GRADES: 'gma_grades',
  YEARS: 'gma_years',
  TERMS: 'gma_terms',
  ASSESSMENT_CONFIG: 'gma_assessment_config',
  GRADING_SCALE: 'gma_grading_scale',
  CLASSES: 'gma_classes',
  SUBJECTS: 'gma_subjects',
  CLASS_SUBJECTS: 'gma_class_subjects',
  STAFF: 'gma_staff',
  LEARNERS: 'gma_learners',
  ENROLLMENTS: 'gma_learner_enrollments',
  LEARNER_SUBJECT_ENROLLMENTS: 'gma_learner_subject_enrollments',
  RESULTS: 'gma_results',
  SUBMISSIONS: 'gma_submissions',
  CORRECTIONS: 'gma_corrections',
  AUDIT_LOGS: 'gma_audit_logs',
  SESSION: 'gma_current_session',
  OFFLINE_MODE: 'gma_simulated_offline',
  COMMENTS: 'gma_terminal_comments',
  ATTENDANCE: 'gma_attendance_records',
};

function loadStorage<T>(key: string, fallback: T): T {
  try {
    if (typeof localStorage === 'undefined') return fallback;
    const item = localStorage.getItem(key);
    if (!item) return fallback;
    return JSON.parse(item);
  } catch {
    return fallback;
  }
}

function saveStorage<T>(key: string, data: T): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(key, JSON.stringify(data));
  } catch (err) {
    console.warn('Failed to save to localStorage', err);
  }
}

function removeStorage(key: string): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.removeItem(key);
  } catch {
    // ignore
  }
}

export interface PortalServiceOptions {
  supabaseClient?: SupabaseClient | null;
  remoteModules?: Partial<RemoteModuleFlags>;
}

export class PortalService implements PortalDataBoundary {
  private settings: SchoolSettings;
  private sections: SchoolSectionEntity[];
  private grades: SchoolGrade[];
  private years: AcademicYear[];
  private terms: AcademicTerm[];
  private assessmentConfig: AssessmentConfig;
  private gradingScale: GradingScaleTier[];
  private classes: SchoolClass[];
  private subjects: Subject[];
  private classSubjects: ClassSubjectMapping[];
  private staff: StaffMember[];
  private learners: Learner[];
  private enrollments: LearnerEnrollmentHistory[];
  private learnerSubjectEnrollments: LearnerSubjectEnrollment[];
  private results: SubjectResult[];
  private submissions: ClassResultSubmission[];
  private corrections: CorrectionRequest[];
  private auditLogs: AuditLogEntry[];
  private comments: TerminalComment[];
  private attendance: AttendanceRecord[];
  private snapshots: ReportCardSnapshot[] = [];
  private currentSession: UserSession | null;
  private isSimulatedOffline: boolean;
  // Kept strictly in memory — never serialized to localStorage, sessionStorage, or IndexedDB
  private parentToken: string | null = null;
  private schoolIdCache: string | null = null;
  private lastHydratedAt: string | null = null;
  private remoteModules: RemoteModuleFlags;
  private customClient: SupabaseClient | null | undefined;

  constructor(options?: PortalServiceOptions) {
    this.customClient = options?.supabaseClient;
    this.remoteModules = {
      ...DEFAULT_REMOTE_MODULE_FLAGS,
      ...(options?.remoteModules || {}),
    };

    runVersionedLocalStorageCleanup();
    void offlineStorage.cleanDemoOfflineRecords();

    this.settings = loadStorage(STORAGE_KEYS.SETTINGS, EMPTY_SCHOOL_SETTINGS);
    this.sections = loadStorage(STORAGE_KEYS.SECTIONS, []);
    this.grades = loadStorage(STORAGE_KEYS.GRADES, []);
    this.years = loadStorage(STORAGE_KEYS.YEARS, []);
    this.terms = loadStorage(STORAGE_KEYS.TERMS, []);
    this.assessmentConfig = loadStorage(STORAGE_KEYS.ASSESSMENT_CONFIG, DEFAULT_ASSESSMENT_CONFIG);
    this.gradingScale = loadStorage(STORAGE_KEYS.GRADING_SCALE, DEFAULT_GRADING_SCALE);
    this.classes = loadStorage(STORAGE_KEYS.CLASSES, []);
    this.subjects = loadStorage(STORAGE_KEYS.SUBJECTS, []);
    this.classSubjects = loadStorage(STORAGE_KEYS.CLASS_SUBJECTS, []);
    this.staff = loadStorage(STORAGE_KEYS.STAFF, []);
    this.learners = loadStorage(STORAGE_KEYS.LEARNERS, []);
    this.enrollments = loadStorage(STORAGE_KEYS.ENROLLMENTS, []);
    this.learnerSubjectEnrollments = loadStorage(STORAGE_KEYS.LEARNER_SUBJECT_ENROLLMENTS, []);
    this.results = loadStorage(STORAGE_KEYS.RESULTS, []);
    this.submissions = loadStorage(STORAGE_KEYS.SUBMISSIONS, []);
    this.corrections = loadStorage(STORAGE_KEYS.CORRECTIONS, []);
    this.auditLogs = loadStorage(STORAGE_KEYS.AUDIT_LOGS, []);
    this.comments = loadStorage(STORAGE_KEYS.COMMENTS, []);
    this.attendance = loadStorage(STORAGE_KEYS.ATTENDANCE, []);
    this.isSimulatedOffline = loadStorage(STORAGE_KEYS.OFFLINE_MODE, false);

    const savedSession = loadStorage<UserSession | null>(STORAGE_KEYS.SESSION, null);
    if (savedSession?.role === 'parent') {
      removeStorage(STORAGE_KEYS.SESSION);
      this.currentSession = null;
    } else {
      this.currentSession = savedSession && savedSession.role ? savedSession : null;
    }
    if (this.currentSession?.schoolId) {
      this.schoolIdCache = this.currentSession.schoolId;
    }
  }

  private getActiveSupabaseClient(): SupabaseClient | null {
    if (this.customClient !== undefined) {
      return this.customClient;
    }
    return isSupabaseConfigured ? supabase : null;
  }

  private getRepository(): SupabasePortalRepository | null {
    const client = this.getActiveSupabaseClient();
    if (!client) return null;
    return new SupabasePortalRepository(client);
  }

  private isModuleRemoteActive(moduleKey: keyof RemoteModuleFlags): boolean {
    return Boolean(this.remoteModules[moduleKey] && this.getActiveSupabaseClient());
  }

  private anyRemoteModuleActive(): boolean {
    return Boolean(
      this.getActiveSupabaseClient() &&
        Object.values(this.remoteModules).some(Boolean)
    );
  }

  public getRemoteModuleFlags(): RemoteModuleFlags {
    return { ...this.remoteModules };
  }

  public setRemoteModuleFlags(flags: Partial<RemoteModuleFlags>): void {
    this.remoteModules = { ...this.remoteModules, ...flags };
  }

  private async getResolvedSchoolId(repo: SupabasePortalRepository): Promise<string> {
    if (this.schoolIdCache) return this.schoolIdCache;
    if (this.currentSession?.schoolId) {
      this.schoolIdCache = this.currentSession.schoolId;
      return this.schoolIdCache;
    }
    if (this.settings.schoolId) {
      this.schoolIdCache = this.settings.schoolId;
      return this.schoolIdCache;
    }
    const id = await repo.resolveActorSchoolId();
    this.schoolIdCache = id;
    return id;
  }

  private getAuditActor(): { id: string; name: string; role: UserRole } {
    return {
      id: this.currentSession?.id || 'system',
      name: this.currentSession?.name || 'System Session',
      role: this.currentSession?.role || 'admin',
    };
  }

  private persistAllHydratedState(): void {
    saveStorage(STORAGE_KEYS.SETTINGS, this.settings);
    saveStorage(STORAGE_KEYS.SECTIONS, this.sections);
    saveStorage(STORAGE_KEYS.GRADES, this.grades);
    saveStorage(STORAGE_KEYS.YEARS, this.years);
    saveStorage(STORAGE_KEYS.TERMS, this.terms);
    saveStorage(STORAGE_KEYS.CLASSES, this.classes);
    saveStorage(STORAGE_KEYS.SUBJECTS, this.subjects);
    saveStorage(STORAGE_KEYS.CLASS_SUBJECTS, this.classSubjects);
    saveStorage(STORAGE_KEYS.STAFF, this.staff);
    saveStorage(STORAGE_KEYS.LEARNERS, this.learners);
    saveStorage(STORAGE_KEYS.ENROLLMENTS, this.enrollments);
    saveStorage(STORAGE_KEYS.LEARNER_SUBJECT_ENROLLMENTS, this.learnerSubjectEnrollments);
    saveStorage(STORAGE_KEYS.ASSESSMENT_CONFIG, this.assessmentConfig);
    saveStorage(STORAGE_KEYS.GRADING_SCALE, this.gradingScale);
    saveStorage(STORAGE_KEYS.RESULTS, this.results);
    saveStorage(STORAGE_KEYS.SUBMISSIONS, this.submissions);
    saveStorage(STORAGE_KEYS.CORRECTIONS, this.corrections);
    saveStorage(STORAGE_KEYS.COMMENTS, this.comments);
    saveStorage(STORAGE_KEYS.ATTENDANCE, this.attendance);
    saveStorage(STORAGE_KEYS.AUDIT_LOGS, this.auditLogs);
  }

  // --- Network / Offline State ---
  public isOffline(): boolean {
    return this.isSimulatedOffline || (typeof navigator !== 'undefined' && !navigator.onLine);
  }

  public setSimulatedOffline(status: boolean): void {
    this.isSimulatedOffline = status;
    saveStorage(STORAGE_KEYS.OFFLINE_MODE, status);
  }

  // --- Remote Hydration ---
  public async hydrateFromRemote(options?: {
    force?: boolean;
  }): Promise<PortalOperationResult<{ hydratedAt: string }>> {
    const repo = this.getRepository();
    if (!repo) {
      return {
        success: false,
        error: 'Supabase client is not configured.',
        errorCode: 'OFFLINE',
      };
    }

    if (this.isOffline()) {
      return {
        success: false,
        error: 'Device is offline; using locally cached portal workspace.',
        errorCode: 'OFFLINE',
      };
    }

    if (!this.currentSession || this.currentSession.role === 'parent') {
      return {
        success: false,
        error: 'Authenticated staff session required to hydrate institutional workspace.',
        errorCode: 'UNAUTHENTICATED',
      };
    }

    if (!options?.force && !this.anyRemoteModuleActive()) {
      return {
        success: true,
        data: { hydratedAt: this.lastHydratedAt || new Date().toISOString() },
      };
    }

    try {
      const workspace = await repo.hydrateSchoolWorkspace(this.currentSession.role);
      this.schoolIdCache = workspace.schoolId;
      this.settings = workspace.settings;
      this.sections = workspace.sections;
      this.grades = workspace.grades;
      this.years = workspace.years;
      this.terms = workspace.terms;
      this.classes = workspace.classes;
      this.subjects = workspace.subjects;
      this.classSubjects = workspace.classSubjects;
      this.staff = workspace.staff;
      this.learners = workspace.learners;
      this.enrollments = workspace.enrollments;
      this.learnerSubjectEnrollments = workspace.learnerSubjectEnrollments;
      this.assessmentConfig = workspace.assessmentConfig;
      this.gradingScale = workspace.gradingScale;
      this.results = workspace.results;
      this.submissions = workspace.submissions;
      this.corrections = workspace.corrections;
      this.comments = workspace.comments;
      this.attendance = workspace.attendance;
      this.snapshots = workspace.snapshots;
      if (workspace.auditLogs.length > 0 || this.currentSession.role !== 'teacher') {
        this.auditLogs = workspace.auditLogs;
      }

      // Sync current session assignments from authoritative staff hydration
      const matchedStaff = this.staff.find(s => s.id === this.currentSession?.id);
      if (matchedStaff && this.currentSession) {
        const assignedClassIds = Array.from(
          new Set(matchedStaff.assignedClasses.map(ac => ac.classId).filter(Boolean))
        );
        const assignedSubjectIds = Array.from(
          new Set(matchedStaff.assignedClasses.flatMap(ac => ac.subjectIds || []).filter(Boolean))
        );
        this.setSession({
          ...this.currentSession,
          schoolId: workspace.schoolId,
          assignedClassIds,
          assignedSubjectIds,
          mustChangePassword: matchedStaff.mustChangePassword,
        });
      }

      this.persistAllHydratedState();
      if (this.snapshots.length > 0) {
        await offlineStorage.savePublishedSnapshots(this.snapshots);
      }

      this.lastHydratedAt = new Date().toISOString();
      return { success: true, data: { hydratedAt: this.lastHydratedAt }, synced: true };
    } catch (err) {
      const norm = normalizeSupabaseError(err, 'Failed to synchronize workspace from Supabase.');
      return { success: false, error: norm.message, errorCode: norm.errorCode };
    }
  }

  // --- Session & Auth ---
  public getCurrentSession(): UserSession | null {
    return this.currentSession;
  }

  public setSession(session: UserSession | null): void {
    this.currentSession = session;
    if (session?.schoolId) {
      this.schoolIdCache = session.schoolId;
    }
    if (session?.role === 'parent') {
      removeStorage(STORAGE_KEYS.SESSION);
    } else if (session) {
      saveStorage(STORAGE_KEYS.SESSION, session);
    } else {
      removeStorage(STORAGE_KEYS.SESSION);
    }
  }

  public hasParentToken(): boolean {
    return Boolean(this.parentToken);
  }

  public logout(): void {
    this.parentToken = null;
    this.setSession(null);
    const client = this.getActiveSupabaseClient();
    if (client) {
      void client.auth.signOut();
    }
  }

  public async loginParent(
    studentId: string,
    pin: string
  ): Promise<{ success: boolean; learner?: Learner; mustChangePin?: boolean; error?: string }> {
    const trimmedId = studentId.trim().toUpperCase();
    if (!trimmedId || !/^\d{4}$/.test(pin)) {
      return {
        success: false,
        error: 'Enter a valid Student ID and 4-digit numeric PIN.',
      };
    }

    const client = this.getActiveSupabaseClient();
    if (!client) {
      return {
        success: false,
        error:
          'Parent authentication requires an active Supabase connection and server-side PIN verification. Local browser mode does not store or verify plaintext PINs.',
      };
    }

    const { data, error } = await client.functions.invoke('parent-pin-auth', {
      body: { action: 'verify_pin', studentId: trimmedId, pin },
    });

    if (error || !data?.success || !data?.learner || typeof data?.parentToken !== 'string') {
      const functionError = error ? await getSupabaseFunctionErrorMessage(error) : undefined;
      return {
        success: false,
        error:
          data?.error ||
          functionError ||
          error?.message ||
          'Parent authentication failed. Ensure database migration and parent-pin-auth Edge Function are deployed.',
      };
    }

    this.parentToken = data.parentToken;
    const learner = data.learner as Learner;
    const mustChangePin = Boolean(data.mustChangePin);
    const parentSession: UserSession = {
      id: learner.id,
      schoolId: learner.schoolId,
      name: learner.parentName || `${learner.firstName} ${learner.lastName}`,
      role: 'parent',
      studentId: learner.studentId,
      learnerName: `${learner.firstName} ${learner.lastName}`,
      mustChangePin,
      tokenExpiresAt: data.expiresAt ? String(data.expiresAt) : undefined,
    };
    this.setSession(parentSession);

    // Cache learner object in local list cleanly without PIN
    const idx = this.learners.findIndex(l => l.id === learner.id);
    if (idx >= 0) {
      this.learners[idx] = learner;
    } else {
      this.learners.push(learner);
    }
    saveStorage(STORAGE_KEYS.LEARNERS, this.learners);

    return { success: true, learner, mustChangePin };
  }

  public async loginStaff(
    username: string,
    password: string
  ): Promise<{
    success: boolean;
    staff?: StaffMember;
    requiresPasswordChange?: boolean;
    error?: string;
  }> {
    const normalizedUsername = username.trim().toLowerCase();
    if (!normalizedUsername || !password) {
      return {
        success: false,
        error: 'Enter your institutional username and password.',
      };
    }

    if (!/^[a-z0-9._-]{3,32}$/.test(normalizedUsername)) {
      return {
        success: false,
        error: 'Invalid username format. Use 3–32 lowercase letters, numbers, dots, hyphens, or underscores.',
      };
    }

    const client = this.getActiveSupabaseClient();
    if (!client) {
      return {
        success: false,
        error:
          'Staff authentication requires configured Supabase credentials (VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY) and deployed backend Edge Functions. Local browser mode does not store staff passwords.',
      };
    }

    const { data, error } = await client.functions.invoke('staff-login', {
      body: { username: normalizedUsername, password },
    });

    if (error || !data?.success || !data?.session?.access_token || !data?.session?.refresh_token) {
      return {
        success: false,
        error:
          data?.error ||
          error?.message ||
          'Invalid username or password, or account is deactivated.',
      };
    }

    const { error: setSessionError } = await client.auth.setSession({
      access_token: data.session.access_token,
      refresh_token: data.session.refresh_token,
    });

    if (setSessionError) {
      return {
        success: false,
        error: setSessionError.message || 'Failed to establish authenticated staff session.',
      };
    }

    const remoteStaff = data.staff as StaffMember | undefined;
    const validRole: UserRole =
      remoteStaff?.role && ['teacher', 'headteacher', 'admin'].includes(remoteStaff.role)
        ? remoteStaff.role
        : 'teacher';

    if (remoteStaff) {
      const idx = this.staff.findIndex(
        s =>
          s.id === remoteStaff.id ||
          (s.username && remoteStaff.username && s.username.toLowerCase() === remoteStaff.username.toLowerCase())
      );
      if (idx >= 0) {
        this.staff[idx] = { ...this.staff[idx], ...remoteStaff };
      } else {
        this.staff.push(remoteStaff);
      }
      saveStorage(STORAGE_KEYS.STAFF, this.staff);
    }

    const assignedClassIds = Array.isArray(remoteStaff?.assignedClasses)
      ? Array.from(new Set(remoteStaff.assignedClasses.map(ac => ac.classId).filter(Boolean)))
      : [];
    const assignedSubjectIds = Array.isArray(remoteStaff?.assignedClasses)
      ? Array.from(
          new Set(remoteStaff.assignedClasses.flatMap(ac => ac.subjectIds || []).filter(Boolean))
        )
      : [];

    const session: UserSession = {
      id: remoteStaff?.id || data.session.user?.id || normalizedUsername,
      schoolId: remoteStaff?.schoolId,
      name: remoteStaff?.fullName || normalizedUsername,
      username: remoteStaff?.username || normalizedUsername,
      email: remoteStaff?.email,
      role: validRole,
      assignedClassIds,
      assignedSubjectIds,
      mustChangePassword: Boolean(remoteStaff?.mustChangePassword),
    };

    this.setSession(session);
    this.logAudit(
      session.id,
      session.name,
      session.role,
      'STAFF_LOGIN',
      `Authenticated staff session for username "${session.username}"`
    );

    if (this.anyRemoteModuleActive() && !this.isOffline()) {
      await this.hydrateFromRemote({ force: true });
    }

    return {
      success: true,
      staff: remoteStaff,
      requiresPasswordChange: Boolean(remoteStaff?.mustChangePassword),
    };
  }

  public async changeStaffPasswordRemote(
    currentPassword: string,
    newPassword: string
  ): Promise<{ success: boolean; error?: string }> {
    if (!this.currentSession || this.currentSession.role === 'parent') {
      return {
        success: false,
        error: 'An active staff session is required to change your password.',
      };
    }

    const minLength = this.currentSession.role === 'admin' ? 12 : 10;
    if (!currentPassword || !newPassword || newPassword.length < minLength) {
      return {
        success: false,
        error: `New password must be at least ${minLength} characters long.`,
      };
    }

    if (currentPassword === newPassword) {
      return {
        success: false,
        error: 'New password must be different from your current password.',
      };
    }

    const client = this.getActiveSupabaseClient();
    if (!client) {
      return {
        success: false,
        error:
          'Staff password changes require configured Supabase Auth connectivity and the staff-change-password Edge Function.',
      };
    }

    const { data, error } = await client.functions.invoke('staff-change-password', {
      body: { currentPassword, newPassword },
    });

    if (error || !data?.success) {
      return {
        success: false,
        error: data?.error || error?.message || 'Unable to change staff password.',
      };
    }

    if (data.session?.access_token && data.session?.refresh_token) {
      await client.auth.setSession({
        access_token: data.session.access_token,
        refresh_token: data.session.refresh_token,
      });
    }

    const updatedSession: UserSession = {
      ...this.currentSession,
      mustChangePassword: false,
    };
    this.setSession(updatedSession);

    const staffMember = this.staff.find(s => s.id === updatedSession.id);
    if (staffMember) {
      staffMember.mustChangePassword = false;
      saveStorage(STORAGE_KEYS.STAFF, this.staff);
    }

    return { success: true };
  }

  public async getBootstrapStatus(): Promise<BootstrapStatusResult> {
    const client = this.getActiveSupabaseClient();
    if (!client) {
      return {
        configured: false,
        bootstrapped: false,
        reason: 'Supabase client environment variables are not configured.',
      };
    }

    try {
      const { data, error } = await client.functions.invoke('bootstrap-first-admin', {
        method: 'GET',
      });
      if (error || typeof data?.bootstrapped !== 'boolean') {
        return {
          configured: true,
          bootstrapped: true,
          reason: error?.message || 'Unable to verify system bootstrap state.',
        };
      }
      return {
        configured: true,
        bootstrapped: Boolean(data.bootstrapped),
      };
    } catch {
      return {
        configured: true,
        bootstrapped: true,
        reason: 'Unable to reach server bootstrap verification endpoint.',
      };
    }
  }

  public async bootstrapFirstAdmin(
    input: FirstAdminBootstrapInput
  ): Promise<{ success: boolean; error?: string }> {
    const setupToken = (input.setupToken || '').trim();
    const fullName = (input.fullName || '').trim();
    const username = (input.username || '').trim().toLowerCase();
    const password = input.password || '';

    if (!setupToken) {
      return { success: false, error: 'One-time setup authorization token is required.' };
    }
    if (fullName.length < 3) {
      return { success: false, error: 'Administrator full name must be at least 3 characters.' };
    }
    if (!/^[a-z0-9._-]{3,32}$/.test(username)) {
      return {
        success: false,
        error: 'Username must be 3–32 characters using lowercase letters, numbers, dots, hyphens, or underscores.',
      };
    }
    if (password.length < 12) {
      return {
        success: false,
        error: 'Administrator password must be at least 12 characters long.',
      };
    }

    const client = this.getActiveSupabaseClient();
    if (!client) {
      return {
        success: false,
        error:
          'First System Administrator provisioning requires an active Supabase project with the database migration and bootstrap-first-admin Edge Function deployed.',
      };
    }

    const { data, error } = await client.functions.invoke('bootstrap-first-admin', {
      body: {
        fullName,
        username,
        password,
        contactEmail: input.contactEmail?.trim() || undefined,
        phone: input.phone?.trim() || undefined,
      },
      headers: {
        'x-gma-bootstrap-token': setupToken,
      },
    });

    if (error || !data?.success) {
      return {
        success: false,
        error:
          data?.error ||
          error?.message ||
          'Initial administrator bootstrap failed or is permanently locked.',
      };
    }

    return { success: true };
  }

  public async provisionStaffAccountRemote(
    input: RemoteStaffProvisionInput
  ): Promise<{ success: boolean; staff?: StaffMember; error?: string }> {
    if (this.currentSession?.role !== 'admin') {
      return {
        success: false,
        error: 'Only an authenticated System Administrator can provision staff accounts.',
      };
    }

    const client = this.getActiveSupabaseClient();
    if (!client) {
      return {
        success: false,
        error:
          'Provisioning authenticated staff login accounts requires Supabase and the admin-manage-staff Edge Function.',
      };
    }

    const normalizedUsername = input.username.trim().toLowerCase();
    if (!/^[a-z0-9._-]{3,32}$/.test(normalizedUsername)) {
      return {
        success: false,
        error: 'Username must be 3–32 lowercase alphanumeric/._- characters.',
      };
    }
    if (!input.password || input.password.length < 10) {
      return {
        success: false,
        error: 'Temporary password must be at least 10 characters long.',
      };
    }

    const { data, error } = await client.functions.invoke('admin-manage-staff', {
      body: {
        action: 'create_staff',
        ...input,
        username: normalizedUsername,
      },
    });

    if (error || !data?.success || !data?.staff) {
      return {
        success: false,
        error: data?.error || error?.message || 'Unable to provision remote staff account.',
      };
    }

    const created = data.staff as StaffMember;
    this.staff = [...this.staff.filter(s => s.id !== created.id), created];
    saveStorage(STORAGE_KEYS.STAFF, this.staff);
    if (this.isModuleRemoteActive('staffHydration') && !this.isOffline()) {
      await this.hydrateFromRemote({ force: true });
    }
    return { success: true, staff: created };
  }

  public async resetStaffPasswordRemote(input: {
    staffId: string;
    newPassword: string;
    mustChangePassword?: boolean;
  }): Promise<{ success: boolean; error?: string }> {
    if (this.currentSession?.role !== 'admin') {
      return {
        success: false,
        error: 'Only an authenticated System Administrator can reset staff passwords.',
      };
    }

    const client = this.getActiveSupabaseClient();
    if (!client) {
      return {
        success: false,
        error:
          'Server-side password resets require active Supabase Auth connectivity and the admin-manage-staff Edge Function.',
      };
    }

    if (!input.newPassword || input.newPassword.length < 10) {
      return {
        success: false,
        error: 'New temporary password must be at least 10 characters.',
      };
    }

    const { data, error } = await client.functions.invoke('admin-manage-staff', {
      body: {
        action: 'reset_password',
        staffId: input.staffId,
        newPassword: input.newPassword,
        mustChangePassword: input.mustChangePassword ?? true,
      },
    });

    if (error || !data?.success) {
      return {
        success: false,
        error: data?.error || error?.message || 'Unable to reset staff password.',
      };
    }

    const member = this.staff.find(s => s.id === input.staffId);
    if (member) {
      member.mustChangePassword = input.mustChangePassword ?? true;
      saveStorage(STORAGE_KEYS.STAFF, this.staff);
    }

    return { success: true };
  }

  public async updateStaffAccountGovernanceRemote(
    input: RemoteStaffGovernanceInput
  ): Promise<{ success: boolean; staff?: StaffMember; error?: string }> {
    if (this.currentSession?.role !== 'admin') {
      return {
        success: false,
        error: 'Only an authenticated System Administrator can update staff roles or account status.',
      };
    }

    const client = this.getActiveSupabaseClient();
    if (!client) {
      return {
        success: false,
        error:
          'Authoritative role and account status updates require active Supabase Edge Functions.',
      };
    }

    const { data, error } = await client.functions.invoke('admin-manage-staff', {
      body: {
        action: 'update_account',
        ...input,
        username: input.username?.trim().toLowerCase(),
      },
    });

    if (error || !data?.success || !data?.staff) {
      return {
        success: false,
        error: data?.error || error?.message || 'Unable to update staff governance record.',
      };
    }

    const updated = data.staff as StaffMember;
    const idx = this.staff.findIndex(s => s.id === updated.id);
    if (idx >= 0) {
      this.staff[idx] = { ...this.staff[idx], ...updated };
    } else {
      this.staff.push(updated);
    }
    saveStorage(STORAGE_KEYS.STAFF, this.staff);
    if (this.isModuleRemoteActive('staffHydration') && !this.isOffline()) {
      await this.hydrateFromRemote({ force: true });
    }
    return { success: true, staff: updated };
  }

  public async changePin(
    learnerId: string,
    oldPin: string,
    newPin: string
  ): Promise<{ success: boolean; error?: string }> {
    if (!/^\d{4}$/.test(oldPin) || !/^\d{4}$/.test(newPin)) {
      return { success: false, error: 'PIN must be exactly 4 numeric digits.' };
    }
    if (oldPin === newPin) {
      return { success: false, error: 'New PIN must be different from your current PIN.' };
    }

    const client = this.getActiveSupabaseClient();
    if (!client) {
      return {
        success: false,
        error:
          'PIN changes require a configured Supabase backend with server-side salted PIN hashing. Plaintext PINs cannot be changed in local browser mode.',
      };
    }

    if (!this.parentToken) {
      return {
        success: false,
        error: 'Parent verification token missing or expired. Please sign in again with your Student ID and current PIN.',
      };
    }

    const { data, error } = await client.functions.invoke('parent-pin-auth', {
      body: { action: 'change_pin', learnerId, oldPin, newPin },
      headers: {
        'x-gma-parent-token': this.parentToken,
      },
    });

    if (error || !data?.success) {
      const functionError = error ? await getSupabaseFunctionErrorMessage(error) : undefined;
      const errMsg =
        data?.error ||
        functionError ||
        error?.message ||
        'Supabase PIN rotation Edge Function is not yet provisioned on this project.';
      if (normalizeSupabaseError(errMsg).errorCode === 'SESSION_EXPIRED') {
        this.parentToken = null;
      }
      return { success: false, error: errMsg };
    }

    if (typeof data.parentToken !== 'string' || !data.parentToken) {
      this.parentToken = null;
      return {
        success: false,
        error: 'PIN changed, but a refreshed parent session was not returned. Please sign in again.',
      };
    }

    this.parentToken = data.parentToken;

    if (this.currentSession?.role === 'parent') {
      this.setSession({
        ...this.currentSession,
        mustChangePin: false,
      });
    }

    return { success: true };
  }

  public getPublishedSnapshotsForLearner(learnerId: string, termId?: string): ReportCardSnapshot[] {
    return this.snapshots.filter(
      s =>
        s.learnerId === learnerId &&
        s.status === 'published' &&
        s.isCurrent &&
        (!termId || s.termId === termId)
    );
  }

  private mergePublishedSnapshotMetadata(
    snapshots: ReportCardSnapshot[],
    publishedTermRows: Record<string, unknown>[] = []
  ): boolean {
    let yearsChanged = false;
    let termsChanged = false;

    for (const snap of snapshots) {
      if (snap.yearId && snap.academicYearName) {
        const existingYear = this.years.find(y => y.id === snap.yearId);
        if (!existingYear) {
          this.years.push({
            id: snap.yearId,
            schoolId: snap.schoolId,
            name: snap.academicYearName,
            isCurrent: true,
            startDate: '',
            endDate: '',
          });
          yearsChanged = true;
        }
      }

      if (snap.termId && snap.academicTermName) {
        const existingTerm = this.terms.find(t => t.id === snap.termId);
        if (!existingTerm) {
          this.terms.push({
            id: snap.termId,
            schoolId: snap.schoolId,
            yearId: snap.yearId,
            name: snap.academicTermName,
            isCurrent: true,
            totalDays: snap.termTotalDays || 0,
            startDate: '',
            endDate: '',
            resultsPublished: true,
            publishedAt: snap.publishedAt || undefined,
          });
          termsChanged = true;
        } else if (!existingTerm.resultsPublished || (!existingTerm.publishedAt && snap.publishedAt)) {
          existingTerm.resultsPublished = true;
          existingTerm.publishedAt = existingTerm.publishedAt || snap.publishedAt || undefined;
          if (!existingTerm.totalDays && snap.termTotalDays) {
            existingTerm.totalDays = snap.termTotalDays;
          }
          termsChanged = true;
        }
      }
    }

    for (const row of publishedTermRows) {
      const id = typeof row.id === 'string' ? row.id : '';
      const name = typeof row.name === 'string' ? row.name : '';
      const yearId = typeof row.academic_year_id === 'string' ? row.academic_year_id : '';
      const publishedAt = row.published_at ? String(row.published_at) : undefined;
      if (!id || !name) continue;

      const existingTerm = this.terms.find(t => t.id === id);
      if (!existingTerm) {
        this.terms.push({
          id,
          schoolId: this.currentSession?.schoolId,
          yearId,
          name,
          isCurrent: true,
          totalDays: 0,
          startDate: '',
          endDate: '',
          resultsPublished: true,
          publishedAt,
        });
        termsChanged = true;
      } else if (!existingTerm.resultsPublished || (!existingTerm.publishedAt && publishedAt)) {
        existingTerm.resultsPublished = true;
        existingTerm.publishedAt = existingTerm.publishedAt || publishedAt;
        termsChanged = true;
      }
    }

    if (yearsChanged) {
      saveStorage(STORAGE_KEYS.YEARS, this.years);
    }
    if (termsChanged) {
      saveStorage(STORAGE_KEYS.TERMS, this.terms);
    }

    return yearsChanged || termsChanged;
  }

  public async fetchPublishedReportSnapshotRemote(
    termId?: string
  ): Promise<{
    success: boolean;
    snapshots?: ReportCardSnapshot[];
    metadataUpdated?: boolean;
    error?: string;
    errorCode?: PortalErrorCode;
  }> {
    const client = this.getActiveSupabaseClient();
    if (!client) {
      return {
        success: false,
        error: 'Published report snapshots require an active Supabase connection.',
        errorCode: 'OFFLINE',
      };
    }

    if (!this.parentToken) {
      return {
        success: false,
        error: 'Authenticated parent session token is required to fetch published report cards. Please sign in again.',
        errorCode: 'SESSION_EXPIRED',
      };
    }

    const { data, error } = await client.functions.invoke('parent-pin-auth', {
      body: {
        action: 'get_published_report',
        learnerId: this.currentSession?.id,
        termId,
      },
      headers: {
        'x-gma-parent-token': this.parentToken,
      },
    });

    if (error || !data?.success) {
      const rawMsg = data?.error || error?.message || 'Unable to fetch published report card snapshot.';
      const norm = normalizeSupabaseError(rawMsg);
      if (norm.errorCode === 'SESSION_EXPIRED') {
        this.parentToken = null;
      }
      return {
        success: false,
        error: norm.message,
        errorCode: norm.errorCode,
      };
    }

    const rows = Array.isArray(data.snapshots) ? (data.snapshots as Record<string, unknown>[]) : [];
    const publishedTermRows = Array.isArray(data.publishedTerms)
      ? (data.publishedTerms as Record<string, unknown>[])
      : [];
    const mapped = rows.map(row => mapSnapshotRowToReportCardSnapshot(row));
    const publishedOnly = mapped.filter(s => s.status === 'published');

    // Merge into memory and cache ONLY published snapshots in IndexedDB for offline revisit
    for (const snap of publishedOnly) {
      this.snapshots = [
        snap,
        ...this.snapshots.filter(
          existing =>
            !(
              existing.id === snap.id ||
              (existing.learnerId === snap.learnerId &&
                existing.termId === snap.termId &&
                existing.isCurrent)
            )
        ),
      ];
    }

    if (publishedOnly.length > 0) {
      await offlineStorage.savePublishedSnapshots(publishedOnly);
    }

    const metadataUpdated = this.mergePublishedSnapshotMetadata(publishedOnly, publishedTermRows);

    return { success: true, snapshots: publishedOnly, metadataUpdated };
  }

  public async hydrateParentPublishedArchive(): Promise<{
    success: boolean;
    metadataUpdated: boolean;
    snapshots: ReportCardSnapshot[];
    errorCode?: PortalErrorCode;
    error?: string;
  }> {
    if (!this.currentSession || this.currentSession.role !== 'parent') {
      return { success: false, metadataUpdated: false, snapshots: [] };
    }

    const learnerId = this.currentSession.id;
    if (!this.isOffline() && this.getActiveSupabaseClient() && this.parentToken) {
      const remoteRes = await this.fetchPublishedReportSnapshotRemote();
      if (remoteRes.success) {
        return {
          success: true,
          metadataUpdated: Boolean(remoteRes.metadataUpdated),
          snapshots: remoteRes.snapshots || [],
        };
      }
      if (remoteRes.errorCode === 'SESSION_EXPIRED') {
        // Check offline cache metadata even if remote token expired, while surfacing expiry
        const cached = await offlineStorage.getPublishedSnapshots(learnerId);
        const cachedPublished = cached.filter(s => s.status === 'published' && s.isCurrent);
        const metadataUpdated = this.mergePublishedSnapshotMetadata(cachedPublished);
        return {
          success: false,
          metadataUpdated,
          snapshots: cachedPublished,
          errorCode: 'SESSION_EXPIRED',
          error: remoteRes.error,
        };
      }
    }

    const cached = await offlineStorage.getPublishedSnapshots(learnerId);
    const cachedPublished = cached.filter(s => s.status === 'published' && s.isCurrent);
    for (const snap of cachedPublished) {
      if (!this.snapshots.some(existing => existing.id === snap.id)) {
        this.snapshots.push(snap);
      }
    }
    const metadataUpdated = this.mergePublishedSnapshotMetadata(cachedPublished);
    return {
      success: true,
      metadataUpdated,
      snapshots: cachedPublished,
    };
  }

  public async getPublishedReportCardAsync(
    learnerId: string,
    termId: string
  ): Promise<
    PortalOperationResult<{
      reportCard: LearnerReportCard | null;
      snapshot?: ReportCardSnapshot;
      source: 'remote_snapshot' | 'offline_cache' | 'local';
    }>
  > {
    if (this.currentSession?.role === 'parent' && this.currentSession.id !== learnerId) {
      return {
        success: false,
        error: 'Access denied: parents may only view their own learner’s published report cards.',
        errorCode: 'FORBIDDEN',
      };
    }

    const canQueryRemoteParentSnapshot =
      this.currentSession?.role === 'parent' &&
      !this.isOffline() &&
      Boolean(this.getActiveSupabaseClient()) &&
      (this.isModuleRemoteActive('publicationAndSnapshots') || Boolean(this.parentToken));

    const term = this.terms.find(t => t.id === termId);
    if (
      this.currentSession?.role === 'parent' &&
      term &&
      !term.resultsPublished &&
      !canQueryRemoteParentSnapshot
    ) {
      return {
        success: false,
        error: 'Results for this academic term have not yet been published by school administration.',
        errorCode: 'FORBIDDEN',
      };
    }

    // 1. Online parent path via Edge Function when token & Supabase exist
    if (canQueryRemoteParentSnapshot) {
      const remoteRes = await this.fetchPublishedReportSnapshotRemote(termId);
      if (remoteRes.success && remoteRes.snapshots) {
        const snap = remoteRes.snapshots.find(
          s => s.learnerId === learnerId && s.termId === termId && s.status === 'published'
        );
        if (snap) {
          return {
            success: true,
            data: {
              reportCard: snapshotToLearnerReportCard(snap, this.getLearnerById(learnerId)),
              snapshot: snap,
              source: 'remote_snapshot',
            },
            synced: true,
          };
        }
        return {
          success: true,
          data: { reportCard: null, source: 'remote_snapshot' },
          synced: true,
        };
      }

      if (remoteRes.errorCode === 'SESSION_EXPIRED') {
        return {
          success: false,
          error: remoteRes.error,
          errorCode: 'SESSION_EXPIRED',
        };
      }
    }

    // 2. Staff or offline/cached published snapshots in RAM or IndexedDB
    const memSnap = this.snapshots.find(
      s => s.learnerId === learnerId && s.termId === termId && s.status === 'published' && s.isCurrent
    );
    if (memSnap) {
      return {
        success: true,
        data: {
          reportCard: snapshotToLearnerReportCard(memSnap, this.getLearnerById(learnerId)),
          snapshot: memSnap,
          source: this.isOffline() ? 'offline_cache' : 'remote_snapshot',
        },
        synced: !this.isOffline(),
      };
    }

    const cached = await offlineStorage.getPublishedSnapshots(learnerId, termId);
    const cachedCurrent = cached.find(s => s.status === 'published' && s.isCurrent) || cached[0];
    if (cachedCurrent) {
      return {
        success: true,
        data: {
          reportCard: snapshotToLearnerReportCard(cachedCurrent, this.getLearnerById(learnerId)),
          snapshot: cachedCurrent,
          source: 'offline_cache',
        },
        synced: false,
      };
    }

    // 3. Fallback to local computation when local mode active (preserving unpublished parent gate)
    if (this.currentSession?.role === 'parent' && this.isModuleRemoteActive('publicationAndSnapshots')) {
      return {
        success: true,
        data: { reportCard: null, source: 'remote_snapshot' },
      };
    }

    const localReport = this.generateReportCard(learnerId, termId);
    return {
      success: true,
      data: { reportCard: localReport, source: 'local' },
      synced: !this.isOffline(),
    };
  }

  // --- Audit Logger ---
  public logAudit(
    userId: string,
    userName: string,
    userRole: UserRole,
    action: string,
    details: string,
    targetId?: string
  ): void {
    const newEntry: AuditLogEntry = {
      id: `aud-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
      timestamp: new Date().toISOString(),
      userId,
      userName,
      userRole,
      action,
      details,
      targetId,
    };
    this.auditLogs = [newEntry, ...this.auditLogs];
    saveStorage(STORAGE_KEYS.AUDIT_LOGS, this.auditLogs);
  }

  public getAuditLogs(): AuditLogEntry[] {
    return [...this.auditLogs];
  }

  // --- Configuration ---
  public getSchoolSettings(): SchoolSettings {
    return { ...this.settings };
  }

  public updateSchoolSettings(settings: SchoolSettings): void {
    this.settings = settings;
    saveStorage(STORAGE_KEYS.SETTINGS, this.settings);
    const actor = this.getAuditActor();
    this.logAudit(
      actor.id,
      actor.name,
      actor.role,
      'SETTINGS_UPDATED',
      'Updated school institutional profile and signature settings'
    );
  }

  public async updateSchoolSettingsAsync(
    settings: SchoolSettings
  ): Promise<PortalOperationResult<SchoolSettings>> {
    if (this.isModuleRemoteActive('schoolConfig')) {
      if (this.isOffline()) {
        return {
          success: false,
          error: 'School settings cannot be saved remotely while offline.',
          errorCode: 'OFFLINE',
        };
      }
      const repo = this.getRepository()!;
      try {
        const schoolId = await this.getResolvedSchoolId(repo);
        const saved = await repo.updateSchoolSettings(schoolId, settings);
        this.settings = saved;
        saveStorage(STORAGE_KEYS.SETTINGS, this.settings);
        await this.hydrateFromRemote({ force: true });
        return { success: true, data: saved, synced: true };
      } catch (err) {
        const norm = normalizeSupabaseError(err, 'Unable to update school settings.');
        return { success: false, error: norm.message, errorCode: norm.errorCode };
      }
    }

    this.updateSchoolSettings(settings);
    return { success: true, data: { ...this.settings }, synced: false };
  }

  public getSections(): SchoolSectionEntity[] {
    return [...this.sections];
  }

  public getGrades(): SchoolGrade[] {
    return [...this.grades];
  }

  public async ensureGradeAsync(
    sectionCode: SchoolSectionCode,
    gradeName: string
  ): Promise<PortalOperationResult<SchoolGrade>> {
    const trimmed = gradeName.trim();
    if (!trimmed) {
      return { success: false, error: 'Grade name is required.', errorCode: 'VALIDATION_ERROR' };
    }

    if (this.isModuleRemoteActive('schoolConfig')) {
      if (this.isOffline()) {
        return { success: false, error: 'Cannot create grade while offline.', errorCode: 'OFFLINE' };
      }
      const repo = this.getRepository()!;
      try {
        const schoolId = await this.getResolvedSchoolId(repo);
        const grade = await repo.ensureSchoolGrade(schoolId, sectionCode, trimmed);
        if (!this.grades.some(g => g.id === grade.id)) {
          this.grades.push(grade);
          saveStorage(STORAGE_KEYS.GRADES, this.grades);
        }
        return { success: true, data: grade, synced: true };
      } catch (err) {
        const norm = normalizeSupabaseError(err, 'Unable to create grade level.');
        return { success: false, error: norm.message, errorCode: norm.errorCode };
      }
    }

    let sec = this.sections.find(s => s.code === sectionCode);
    if (!sec) {
      sec = {
        id: `sec-${sectionCode.toLowerCase()}`,
        code: sectionCode,
        name: `${sectionCode} Section`,
        sortOrder: sectionCode === 'ECD' ? 1 : sectionCode === 'Primary' ? 2 : 3,
      };
      this.sections.push(sec);
      saveStorage(STORAGE_KEYS.SECTIONS, this.sections);
    }
    let existing = this.grades.find(g => g.name.toLowerCase() === trimmed.toLowerCase());
    if (!existing) {
      existing = {
        id: `grd-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
        sectionId: sec.id,
        name: trimmed,
        sortOrder: this.grades.length + 1,
      };
      this.grades.push(existing);
      saveStorage(STORAGE_KEYS.GRADES, this.grades);
    }
    return { success: true, data: existing, synced: false };
  }

  public getAcademicYears(): AcademicYear[] {
    return [...this.years];
  }

  public addAcademicYear(yearData: Omit<AcademicYear, 'id'>): AcademicYear {
    const newYear: AcademicYear = {
      ...yearData,
      id: `ay-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
    };
    if (newYear.isCurrent) {
      this.years.forEach(y => {
        y.isCurrent = false;
      });
    }
    this.years.push(newYear);
    saveStorage(STORAGE_KEYS.YEARS, this.years);
    const actor = this.getAuditActor();
    this.logAudit(
      actor.id,
      actor.name,
      actor.role,
      'ACADEMIC_YEAR_ADDED',
      `Registered academic year ${newYear.name}`
    );
    return newYear;
  }

  public async addAcademicYearAsync(
    yearData: Omit<AcademicYear, 'id'>
  ): Promise<PortalOperationResult<AcademicYear>> {
    if (this.isModuleRemoteActive('schoolConfig')) {
      if (this.isOffline()) {
        return { success: false, error: 'Cannot add academic year while offline.', errorCode: 'OFFLINE' };
      }
      const repo = this.getRepository()!;
      try {
        const schoolId = await this.getResolvedSchoolId(repo);
        const created = await repo.addAcademicYear(schoolId, yearData);
        if (created.isCurrent) {
          this.years.forEach(y => {
            y.isCurrent = false;
          });
        }
        this.years.unshift(created);
        saveStorage(STORAGE_KEYS.YEARS, this.years);
        return { success: true, data: created, synced: true };
      } catch (err) {
        const norm = normalizeSupabaseError(err, 'Unable to create academic year.');
        return { success: false, error: norm.message, errorCode: norm.errorCode };
      }
    }
    return { success: true, data: this.addAcademicYear(yearData), synced: false };
  }

  public async setCurrentAcademicYearAsync(yearId: string): Promise<PortalOperationResult<void>> {
    if (this.isModuleRemoteActive('schoolConfig')) {
      if (this.isOffline()) {
        return { success: false, error: 'Cannot change active academic year while offline.', errorCode: 'OFFLINE' };
      }
      const repo = this.getRepository()!;
      try {
        const schoolId = await this.getResolvedSchoolId(repo);
        await repo.setCurrentAcademicYear(schoolId, yearId);
        this.years.forEach(y => {
          y.isCurrent = y.id === yearId;
        });
        saveStorage(STORAGE_KEYS.YEARS, this.years);
        return { success: true, synced: true };
      } catch (err) {
        const norm = normalizeSupabaseError(err, 'Unable to activate academic year.');
        return { success: false, error: norm.message, errorCode: norm.errorCode };
      }
    }

    const found = this.years.some(y => y.id === yearId);
    if (!found) return { success: false, error: 'Academic year not found.', errorCode: 'NOT_FOUND' };
    this.years.forEach(y => {
      y.isCurrent = y.id === yearId;
    });
    saveStorage(STORAGE_KEYS.YEARS, this.years);
    return { success: true, synced: false };
  }

  public getAcademicTerms(): AcademicTerm[] {
    return [...this.terms];
  }

  public addAcademicTerm(termData: Omit<AcademicTerm, 'id'>): AcademicTerm {
    const newTerm: AcademicTerm = {
      ...termData,
      id: `term-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
    };
    if (newTerm.isCurrent) {
      this.terms.forEach(t => {
        t.isCurrent = false;
      });
    }
    this.terms.push(newTerm);
    saveStorage(STORAGE_KEYS.TERMS, this.terms);
    const actor = this.getAuditActor();
    this.logAudit(
      actor.id,
      actor.name,
      actor.role,
      'ACADEMIC_TERM_ADDED',
      `Configured academic term ${newTerm.name}`
    );
    return newTerm;
  }

  public async addAcademicTermAsync(
    termData: Omit<AcademicTerm, 'id'>
  ): Promise<PortalOperationResult<AcademicTerm>> {
    if (this.isModuleRemoteActive('schoolConfig')) {
      if (this.isOffline()) {
        return { success: false, error: 'Cannot add academic term while offline.', errorCode: 'OFFLINE' };
      }
      const repo = this.getRepository()!;
      try {
        const schoolId = await this.getResolvedSchoolId(repo);
        const created = await repo.addAcademicTerm(schoolId, termData);
        if (created.isCurrent) {
          this.terms.forEach(t => {
            t.isCurrent = false;
          });
        }
        this.terms.push(created);
        saveStorage(STORAGE_KEYS.TERMS, this.terms);
        return { success: true, data: created, synced: true };
      } catch (err) {
        const norm = normalizeSupabaseError(err, 'Unable to create academic term.');
        return { success: false, error: norm.message, errorCode: norm.errorCode };
      }
    }
    return { success: true, data: this.addAcademicTerm(termData), synced: false };
  }

  public updateAcademicTerm(termId: string, updates: Partial<AcademicTerm>): boolean {
    const term = this.terms.find(t => t.id === termId);
    if (!term) return false;
    Object.assign(term, updates);
    if (updates.isCurrent) {
      this.terms.forEach(t => {
        if (t.id !== termId) t.isCurrent = false;
      });
    }
    saveStorage(STORAGE_KEYS.TERMS, this.terms);
    const actor = this.getAuditActor();
    this.logAudit(
      actor.id,
      actor.name,
      actor.role,
      'ACADEMIC_TERM_UPDATED',
      `Updated configuration for ${term.name}`
    );
    return true;
  }

  public async updateAcademicTermAsync(
    termId: string,
    updates: Partial<AcademicTerm>
  ): Promise<PortalOperationResult<AcademicTerm>> {
    if (this.isModuleRemoteActive('schoolConfig')) {
      if (this.isOffline()) {
        return { success: false, error: 'Cannot update academic term while offline.', errorCode: 'OFFLINE' };
      }
      const repo = this.getRepository()!;
      try {
        const schoolId = await this.getResolvedSchoolId(repo);
        const updated = await repo.updateAcademicTerm(schoolId, termId, updates);
        if (updated.isCurrent) {
          this.terms.forEach(t => {
            if (t.id !== termId) t.isCurrent = false;
          });
        }
        const idx = this.terms.findIndex(t => t.id === termId);
        if (idx >= 0) this.terms[idx] = updated;
        else this.terms.push(updated);
        saveStorage(STORAGE_KEYS.TERMS, this.terms);
        return { success: true, data: updated, synced: true };
      } catch (err) {
        const norm = normalizeSupabaseError(err, 'Unable to update academic term.');
        return { success: false, error: norm.message, errorCode: norm.errorCode };
      }
    }
    const ok = this.updateAcademicTerm(termId, updates);
    const term = this.terms.find(t => t.id === termId);
    if (!ok || !term) return { success: false, error: 'Academic term not found.', errorCode: 'NOT_FOUND' };
    return { success: true, data: term, synced: false };
  }

  public getClasses(): SchoolClass[] {
    return [...this.classes];
  }

  public async hydrateAdminClasses(): Promise<PortalOperationResult<{ count: number }>> {
    const session = this.currentSession;
    if (!session || session.role !== 'admin') {
      return {
        success: false,
        error: 'Only an authenticated System Administrator can retrieve school classes.',
        errorCode: session ? 'FORBIDDEN' : 'UNAUTHENTICATED',
      };
    }
    if (this.isOffline()) {
      return {
        success: false,
        error: 'School classes cannot be refreshed while offline.',
        errorCode: 'OFFLINE',
      };
    }

    const repo = this.getRepository();
    if (!repo) {
      return {
        success: false,
        error: 'Supabase client is not configured.',
        errorCode: 'OFFLINE',
      };
    }

    try {
      const schoolId = session.schoolId || (await repo.resolveActorSchoolId());
      if (!schoolId) {
        return {
          success: false,
          error: 'Unable to resolve the administrator school scope.',
          errorCode: 'UNAUTHENTICATED',
        };
      }
      const classes = await repo.fetchSchoolClasses(schoolId);
      const learnerCounts = new Map<string, number>();
      for (const learner of this.learners) {
        learnerCounts.set(learner.classId, (learnerCounts.get(learner.classId) || 0) + 1);
      }

      const existingClasses = new Map(this.classes.map(schoolClass => [schoolClass.id, schoolClass]));
      this.classes = classes.map(schoolClass => {
        const existing = existingClasses.get(schoolClass.id);
        const classTeacher = this.staff.find(staff => staff.id === schoolClass.classTeacherId);
        return {
          ...schoolClass,
          classTeacherName: classTeacher?.fullName || existing?.classTeacherName || '',
          learnerCount: learnerCounts.get(schoolClass.id) ?? existing?.learnerCount ?? 0,
        };
      });
      if (!session.schoolId) {
        this.setSession({ ...session, schoolId });
      }
      saveStorage(STORAGE_KEYS.CLASSES, this.classes);
      return { success: true, data: { count: this.classes.length }, synced: true };
    } catch (err) {
      const normalized = normalizeSupabaseError(err, 'Unable to retrieve school classes.');
      return {
        success: false,
        error: normalized.message,
        errorCode: normalized.errorCode,
      };
    }
  }

  public addClass(classData: Omit<SchoolClass, 'id' | 'learnerCount'>): SchoolClass {
    const newClass: SchoolClass = {
      ...classData,
      id: `cls-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      learnerCount: 0,
    };
    this.classes.push(newClass);
    saveStorage(STORAGE_KEYS.CLASSES, this.classes);
    const actor = this.getAuditActor();
    this.logAudit(
      actor.id,
      actor.name,
      actor.role,
      'CLASS_CREATED',
      `Created class ${newClass.name}${newClass.classTeacherName ? ` with designated Class Teacher: ${newClass.classTeacherName}` : ''}`
    );
    return newClass;
  }

  public async addClassAsync(
    classData: Omit<SchoolClass, 'id' | 'learnerCount'>
  ): Promise<PortalOperationResult<SchoolClass>> {
    if (this.isModuleRemoteActive('schoolConfig')) {
      if (this.isOffline()) {
        return { success: false, error: 'Cannot create class while offline.', errorCode: 'OFFLINE' };
      }
      const repo = this.getRepository()!;
      try {
        const schoolId = await this.getResolvedSchoolId(repo);
        const created = await repo.addClass(schoolId, classData);
        this.classes.push(created);
        saveStorage(STORAGE_KEYS.CLASSES, this.classes);
        await this.hydrateFromRemote({ force: true });
        return { success: true, data: created, synced: true };
      } catch (err) {
        const norm = normalizeSupabaseError(err, 'Unable to create class.');
        return { success: false, error: norm.message, errorCode: norm.errorCode };
      }
    }

    const created = this.addClass(classData);
    if (created.classTeacherId) {
      this.assignClassTeacher(created.id, created.classTeacherId);
    }
    return { success: true, data: created, synced: false };
  }

  public updateClass(classId: string, updates: Partial<SchoolClass>): boolean {
    const cls = this.classes.find(c => c.id === classId);
    if (!cls) return false;
    Object.assign(cls, updates);
    saveStorage(STORAGE_KEYS.CLASSES, this.classes);
    const actor = this.getAuditActor();
    this.logAudit(
      actor.id,
      actor.name,
      actor.role,
      'CLASS_UPDATED',
      `Updated details for ${cls.name}`
    );
    return true;
  }

  public async updateClassAsync(
    classId: string,
    updates: Partial<SchoolClass>
  ): Promise<PortalOperationResult<SchoolClass>> {
    if (this.isModuleRemoteActive('schoolConfig')) {
      if (this.isOffline()) {
        return { success: false, error: 'Cannot update class while offline.', errorCode: 'OFFLINE' };
      }
      const repo = this.getRepository()!;
      try {
        const schoolId = await this.getResolvedSchoolId(repo);
        const updated = await repo.updateClass(schoolId, classId, updates);
        const idx = this.classes.findIndex(c => c.id === classId);
        if (idx >= 0) this.classes[idx] = { ...this.classes[idx], ...updated };
        saveStorage(STORAGE_KEYS.CLASSES, this.classes);
        return { success: true, data: updated, synced: true };
      } catch (err) {
        const norm = normalizeSupabaseError(err, 'Unable to update class.');
        return { success: false, error: norm.message, errorCode: norm.errorCode };
      }
    }

    const ok = this.updateClass(classId, updates);
    const cls = this.classes.find(c => c.id === classId);
    if (!ok || !cls) return { success: false, error: 'Class not found.', errorCode: 'NOT_FOUND' };
    return { success: true, data: cls, synced: false };
  }

  public assignClassTeacher(classId: string, teacherId: string): boolean {
    const cls = this.classes.find(c => c.id === classId);
    const teacher = this.staff.find(s => s.id === teacherId);
    if (!cls || !teacher) return false;

    const prevTeacher = this.staff.find(s => s.id === cls.classTeacherId);
    if (prevTeacher) {
      prevTeacher.assignedClasses.forEach(ac => {
        if (ac.classId === classId) {
          ac.isClassTeacher = false;
        }
      });
    }

    cls.classTeacherId = teacher.id;
    cls.classTeacherName = teacher.fullName;

    const existingAc = teacher.assignedClasses.find(ac => ac.classId === classId);
    if (existingAc) {
      existingAc.isClassTeacher = true;
    } else {
      teacher.assignedClasses.push({
        classId: cls.id,
        className: cls.name,
        subjectIds: [],
        isClassTeacher: true,
      });
    }

    saveStorage(STORAGE_KEYS.CLASSES, this.classes);
    saveStorage(STORAGE_KEYS.STAFF, this.staff);
    const actor = this.getAuditActor();
    this.logAudit(
      actor.id,
      actor.name,
      actor.role,
      'CLASS_TEACHER_ASSIGNED',
      `Assigned ${teacher.fullName} as Class Teacher of ${cls.name}`
    );
    return true;
  }

  public async assignClassTeacherAsync(
    classId: string,
    teacherId: string
  ): Promise<PortalOperationResult<void>> {
    if (this.isModuleRemoteActive('schoolConfig')) {
      if (this.isOffline()) {
        return { success: false, error: 'Cannot assign class teacher while offline.', errorCode: 'OFFLINE' };
      }
      const repo = this.getRepository()!;
      try {
        const schoolId = await this.getResolvedSchoolId(repo);
        await repo.assignClassTeacher(schoolId, classId, teacherId);
        this.assignClassTeacher(classId, teacherId);
        return { success: true, synced: true };
      } catch (err) {
        const norm = normalizeSupabaseError(err, 'Unable to assign class teacher.');
        return { success: false, error: norm.message, errorCode: norm.errorCode };
      }
    }
    const ok = this.assignClassTeacher(classId, teacherId);
    if (!ok) return { success: false, error: 'Class or teacher not found.', errorCode: 'NOT_FOUND' };
    return { success: true, synced: false };
  }

  public getSubjects(): Subject[] {
    return [...this.subjects];
  }

  public addSubject(subjectData: Omit<Subject, 'id'>): Subject {
    const newSubject: Subject = {
      ...subjectData,
      id: `sub-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
    };
    this.subjects.push(newSubject);
    saveStorage(STORAGE_KEYS.SUBJECTS, this.subjects);
    const actor = this.getAuditActor();
    this.logAudit(
      actor.id,
      actor.name,
      actor.role,
      'SUBJECT_CREATED',
      `Added subject ${newSubject.name} (${newSubject.code})`
    );
    return newSubject;
  }

  public async addSubjectAsync(
    subjectData: Omit<Subject, 'id'>
  ): Promise<PortalOperationResult<Subject>> {
    if (this.isModuleRemoteActive('schoolConfig')) {
      if (this.isOffline()) {
        return { success: false, error: 'Cannot create subject while offline.', errorCode: 'OFFLINE' };
      }
      const repo = this.getRepository()!;
      try {
        const schoolId = await this.getResolvedSchoolId(repo);
        const created = await repo.addSubject(schoolId, subjectData);
        this.subjects.push(created);
        saveStorage(STORAGE_KEYS.SUBJECTS, this.subjects);
        return { success: true, data: created, synced: true };
      } catch (err) {
        const norm = normalizeSupabaseError(err, 'Unable to create subject.');
        return { success: false, error: norm.message, errorCode: norm.errorCode };
      }
    }
    return { success: true, data: this.addSubject(subjectData), synced: false };
  }

  public getClassSubjects(classId: string, termId: string): ClassSubjectMapping[] {
    return this.classSubjects.filter(
      cs => cs.classId === classId && cs.termId === termId && cs.isActive
    );
  }

  public async setClassSubjectsAsync(
    classId: string,
    termId: string,
    mappings: { subjectId: string; isCompulsory: boolean; isActive?: boolean }[]
  ): Promise<PortalOperationResult<ClassSubjectMapping[]>> {
    const term = this.terms.find(t => t.id === termId);
    if (!term) {
      return { success: false, error: 'Academic term not found.', errorCode: 'NOT_FOUND' };
    }

    if (this.isModuleRemoteActive('schoolConfig')) {
      if (this.isOffline()) {
        return { success: false, error: 'Cannot update class curriculum while offline.', errorCode: 'OFFLINE' };
      }
      const repo = this.getRepository()!;
      try {
        const schoolId = await this.getResolvedSchoolId(repo);
        const saved = await repo.setClassSubjects(schoolId, classId, term.yearId, termId, mappings);
        this.classSubjects = [
          ...this.classSubjects.filter(cs => !(cs.classId === classId && cs.termId === termId)),
          ...saved,
        ];
        saveStorage(STORAGE_KEYS.CLASS_SUBJECTS, this.classSubjects);
        return { success: true, data: saved.filter(s => s.isActive), synced: true };
      } catch (err) {
        const norm = normalizeSupabaseError(err, 'Unable to update class subject curriculum.');
        return { success: false, error: norm.message, errorCode: norm.errorCode };
      }
    }

    const saved: ClassSubjectMapping[] = mappings.map(m => ({
      id: `cs-${classId}-${m.subjectId}-${termId}`,
      classId,
      subjectId: m.subjectId,
      yearId: term.yearId,
      termId,
      isCompulsory: m.isCompulsory,
      isActive: m.isActive ?? true,
    }));

    this.classSubjects = [
      ...this.classSubjects.filter(cs => !(cs.classId === classId && cs.termId === termId)),
      ...saved,
    ];
    saveStorage(STORAGE_KEYS.CLASS_SUBJECTS, this.classSubjects);
    const actor = this.getAuditActor();
    this.logAudit(
      actor.id,
      actor.name,
      actor.role,
      'CLASS_CURRICULUM_UPDATED',
      `Configured ${saved.filter(s => s.isActive).length} curriculum subject(s) for class ${classId} in term ${termId}.`,
      classId
    );
    return { success: true, data: saved.filter(s => s.isActive), synced: false };
  }

  public getGradingScale(): GradingScaleTier[] {
    return [...this.gradingScale];
  }

  public updateGradingScale(scale: GradingScaleTier[]): void {
    const policyError = getGradingPolicyError(scale);
    if (policyError) throw new Error(policyError);

    this.gradingScale = scale;
    saveStorage(STORAGE_KEYS.GRADING_SCALE, scale);

    let recalculated = 0;
    const now = new Date().toISOString();
    this.results.forEach(r => {
      if (r.status !== 'published' && r.finalMark !== null) {
        r.grade = calculateGrade(r.finalMark, this.gradingScale).grade;
        r.updatedAt = now;
        recalculated++;
      }
    });
    if (recalculated > 0) {
      saveStorage(STORAGE_KEYS.RESULTS, this.results);
    }

    const actor = this.getAuditActor();
    this.logAudit(
      actor.id,
      actor.name,
      actor.role,
      'GRADING_SCALE_UPDATED',
      `Updated grading boundary definitions (${scale.length} tiers${recalculated > 0 ? `, recalculated ${recalculated} non-published records` : ''})`
    );
  }

  public async updateGradingScaleAsync(
    scale: GradingScaleTier[]
  ): Promise<PortalOperationResult<GradingScaleTier[]>> {
    const policyError = getGradingPolicyError(scale);
    if (policyError) {
      return { success: false, error: policyError, errorCode: 'VALIDATION_ERROR' };
    }

    if (this.isModuleRemoteActive('schoolConfig')) {
      if (this.isOffline()) {
        return { success: false, error: 'Cannot update grading scale while offline.', errorCode: 'OFFLINE' };
      }
      const repo = this.getRepository()!;
      try {
        const schoolId = await this.getResolvedSchoolId(repo);
        const saved = await repo.updateGradingScale(schoolId, scale);
        this.gradingScale = saved;
        saveStorage(STORAGE_KEYS.GRADING_SCALE, saved);
        return { success: true, data: saved, synced: true };
      } catch (err) {
        const norm = normalizeSupabaseError(err, 'Unable to update grading scale.');
        return { success: false, error: norm.message, errorCode: norm.errorCode };
      }
    }
    this.updateGradingScale(scale);
    return { success: true, data: [...this.gradingScale], synced: false };
  }

  public getAssessmentConfig(): AssessmentConfig {
    return { ...this.assessmentConfig };
  }

  public updateAssessmentConfig(config: AssessmentConfig): void {
    const policyError = getAssessmentPolicyError(config);
    if (policyError) throw new Error(policyError);

    this.assessmentConfig = config;
    saveStorage(STORAGE_KEYS.ASSESSMENT_CONFIG, config);

    let recalculated = 0;
    const now = new Date().toISOString();
    this.results.forEach(r => {
      if (r.status !== 'published') {
        const finalMark = calculateFinalMark(
          r.caMark,
          r.examMark,
          config.caWeight,
          config.examWeight,
          config.maxCaMark,
          config.maxExamMark
        );
        r.finalMark = finalMark;
        r.grade = calculateGrade(finalMark, this.gradingScale).grade;
        r.updatedAt = now;
        recalculated++;
      }
    });
    if (recalculated > 0) {
      saveStorage(STORAGE_KEYS.RESULTS, this.results);
    }

    const actor = this.getAuditActor();
    this.logAudit(
      actor.id,
      actor.name,
      actor.role,
      'ASSESSMENT_CONFIG_UPDATED',
      `Configured CA Weight: ${config.caWeight}%, Exam Weight: ${config.examWeight}%${recalculated > 0 ? ` (recalculated ${recalculated} non-published records)` : ''}`
    );
  }

  public async updateAssessmentConfigAsync(
    config: AssessmentConfig
  ): Promise<PortalOperationResult<AssessmentConfig>> {
    const policyError = getAssessmentPolicyError(config);
    if (policyError) {
      return { success: false, error: policyError, errorCode: 'VALIDATION_ERROR' };
    }

    if (this.isModuleRemoteActive('schoolConfig')) {
      if (this.isOffline()) {
        return { success: false, error: 'Cannot update assessment configuration while offline.', errorCode: 'OFFLINE' };
      }
      const repo = this.getRepository()!;
      try {
        const schoolId = await this.getResolvedSchoolId(repo);
        const saved = await repo.updateAssessmentConfig(schoolId, config);
        this.assessmentConfig = saved;
        saveStorage(STORAGE_KEYS.ASSESSMENT_CONFIG, saved);
        return { success: true, data: saved, synced: true };
      } catch (err) {
        const norm = normalizeSupabaseError(err, 'Unable to save assessment configuration.');
        return { success: false, error: norm.message, errorCode: norm.errorCode };
      }
    }
    this.updateAssessmentConfig(config);
    return { success: true, data: { ...this.assessmentConfig }, synced: false };
  }

  // --- Learners ---
  public getLearners(classId?: string): Learner[] {
    if (classId) {
      return this.learners.filter(l => l.classId === classId);
    }
    return [...this.learners];
  }

  public getLearnerById(id: string): Learner | undefined {
    return this.learners.find(l => l.id === id);
  }

  public getLearnerByStudentId(studentId: string): Learner | undefined {
    return this.learners.find(l => l.studentId.toUpperCase() === studentId.trim().toUpperCase());
  }

  public addLearner(
    learnerData: Omit<Learner, 'id' | 'studentId' | 'status' | 'enrollmentYear'> & {
      studentId?: string;
    }
  ): Learner {
    const year = new Date().getFullYear();
    const customId = learnerData.studentId?.trim().toUpperCase();
    let studentId = customId || '';

    if (studentId) {
      if (this.learners.some(l => l.studentId.toUpperCase() === studentId)) {
        throw new Error(`Student ID ${studentId} is already assigned to another learner.`);
      }
    } else {
      let seq = this.learners.length + 1;
      do {
        studentId = `GMA-${year}-${String(seq).padStart(3, '0')}`;
        seq++;
      } while (this.learners.some(l => l.studentId.toUpperCase() === studentId));
    }

    const newLearner: Learner = {
      ...learnerData,
      id: `lrn-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      studentId,
      status: 'active',
      enrollmentYear: year,
    };

    this.learners.push(newLearner);
    const cls = this.classes.find(c => c.id === newLearner.classId);
    if (cls) {
      cls.learnerCount = this.learners.filter(l => l.classId === cls.id).length;
      saveStorage(STORAGE_KEYS.CLASSES, this.classes);
    }
    saveStorage(STORAGE_KEYS.LEARNERS, this.learners);
    const actor = this.getAuditActor();
    this.logAudit(
      actor.id,
      actor.name,
      actor.role,
      'LEARNER_REGISTERED',
      `Enrolled learner ${newLearner.firstName} ${newLearner.lastName} (${studentId}) into ${newLearner.className}`
    );
    return newLearner;
  }

  public async addLearnerAsync(
    learnerData: Omit<Learner, 'id' | 'studentId' | 'status' | 'enrollmentYear'> & {
      studentId?: string;
    }
  ): Promise<PortalOperationResult<Learner>> {
    if (this.isModuleRemoteActive('learners')) {
      if (this.isOffline()) {
        return {
          success: false,
          error: 'Registering learners remotely requires an online connection.',
          errorCode: 'OFFLINE',
        };
      }
      const repo = this.getRepository()!;
      try {
        const schoolId = await this.getResolvedSchoolId(repo);
        const currentYear = this.years.find(y => y.isCurrent) || this.years[0];
        const { learner, enrollment } = await repo.addLearner(schoolId, learnerData, currentYear?.id);
        this.learners.push(learner);
        if (enrollment) {
          this.enrollments.push(enrollment);
          saveStorage(STORAGE_KEYS.ENROLLMENTS, this.enrollments);
        }
        const cls = this.classes.find(c => c.id === learner.classId);
        if (cls) {
          cls.learnerCount = this.learners.filter(l => l.classId === cls.id).length;
          saveStorage(STORAGE_KEYS.CLASSES, this.classes);
        }
        saveStorage(STORAGE_KEYS.LEARNERS, this.learners);
        return { success: true, data: learner, synced: true };
      } catch (err) {
        const norm = normalizeSupabaseError(err, 'Unable to register learner.');
        return { success: false, error: norm.message, errorCode: norm.errorCode };
      }
    }

    try {
      const created = this.addLearner(learnerData);
      return { success: true, data: created, synced: false };
    } catch (err) {
      return {
        success: false,
        error: err instanceof Error ? err.message : 'Unable to register learner.',
        errorCode: 'VALIDATION_ERROR',
      };
    }
  }

  public updateLearner(
    learnerId: string,
    updates: Partial<Omit<Learner, 'id'>>
  ): { success: boolean; error?: string } {
    const learner = this.learners.find(l => l.id === learnerId);
    if (!learner) {
      return { success: false, error: 'Learner record not found.' };
    }

    if (updates.studentId !== undefined) {
      const normalizedId = updates.studentId.trim().toUpperCase();
      if (!normalizedId) {
        return { success: false, error: 'Student ID cannot be empty.' };
      }
      const duplicate = this.learners.find(
        l => l.id !== learnerId && l.studentId.toUpperCase() === normalizedId
      );
      if (duplicate) {
        return { success: false, error: `Student ID ${normalizedId} is already assigned to another learner.` };
      }
      updates = { ...updates, studentId: normalizedId };
    }

    const previousClassId = learner.classId;
    Object.assign(learner, updates);

    if (updates.classId && updates.classId !== previousClassId) {
      const oldCls = this.classes.find(c => c.id === previousClassId);
      const newCls = this.classes.find(c => c.id === updates.classId);
      if (newCls) {
        learner.className = newCls.name;
        learner.gradeLevel = newCls.gradeLevel;
        newCls.learnerCount = this.learners.filter(l => l.classId === newCls.id).length;
      }
      if (oldCls) {
        oldCls.learnerCount = this.learners.filter(l => l.classId === oldCls.id).length;
      }
      saveStorage(STORAGE_KEYS.CLASSES, this.classes);
    }

    let resultsUpdated = false;
    const fullName = `${learner.firstName} ${learner.lastName}`.trim();
    this.results.forEach(r => {
      if (r.learnerId === learner.id && r.status !== 'published') {
        r.learnerStudentId = learner.studentId;
        r.learnerName = fullName;
        resultsUpdated = true;
      }
    });
    if (resultsUpdated) {
      saveStorage(STORAGE_KEYS.RESULTS, this.results);
    }

    saveStorage(STORAGE_KEYS.LEARNERS, this.learners);
    const actor = this.getAuditActor();
    this.logAudit(
      actor.id,
      actor.name,
      actor.role,
      'LEARNER_UPDATED',
      `Updated profile for ${learner.firstName} ${learner.lastName} (${learner.studentId})`,
      learner.id
    );
    return { success: true };
  }

  public async updateLearnerAsync(
    learnerId: string,
    updates: Partial<Omit<Learner, 'id'>>
  ): Promise<PortalOperationResult<Learner>> {
    if (this.isModuleRemoteActive('learners')) {
      if (this.isOffline()) {
        return { success: false, error: 'Cannot update learner while offline.', errorCode: 'OFFLINE' };
      }
      const repo = this.getRepository()!;
      try {
        const schoolId = await this.getResolvedSchoolId(repo);
        const cls = updates.classId ? this.classes.find(c => c.id === updates.classId) : undefined;
        const updated = await repo.updateLearner(schoolId, learnerId, updates, {
          className: cls?.name,
          gradeLevel: cls?.gradeLevel,
        });
        const idx = this.learners.findIndex(l => l.id === learnerId);
        if (idx >= 0) {
          this.learners[idx] = {
            ...this.learners[idx],
            ...updated,
            className: updated.className || this.learners[idx].className,
            gradeLevel: updated.gradeLevel || this.learners[idx].gradeLevel,
          };
        }
        saveStorage(STORAGE_KEYS.LEARNERS, this.learners);
        return { success: true, data: this.learners[idx] || updated, synced: true };
      } catch (err) {
        const norm = normalizeSupabaseError(err, 'Unable to update learner record.');
        return { success: false, error: norm.message, errorCode: norm.errorCode };
      }
    }

    const res = this.updateLearner(learnerId, updates);
    if (!res.success) {
      return { success: false, error: res.error, errorCode: 'VALIDATION_ERROR' };
    }
    return { success: true, data: this.getLearnerById(learnerId), synced: false };
  }

  public async promoteLearnerAsync(
    learnerId: string,
    targetClassId: string,
    academicYearId: string
  ): Promise<PortalOperationResult<LearnerEnrollmentHistory>> {
    const learner = this.learners.find(l => l.id === learnerId);
    const targetCls = this.classes.find(c => c.id === targetClassId);
    if (!learner || !targetCls) {
      return { success: false, error: 'Learner or target class not found.', errorCode: 'NOT_FOUND' };
    }

    if (this.isModuleRemoteActive('learners')) {
      if (this.isOffline()) {
        return { success: false, error: 'Learner promotion requires an online connection.', errorCode: 'OFFLINE' };
      }
      const repo = this.getRepository()!;
      try {
        const schoolId = await this.getResolvedSchoolId(repo);
        const history = await repo.promoteLearner(schoolId, learnerId, targetClassId, academicYearId);
        this.enrollments.forEach(e => {
          if (e.learnerId === learnerId) e.isCurrent = false;
        });
        this.enrollments.push(history);
        this.updateLearner(learnerId, {
          classId: targetClassId,
          className: targetCls.name,
          gradeLevel: targetCls.gradeLevel,
        });
        saveStorage(STORAGE_KEYS.ENROLLMENTS, this.enrollments);
        return { success: true, data: history, synced: true };
      } catch (err) {
        const norm = normalizeSupabaseError(err, 'Unable to promote or transfer learner.');
        return { success: false, error: norm.message, errorCode: norm.errorCode };
      }
    }

    this.enrollments.forEach(e => {
      if (e.learnerId === learnerId) {
        e.isCurrent = false;
        e.endedAt = new Date().toISOString();
      }
    });
    const history: LearnerEnrollmentHistory = {
      id: `enr-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      learnerId,
      academicYearId,
      classId: targetClassId,
      isCurrent: true,
      enrolledAt: new Date().toISOString(),
    };
    this.enrollments.push(history);
    saveStorage(STORAGE_KEYS.ENROLLMENTS, this.enrollments);
    this.updateLearner(learnerId, {
      classId: targetClassId,
      className: targetCls.name,
      gradeLevel: targetCls.gradeLevel,
    });
    return { success: true, data: history, synced: false };
  }

  public getLearnerEnrollmentHistory(learnerId: string): LearnerEnrollmentHistory[] {
    return this.enrollments.filter(e => e.learnerId === learnerId);
  }

  public getLearnerSubjectEnrollments(learnerId: string, termId: string): LearnerSubjectEnrollment[] {
    return this.learnerSubjectEnrollments.filter(
      e => e.learnerId === learnerId && e.termId === termId
    );
  }

  public async setLearnerSubjectEnrollmentsAsync(
    learnerId: string,
    classId: string,
    termId: string,
    enrollments: { subjectId: string; status: 'enrolled' | 'exempt' | 'dropped'; isCompulsory?: boolean }[]
  ): Promise<PortalOperationResult<LearnerSubjectEnrollment[]>> {
    const term = this.terms.find(t => t.id === termId);
    if (!term) {
      return { success: false, error: 'Academic term not found.', errorCode: 'NOT_FOUND' };
    }

    if (this.isModuleRemoteActive('learners')) {
      if (this.isOffline()) {
        return { success: false, error: 'Subject enrolment updates require an online connection.', errorCode: 'OFFLINE' };
      }
      const repo = this.getRepository()!;
      try {
        const schoolId = await this.getResolvedSchoolId(repo);
        const saved = await repo.setLearnerSubjectEnrollments(
          schoolId,
          learnerId,
          classId,
          term.yearId,
          termId,
          enrollments
        );
        this.learnerSubjectEnrollments = [
          ...this.learnerSubjectEnrollments.filter(
            e => !(e.learnerId === learnerId && e.termId === termId)
          ),
          ...saved,
        ];
        saveStorage(STORAGE_KEYS.LEARNER_SUBJECT_ENROLLMENTS, this.learnerSubjectEnrollments);
        return { success: true, data: saved, synced: true };
      } catch (err) {
        const norm = normalizeSupabaseError(err, 'Unable to save learner subject enrolments.');
        return { success: false, error: norm.message, errorCode: norm.errorCode };
      }
    }

    const saved: LearnerSubjectEnrollment[] = enrollments.map(e => ({
      id: `lse-${learnerId}-${e.subjectId}-${termId}`,
      learnerId,
      classId,
      subjectId: e.subjectId,
      yearId: term.yearId,
      termId,
      isCompulsory: e.isCompulsory ?? true,
      status: e.status,
    }));
    this.learnerSubjectEnrollments = [
      ...this.learnerSubjectEnrollments.filter(
        e => !(e.learnerId === learnerId && e.termId === termId)
      ),
      ...saved,
    ];
    saveStorage(STORAGE_KEYS.LEARNER_SUBJECT_ENROLLMENTS, this.learnerSubjectEnrollments);
    return { success: true, data: saved, synced: false };
  }

  public resetLearnerPin(learnerId: string): string {
    const learner = this.learners.find(l => l.id === learnerId);
    if (!learner) throw new Error('Learner not found');

    const client = this.getActiveSupabaseClient();
    if (!client) {
      throw new Error(
        'Secure PIN issuance requires an active Supabase backend with salted server-side hashing.'
      );
    }

    throw new Error(
      'Use resetLearnerPinRemote() to issue salted parent PINs via the Supabase parent-pin-auth Edge Function.'
    );
  }

  public async resetLearnerPinRemote(
    learnerId: string
  ): Promise<{ success: boolean; temporaryPin?: string; error?: string }> {
    if (this.currentSession?.role !== 'admin') {
      return {
        success: false,
        error: 'Only an authenticated System Administrator can issue or reset parent PINs.',
      };
    }

    const learner = this.learners.find(l => l.id === learnerId);
    if (!learner) {
      return { success: false, error: 'Learner record not found.' };
    }

    const client = this.getActiveSupabaseClient();
    if (!client) {
      return {
        success: false,
        error: 'Secure PIN issuance requires an active Supabase backend with salted server-side hashing.',
      };
    }

    const { data, error } = await client.functions.invoke('parent-pin-auth', {
      body: {
        action: 'admin_reset_pin',
        learnerId: learner.id,
        studentId: learner.studentId,
      },
    });

    if (error || !data?.success || !data?.temporaryPin) {
      return {
        success: false,
        error:
          data?.error ||
          error?.message ||
          'Unable to issue parent PIN via Supabase Edge Function.',
      };
    }

    return {
      success: true,
      temporaryPin: String(data.temporaryPin),
    };
  }

  // --- Staff ---
  public getStaff(): StaffMember[] {
    return [...this.staff];
  }

  public getStaffById(id: string): StaffMember | undefined {
    return this.staff.find(s => s.id === id);
  }

  public addStaff(staffData: Omit<StaffMember, 'id'>): StaffMember {
    const count = this.staff.length + 1;
    const staffId = staffData.staffId || `STAFF-GMA-${String(count).padStart(3, '0')}`;
    const newMember: StaffMember = {
      ...staffData,
      id: `st-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      staffId,
    };
    this.staff.push(newMember);
    saveStorage(STORAGE_KEYS.STAFF, this.staff);
    const actor = this.getAuditActor();
    this.logAudit(
      actor.id,
      actor.name,
      actor.role,
      'STAFF_ADDED',
      `Appointed faculty member ${newMember.fullName} (${newMember.staffId}, Role: ${newMember.role})`
    );
    return newMember;
  }

  public updateStaff(staffId: string, updates: Partial<StaffMember>): boolean {
    const member = this.staff.find(s => s.id === staffId);
    if (!member) return false;
    Object.assign(member, updates);
    saveStorage(STORAGE_KEYS.STAFF, this.staff);
    const actor = this.getAuditActor();
    this.logAudit(
      actor.id,
      actor.name,
      actor.role,
      'STAFF_UPDATED',
      `Updated staff profile and allocations for ${member.fullName}`
    );
    return true;
  }

  public toggleStaffStatus(staffId: string): boolean {
    const member = this.staff.find(s => s.id === staffId);
    if (!member) return false;
    member.status = member.status === 'active' ? 'inactive' : 'active';
    saveStorage(STORAGE_KEYS.STAFF, this.staff);
    const actor = this.getAuditActor();
    this.logAudit(
      actor.id,
      actor.name,
      actor.role,
      'STAFF_STATUS_CHANGED',
      `Changed employment status of ${member.fullName} to ${member.status}`
    );
    return true;
  }

  // --- Terminal Comments Management ---
  public getTerminalComment(learnerId: string, termId: string): TerminalComment | undefined {
    return this.comments.find(c => c.learnerId === learnerId && c.termId === termId);
  }

  public getTerminalCommentsForClass(
    classId: string,
    termId: string
  ): Record<string, TerminalComment> {
    const learners = this.getLearners(classId);
    const result: Record<string, TerminalComment> = {};
    for (const lrn of learners) {
      const c = this.comments.find(item => item.learnerId === lrn.id && item.termId === termId);
      if (c) {
        result[lrn.id] = c;
      }
    }
    return result;
  }

  public updateHeadteacherComment(
    learnerId: string,
    yearId: string,
    termId: string,
    comment: string
  ): void {
    let existing = this.comments.find(c => c.learnerId === learnerId && c.termId === termId);
    const dateStr = new Date().toISOString().split('T')[0];
    const actor = this.getAuditActor();
    const headName = this.settings.headteacherName || actor.name;

    if (existing) {
      existing.headteacherComment = comment;
      existing.headteacherName = headName;
      existing.headteacherSignedDate = dateStr;
      existing.updatedAt = new Date().toISOString();
    } else {
      existing = {
        id: `com-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
        learnerId,
        yearId,
        termId,
        headteacherComment: comment,
        headteacherName: headName,
        headteacherSignedDate: dateStr,
        updatedAt: new Date().toISOString(),
      };
      this.comments.push(existing);
    }
    saveStorage(STORAGE_KEYS.COMMENTS, this.comments);
    const lrn = this.getLearnerById(learnerId);
    this.logAudit(
      actor.id,
      actor.name,
      actor.role,
      'HEADTEACHER_COMMENT_UPDATED',
      `Recorded Headteacher endorsement for ${lrn?.firstName || ''} ${lrn?.lastName || ''} (${lrn?.studentId || learnerId})`,
      learnerId
    );
  }

  public async updateHeadteacherCommentAsync(
    learnerId: string,
    yearId: string,
    termId: string,
    comment: string
  ): Promise<PortalOperationResult<TerminalComment>> {
    const prevUpdatedAt = this.getTerminalComment(learnerId, termId)?.updatedAt;

    if (this.isModuleRemoteActive('comments')) {
      if (this.isOffline()) {
        this.updateHeadteacherComment(learnerId, yearId, termId, comment);
        const now = new Date().toISOString();
        await offlineStorage.enqueueSyncItem({
          id: `sync-com-ht-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
          idempotencyKey: `comment_save:headteacher:${learnerId}:${termId}:${comment}`,
          type: 'comment_save',
          payload: { learnerId, yearId, termId, comment, commentRole: 'headteacher' },
          createdAt: now,
          clientUpdatedAt: now,
          baseTimestamp: prevUpdatedAt,
          status: 'pending',
          retries: 0,
        });
        return {
          success: true,
          data: this.getTerminalComment(learnerId, termId),
          synced: false,
        };
      }

      const repo = this.getRepository()!;
      try {
        const saved = await repo.saveHeadteacherCommentRpc(learnerId, termId, comment);
        const idx = this.comments.findIndex(c => c.learnerId === learnerId && c.termId === termId);
        if (idx >= 0) this.comments[idx] = saved;
        else this.comments.push(saved);
        saveStorage(STORAGE_KEYS.COMMENTS, this.comments);
        return { success: true, data: saved, synced: true };
      } catch (err) {
        const norm = normalizeSupabaseError(err, 'Unable to save headteacher comment.');
        return { success: false, error: norm.message, errorCode: norm.errorCode };
      }
    }

    this.updateHeadteacherComment(learnerId, yearId, termId, comment);
    return {
      success: true,
      data: this.getTerminalComment(learnerId, termId),
      synced: !this.isOffline(),
    };
  }

  public updateHeadteacherCommentsBatch(
    updates: { learnerId: string; comment: string }[],
    yearId: string,
    termId: string
  ): void {
    const dateStr = new Date().toISOString().split('T')[0];
    const actor = this.getAuditActor();
    const headName = this.settings.headteacherName || actor.name;

    for (const u of updates) {
      let existing = this.comments.find(c => c.learnerId === u.learnerId && c.termId === termId);
      if (existing) {
        existing.headteacherComment = u.comment;
        existing.headteacherName = headName;
        existing.headteacherSignedDate = dateStr;
        existing.updatedAt = new Date().toISOString();
      } else {
        existing = {
          id: `com-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
          learnerId: u.learnerId,
          yearId,
          termId,
          headteacherComment: u.comment,
          headteacherName: headName,
          headteacherSignedDate: dateStr,
          updatedAt: new Date().toISOString(),
        };
        this.comments.push(existing);
      }
    }
    saveStorage(STORAGE_KEYS.COMMENTS, this.comments);
    this.logAudit(
      actor.id,
      actor.name,
      actor.role,
      'HEADTEACHER_COMMENTS_BATCH_SAVED',
      `Saved ${updates.length} executive endorsements for terminal report cards.`
    );
  }

  public async updateHeadteacherCommentsBatchAsync(
    updates: { learnerId: string; comment: string }[],
    yearId: string,
    termId: string
  ): Promise<PortalOperationResult<{ count: number }>> {
    if (this.isModuleRemoteActive('comments')) {
      let savedCount = 0;
      for (const u of updates) {
        const res = await this.updateHeadteacherCommentAsync(u.learnerId, yearId, termId, u.comment);
        if (!res.success) {
          return { success: false, error: res.error, errorCode: res.errorCode };
        }
        savedCount++;
      }
      return { success: true, data: { count: savedCount }, synced: !this.isOffline() };
    }
    this.updateHeadteacherCommentsBatch(updates, yearId, termId);
    return { success: true, data: { count: updates.length }, synced: false };
  }

  public updateClassTeacherComment(
    learnerId: string,
    yearId: string,
    termId: string,
    comment: string
  ): void {
    let existing = this.comments.find(c => c.learnerId === learnerId && c.termId === termId);
    const dateStr = new Date().toISOString().split('T')[0];
    const lrn = this.getLearnerById(learnerId);
    const cls = lrn ? this.classes.find(c => c.id === lrn.classId) : undefined;
    const actor = this.getAuditActor();
    const teacherName = cls?.classTeacherName || actor.name;

    if (existing) {
      existing.classTeacherComment = comment;
      existing.classTeacherName = teacherName;
      existing.classTeacherSignedDate = dateStr;
      existing.updatedAt = new Date().toISOString();
    } else {
      existing = {
        id: `com-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
        learnerId,
        yearId,
        termId,
        classTeacherComment: comment,
        classTeacherName: teacherName,
        classTeacherSignedDate: dateStr,
        updatedAt: new Date().toISOString(),
      };
      this.comments.push(existing);
    }
    saveStorage(STORAGE_KEYS.COMMENTS, this.comments);
    this.logAudit(
      actor.id,
      actor.name,
      actor.role,
      'CLASS_TEACHER_COMMENT_UPDATED',
      `Recorded Class Teacher remark for ${lrn?.firstName || ''} ${lrn?.lastName || ''} (${lrn?.studentId || learnerId})`,
      learnerId
    );
  }

  public async updateClassTeacherCommentAsync(
    learnerId: string,
    yearId: string,
    termId: string,
    comment: string
  ): Promise<PortalOperationResult<TerminalComment>> {
    const prevUpdatedAt = this.getTerminalComment(learnerId, termId)?.updatedAt;

    if (this.isModuleRemoteActive('comments')) {
      if (this.isOffline()) {
        this.updateClassTeacherComment(learnerId, yearId, termId, comment);
        const now = new Date().toISOString();
        await offlineStorage.enqueueSyncItem({
          id: `sync-com-ct-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
          idempotencyKey: `comment_save:class_teacher:${learnerId}:${termId}:${comment}`,
          type: 'comment_save',
          payload: { learnerId, yearId, termId, comment, commentRole: 'class_teacher' },
          createdAt: now,
          clientUpdatedAt: now,
          baseTimestamp: prevUpdatedAt,
          status: 'pending',
          retries: 0,
        });
        return {
          success: true,
          data: this.getTerminalComment(learnerId, termId),
          synced: false,
        };
      }

      const repo = this.getRepository()!;
      try {
        const saved = await repo.saveClassTeacherCommentRpc(learnerId, termId, comment);
        const idx = this.comments.findIndex(c => c.learnerId === learnerId && c.termId === termId);
        if (idx >= 0) this.comments[idx] = saved;
        else this.comments.push(saved);
        saveStorage(STORAGE_KEYS.COMMENTS, this.comments);
        return { success: true, data: saved, synced: true };
      } catch (err) {
        const norm = normalizeSupabaseError(err, 'Unable to save class teacher comment.');
        return { success: false, error: norm.message, errorCode: norm.errorCode };
      }
    }

    this.updateClassTeacherComment(learnerId, yearId, termId, comment);
    return {
      success: true,
      data: this.getTerminalComment(learnerId, termId),
      synced: !this.isOffline(),
    };
  }

  public updateClassTeacherCommentsBatch(
    updates: { learnerId: string; comment: string }[],
    yearId: string,
    termId: string
  ): void {
    const dateStr = new Date().toISOString().split('T')[0];
    const actor = this.getAuditActor();
    for (const u of updates) {
      let existing = this.comments.find(c => c.learnerId === u.learnerId && c.termId === termId);
      const lrn = this.getLearnerById(u.learnerId);
      const cls = lrn ? this.classes.find(c => c.id === lrn.classId) : undefined;
      const teacherName = cls?.classTeacherName || actor.name;

      if (existing) {
        existing.classTeacherComment = u.comment;
        existing.classTeacherName = teacherName;
        existing.classTeacherSignedDate = dateStr;
        existing.updatedAt = new Date().toISOString();
      } else {
        existing = {
          id: `com-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
          learnerId: u.learnerId,
          yearId,
          termId,
          classTeacherComment: u.comment,
          classTeacherName: teacherName,
          classTeacherSignedDate: dateStr,
          updatedAt: new Date().toISOString(),
        };
        this.comments.push(existing);
      }
    }
    saveStorage(STORAGE_KEYS.COMMENTS, this.comments);
    this.logAudit(
      actor.id,
      actor.name,
      actor.role,
      'CLASS_TEACHER_COMMENTS_BATCH_SAVED',
      `Saved ${updates.length} class teacher qualitative appraisals.`
    );
  }

  public async updateClassTeacherCommentsBatchAsync(
    updates: { learnerId: string; comment: string }[],
    yearId: string,
    termId: string
  ): Promise<PortalOperationResult<{ count: number }>> {
    if (this.isModuleRemoteActive('comments')) {
      let savedCount = 0;
      for (const u of updates) {
        const res = await this.updateClassTeacherCommentAsync(u.learnerId, yearId, termId, u.comment);
        if (!res.success) {
          return { success: false, error: res.error, errorCode: res.errorCode };
        }
        savedCount++;
      }
      return { success: true, data: { count: savedCount }, synced: !this.isOffline() };
    }
    this.updateClassTeacherCommentsBatch(updates, yearId, termId);
    return { success: true, data: { count: updates.length }, synced: false };
  }

  // --- Results Management ---
  public getPublishedResultsForLearner(learnerId: string, termId?: string): SubjectResult[] {
    return this.results.filter(
      r =>
        r.learnerId === learnerId &&
        r.status === 'published' &&
        (!termId || r.termId === termId)
    );
  }

  public getAllResults(): SubjectResult[] {
    return [...this.results];
  }

  public getResults(classId: string, subjectId: string, termId: string): SubjectResult[] {
    return this.results.filter(
      r => r.classId === classId && r.subjectId === subjectId && r.termId === termId
    );
  }

  public async saveSubjectMarks(
    classId: string,
    subjectId: string,
    termId: string,
    updatedMarks: {
      learnerId: string;
      caMark: number | null;
      examMark: number | null;
      remarks?: string;
    }[]
  ): Promise<{ synced: boolean; count: number; error?: string; errorCode?: PortalErrorCode }> {
    const configError = getAssessmentPolicyError(this.assessmentConfig);
    if (configError) {
      return { synced: false, count: 0, error: configError, errorCode: 'VALIDATION_ERROR' };
    }
    try {
      updatedMarks.forEach(mark =>
        calculateFinalMark(
          mark.caMark,
          mark.examMark,
          this.assessmentConfig.caWeight,
          this.assessmentConfig.examWeight,
          this.assessmentConfig.maxCaMark,
          this.assessmentConfig.maxExamMark
        )
      );
    } catch (error) {
      return {
        synced: false,
        count: 0,
        error: error instanceof Error ? error.message : 'Invalid marks payload.',
        errorCode: 'VALIDATION_ERROR',
      };
    }

    const isOff = this.isOffline();
    const subject = this.subjects.find(s => s.id === subjectId);
    const cls = this.classes.find(c => c.id === classId);
    const term = this.terms.find(t => t.id === termId);
    const actor = this.getAuditActor();
    const batchTs = new Date().toISOString();

    const prevMaxUpdatedAt =
      this.getResults(classId, subjectId, termId)
        .map(r => r.updatedAt)
        .sort()
        .pop() || undefined;

    if (this.isModuleRemoteActive('marksAndSubmissions') && !isOff) {
      const repo = this.getRepository()!;
      try {
        const count = await repo.saveSubjectMarksRpc(classId, subjectId, termId, updatedMarks);
        // Apply locally immediately and rehydrate cleanly if available
        this.applyLocalMarksMutation(classId, subjectId, termId, updatedMarks, batchTs);
        await this.hydrateFromRemote({ force: true });
        return { synced: true, count };
      } catch (err) {
        const norm = normalizeSupabaseError(err, 'Failed to save marks remotely.');
        return { synced: false, count: 0, error: norm.message, errorCode: norm.errorCode };
      }
    }

    const savedCount = this.applyLocalMarksMutation(classId, subjectId, termId, updatedMarks, batchTs);

    if (isOff) {
      const normalizedPayload = [...updatedMarks]
        .sort((a, b) => a.learnerId.localeCompare(b.learnerId))
        .map(m => `${m.learnerId}:${m.caMark ?? ''}:${m.examMark ?? ''}:${m.remarks ?? ''}`)
        .join('|');
      const idempotencyKey = `mark_save:${classId}:${subjectId}:${termId}:${normalizedPayload}`;

      try {
        await offlineStorage.saveOfflineMark({
          id: `offmark:${classId}:${subjectId}:${termId}`,
          classId,
          subjectId,
          termId,
          updatedMarks,
          updatedAt: batchTs,
        });
      } catch {
        // Ignore IndexedDB error if unavailable
      }

      const syncItem: OfflineSyncItem = {
        id: `sync-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
        idempotencyKey,
        type: 'mark_save',
        payload: { classId, subjectId, termId, updatedMarks },
        createdAt: batchTs,
        clientUpdatedAt: batchTs,
        baseTimestamp: prevMaxUpdatedAt,
        status: 'pending',
        retries: 0,
      };
      await offlineStorage.enqueueSyncItem(syncItem);
      return { synced: false, count: savedCount };
    }

    this.logAudit(
      actor.id,
      actor.name,
      actor.role,
      'MARKS_DRAFT_SAVED',
      `Saved draft marks for ${cls?.name || classId} in ${subject?.name || subjectId} (${savedCount} records)`
    );
    return { synced: true, count: savedCount };
  }

  private applyLocalMarksMutation(
    classId: string,
    subjectId: string,
    termId: string,
    updatedMarks: {
      learnerId: string;
      caMark: number | null;
      examMark: number | null;
      remarks?: string;
    }[],
    batchTs: string
  ): number {
    const subject = this.subjects.find(s => s.id === subjectId);
    const term = this.terms.find(t => t.id === termId);
    const actor = this.getAuditActor();
    const caWeight = this.assessmentConfig.caWeight;
    const examWeight = this.assessmentConfig.examWeight;
    const maxCa = this.assessmentConfig.maxCaMark;
    const maxExam = this.assessmentConfig.maxExamMark;
    let savedCount = 0;

    for (const update of updatedMarks) {
      const existing = this.results.find(
        r =>
          r.classId === classId &&
          r.subjectId === subjectId &&
          r.termId === termId &&
          r.learnerId === update.learnerId
      );

      const learner = this.learners.find(l => l.id === update.learnerId);
      const finalMark = calculateFinalMark(
        update.caMark,
        update.examMark,
        caWeight,
        examWeight,
        maxCa,
        maxExam
      );
      const { grade } = calculateGrade(finalMark, this.gradingScale);

      if (existing) {
        if (
          existing.status === 'submitted' ||
          existing.status === 'approved' ||
          existing.status === 'published' ||
          existing.status === 'correction_requested'
        ) {
          continue;
        }
        existing.caMark = update.caMark;
        existing.examMark = update.examMark;
        existing.finalMark = finalMark;
        existing.grade = grade;
        if (update.remarks !== undefined) existing.subjectTeacherRemarks = update.remarks;
        existing.updatedAt = batchTs;
        savedCount++;
      } else if (learner) {
        const newResult: SubjectResult = {
          id: `res-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
          learnerId: learner.id,
          learnerStudentId: learner.studentId,
          learnerName: `${learner.firstName} ${learner.lastName}`,
          subjectId,
          subjectName: subject?.name || 'Subject',
          classId,
          yearId: term?.yearId || '',
          termId,
          caMark: update.caMark,
          examMark: update.examMark,
          finalMark,
          grade,
          subjectTeacherRemarks: update.remarks || '',
          teacherId: actor.id,
          status: 'draft',
          updatedAt: batchTs,
        };
        this.results.push(newResult);
        savedCount++;
      }
    }

    saveStorage(STORAGE_KEYS.RESULTS, this.results);
    return savedCount;
  }

  public async submitClassResults(
    classId: string,
    subjectId: string,
    termId: string
  ): Promise<{ success: boolean; error?: string; errorCode?: PortalErrorCode; synced?: boolean }> {
    const csEntry = this.classSubjects.find(
      cs => cs.classId === classId && cs.subjectId === subjectId && cs.termId === termId && cs.isActive
    );
    if (!csEntry) {
      return {
        success: false,
        error: 'Submission blocked: No active class-subject mapping is configured for this term.',
        errorCode: 'VALIDATION_ERROR',
      };
    }

    const existingResults = this.getResults(classId, subjectId, termId);
    const expectedLearners = this.getExpectedLearners(classId, subjectId, termId);

    if (expectedLearners.length === 0) {
      return {
        success: false,
        error: 'Submission blocked: No enrolled learners are expected for this class and subject.',
        errorCode: 'VALIDATION_ERROR',
      };
    }

    const incompleteLearners: string[] = [];
    for (const lrn of expectedLearners) {
      const res = existingResults.find(r => r.learnerId === lrn.id);
      if (!res || !this.isResultPolicyCompliant(res)) {
        incompleteLearners.push(`${lrn.firstName} ${lrn.lastName} (${lrn.studentId})`);
      }
    }

    if (incompleteLearners.length > 0) {
      return {
        success: false,
        error: `Submission blocked: Missing marks for ${incompleteLearners.length} learner(s). All required marks must be entered before submission:\n• ${incompleteLearners.slice(0, 4).join('\n• ')}${incompleteLearners.length > 4 ? `\n...and ${incompleteLearners.length - 4} more` : ''}`,
        errorCode: 'VALIDATION_ERROR',
      };
    }

    if (this.isModuleRemoteActive('marksAndSubmissions')) {
      if (this.isOffline()) {
        const now = new Date().toISOString();
        await offlineStorage.enqueueSyncItem({
          id: `sync-sub-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
          idempotencyKey: `submission:${classId}:${subjectId}:${termId}`,
          type: 'submission',
          payload: { classId, subjectId, termId },
          createdAt: now,
          clientUpdatedAt: now,
          status: 'pending',
          retries: 0,
        });
        return {
          success: true,
          synced: false,
        };
      }

      const repo = this.getRepository()!;
      try {
        await repo.submitClassResultsRpc(classId, subjectId, termId);
        await this.hydrateFromRemote({ force: true });
        return { success: true, synced: true };
      } catch (err) {
        const norm = normalizeSupabaseError(err, 'Submission blocked or failed.');
        return { success: false, error: norm.message, errorCode: norm.errorCode };
      }
    }

    existingResults.forEach(r => {
      r.status = 'submitted';
      r.updatedAt = new Date().toISOString();
    });

    const cls = this.classes.find(c => c.id === classId);
    const subj = this.subjects.find(s => s.id === subjectId);
    const term = this.terms.find(t => t.id === termId);
    const actor = this.getAuditActor();

    let submission = this.submissions.find(
      s => s.classId === classId && s.subjectId === subjectId && s.termId === termId
    );
    if (submission) {
      submission.status = 'submitted';
      submission.submittedAt = new Date().toISOString();
      submission.rejectionReason = undefined;
    } else {
      submission = {
        id: `subm-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
        classId,
        className: cls?.name || 'Class',
        subjectId,
        subjectName: subj?.name || 'Subject',
        teacherId: actor.id,
        teacherName: actor.name,
        yearId: term?.yearId || '',
        termId,
        totalLearners: expectedLearners.length,
        completedLearners: expectedLearners.length,
        status: 'submitted',
        submittedAt: new Date().toISOString(),
      };
      this.submissions.unshift(submission);
    }

    saveStorage(STORAGE_KEYS.RESULTS, this.results);
    saveStorage(STORAGE_KEYS.SUBMISSIONS, this.submissions);

    this.logAudit(
      actor.id,
      actor.name,
      actor.role,
      'RESULTS_SUBMITTED',
      `Submitted results for ${cls?.name || classId} — ${subj?.name || subjectId} to Headteacher for approval.`,
      submission.id
    );
    return { success: true, synced: false };
  }

  // --- Headteacher Approval Workflow ---
  public getSubmissions(status?: string): ClassResultSubmission[] {
    if (status) {
      return this.submissions.filter(s => s.status === status);
    }
    return [...this.submissions];
  }

  public approveSubmission(submissionId: string, comments?: string): boolean {
    if (this.currentSession && this.currentSession.role !== 'headteacher') {
      return false;
    }
    const subm = this.submissions.find(s => s.id === submissionId);
    if (!subm || subm.status !== 'submitted') return false;

    const expectedLearners = this.getExpectedLearners(subm.classId, subm.subjectId, subm.termId);
    const results = this.getResults(subm.classId, subm.subjectId, subm.termId);
    if (
      expectedLearners.length === 0 ||
      expectedLearners.some(lrn => {
        const res = results.find(r => r.learnerId === lrn.id);
        return !res || !this.isResultPolicyCompliant(res);
      })
    ) {
      return false;
    }

    const actor = this.getAuditActor();
    subm.status = 'approved';
    subm.approvedAt = new Date().toISOString();
    subm.approvedBy = actor.name;
    if (comments) subm.headteacherComments = comments;

    results.forEach(r => {
      r.status = 'approved';
      r.updatedAt = new Date().toISOString();
    });

    saveStorage(STORAGE_KEYS.SUBMISSIONS, this.submissions);
    saveStorage(STORAGE_KEYS.RESULTS, this.results);

    this.logAudit(
      actor.id,
      actor.name,
      actor.role,
      'RESULTS_APPROVED',
      `Headteacher approved results for ${subm.className} — ${subm.subjectName}. Ready for publication scheduling.${comments ? ` Note: "${comments}"` : ''}`,
      submissionId
    );
    return true;
  }

  public async approveSubmissionAsync(
    submissionId: string,
    comments?: string
  ): Promise<PortalOperationResult<ClassResultSubmission>> {
    if (this.isModuleRemoteActive('approvalsAndCorrections')) {
      if (this.isOffline()) {
        return { success: false, error: 'Submission approval requires an online connection.', errorCode: 'OFFLINE' };
      }
      const repo = this.getRepository()!;
      try {
        await repo.reviewSubmissionRpc(submissionId, true, comments);
        await this.hydrateFromRemote({ force: true });
        return {
          success: true,
          data: this.submissions.find(s => s.id === submissionId),
          synced: true,
        };
      } catch (err) {
        const norm = normalizeSupabaseError(err, 'Unable to approve submission.');
        return { success: false, error: norm.message, errorCode: norm.errorCode };
      }
    }

    const ok = this.approveSubmission(submissionId, comments);
    if (!ok) {
      return {
        success: false,
        error: 'Approval blocked: verify your Headteacher role and ensure all active learners have complete marks.',
        errorCode: 'FORBIDDEN',
      };
    }
    return { success: true, data: this.submissions.find(s => s.id === submissionId), synced: false };
  }

  public rejectSubmission(submissionId: string, reason: string): boolean {
    if (this.currentSession && this.currentSession.role !== 'headteacher') {
      return false;
    }
    const subm = this.submissions.find(s => s.id === submissionId);
    if (!subm || subm.status !== 'submitted' || !reason.trim()) return false;
    const actor = this.getAuditActor();

    subm.status = 'draft';
    subm.rejectionReason = reason;

    const results = this.getResults(subm.classId, subm.subjectId, subm.termId);
    results.forEach(r => {
      r.status = 'draft';
      r.updatedAt = new Date().toISOString();
    });

    saveStorage(STORAGE_KEYS.SUBMISSIONS, this.submissions);
    saveStorage(STORAGE_KEYS.RESULTS, this.results);

    this.logAudit(
      actor.id,
      actor.name,
      actor.role,
      'RESULTS_REJECTED',
      `Headteacher returned results for ${subm.className} — ${subm.subjectName}. Reason: "${reason}"`,
      submissionId
    );
    return true;
  }

  public async rejectSubmissionAsync(
    submissionId: string,
    reason: string
  ): Promise<PortalOperationResult<ClassResultSubmission>> {
    if (!reason.trim()) {
      return { success: false, error: 'Rejection reason is required.', errorCode: 'VALIDATION_ERROR' };
    }
    if (this.isModuleRemoteActive('approvalsAndCorrections')) {
      if (this.isOffline()) {
        return { success: false, error: 'Rejecting submissions requires an online connection.', errorCode: 'OFFLINE' };
      }
      const repo = this.getRepository()!;
      try {
        await repo.reviewSubmissionRpc(submissionId, false, reason);
        await this.hydrateFromRemote({ force: true });
        return {
          success: true,
          data: this.submissions.find(s => s.id === submissionId),
          synced: true,
        };
      } catch (err) {
        const norm = normalizeSupabaseError(err, 'Unable to reject submission.');
        return { success: false, error: norm.message, errorCode: norm.errorCode };
      }
    }

    const ok = this.rejectSubmission(submissionId, reason);
    if (!ok) {
      return {
        success: false,
        error: 'Unable to reject submission. Verify Headteacher role and submission status.',
        errorCode: 'FORBIDDEN',
      };
    }
    return { success: true, data: this.submissions.find(s => s.id === submissionId), synced: false };
  }

  // --- Publication Completeness Preview & Administrator Publication Workflow ---
  public getPublicationPreview(termId: string): PublicationPreview {
    const term = this.terms.find(t => t.id === termId);
    const termName = term?.name || 'Selected Term';
    const activeCS = this.classSubjects.filter(cs => cs.termId === termId && cs.isActive);
    const termSubs = this.submissions.filter(s => s.termId === termId);
    const pendingCorrectionsCount = this.corrections.filter(
      c => c.status === 'pending' && (!c.termId || c.termId === termId)
    ).length;

    const blockers: string[] = [];
    const items: PublicationPreviewItem[] = [];

    if (activeCS.length > 0) {
      for (const cs of activeCS) {
        const cls = this.classes.find(c => c.id === cs.classId);
        const sub = this.subjects.find(s => s.id === cs.subjectId);
        const subm = termSubs.find(s => s.classId === cs.classId && s.subjectId === cs.subjectId);
        const classLearners = this.learners.filter(l => l.classId === cs.classId && l.status === 'active');
        const expected = classLearners.filter(lrn => {
          const lse = this.learnerSubjectEnrollments.find(
            e => e.learnerId === lrn.id && e.subjectId === cs.subjectId && e.termId === termId
          );
          return lse ? lse.status === 'enrolled' : cs.isCompulsory;
        });
        const results = this.getResults(cs.classId, cs.subjectId, termId);
        const completedMarks = expected.filter(lrn => {
          const r = results.find(res => res.learnerId === lrn.id);
          return r && r.caMark !== null && r.examMark !== null;
        }).length;
        const missingMarks = Math.max(0, expected.length - completedMarks);

        items.push({
          classId: cs.classId,
          className: cls?.name || cs.classId,
          subjectId: cs.subjectId,
          subjectName: sub?.name || cs.subjectId,
          isCompulsory: cs.isCompulsory,
          submissionStatus: subm ? subm.status : 'missing',
          expectedLearners: expected.length,
          completedMarks,
          missingMarks,
        });
      }
    } else {
      for (const subm of termSubs) {
        const classLearners = this.learners.filter(l => l.classId === subm.classId && l.status === 'active');
        const results = this.getResults(subm.classId, subm.subjectId, termId);
        const completedMarks = classLearners.filter(lrn => {
          const r = results.find(res => res.learnerId === lrn.id);
          return r && r.caMark !== null && r.examMark !== null;
        }).length;
        const missingMarks = Math.max(0, classLearners.length - completedMarks);

        items.push({
          classId: subm.classId,
          className: subm.className,
          subjectId: subm.subjectId,
          subjectName: subm.subjectName,
          isCompulsory: true,
          submissionStatus: subm.status,
          expectedLearners: classLearners.length,
          completedMarks,
          missingMarks,
        });
      }
    }

    const approvedCount = items.filter(
      i => i.submissionStatus === 'approved' || i.submissionStatus === 'published'
    ).length;
    const unapprovedCount = items.length - approvedCount;
    const incompleteMarksCount = items.reduce((sum, i) => sum + i.missingMarks, 0);

    if (items.length === 0) {
      blockers.push('No class-subject curriculum batches or submissions are configured for this term.');
    }
    if (unapprovedCount > 0) {
      blockers.push(`${unapprovedCount} expected class-subject submission(s) await Headteacher approval.`);
    }
    if (pendingCorrectionsCount > 0) {
      blockers.push(`${pendingCorrectionsCount} pending mark correction request(s) remain unresolved.`);
    }
    if (incompleteMarksCount > 0) {
      blockers.push(`${incompleteMarksCount} expected learner-subject mark(s) are incomplete.`);
    }

    const expectedSnapshotCount = new Set(
      this.learners
        .filter(l => l.status === 'active' && items.some(i => i.classId === l.classId))
        .map(l => l.id)
    ).size;

    return {
      termId,
      termName,
      readyToPublish: items.length > 0 && blockers.length === 0,
      configuredClassSubjectsCount: items.length,
      approvedClassSubjectsCount: approvedCount,
      unapprovedClassSubjectsCount: unapprovedCount,
      pendingCorrectionsCount,
      incompleteMarksCount,
      expectedSnapshotCount,
      blockers,
      items,
    };
  }

  public publishTermResults(termId: string): { success: boolean; error?: string } {
    const policyError =
      getAssessmentPolicyError(this.assessmentConfig) || getGradingPolicyError(this.gradingScale);
    if (policyError) {
      return { success: false, error: `Cannot publish term results: ${policyError}` };
    }

    if (this.currentSession && this.currentSession.role !== 'admin') {
      return {
        success: false,
        error: 'Only an authenticated System Administrator may publish terminal results.',
      };
    }

    const term = this.terms.find(t => t.id === termId);
    if (!term) {
      return { success: false, error: 'Selected academic term was not found.' };
    }

    const termSubmissions = this.submissions.filter(s => s.termId === termId);
    if (termSubmissions.length === 0) {
      return {
        success: false,
        error: 'Cannot publish term results: no subject result batches have been submitted and approved.',
      };
    }

    const unapproved = termSubmissions.filter(
      s => s.status !== 'approved' && s.status !== 'published'
    );
    if (unapproved.length > 0) {
      return {
        success: false,
        error: `Cannot publish term results: ${unapproved.length} subject submission(s) have not been approved by the Headteacher.`,
      };
    }

    const expectedClassSubjects = this.classSubjects.filter(
      mapping => mapping.termId === termId && mapping.isActive
    );
    if (expectedClassSubjects.length === 0) {
      return {
        success: false,
        error: 'Cannot publish term results: no active class-subject mappings are configured.',
      };
    }

    const missingSubmissions = expectedClassSubjects.filter(mapping => {
      const submission = termSubmissions.find(
        item =>
          item.classId === mapping.classId &&
          item.subjectId === mapping.subjectId &&
          (item.status === 'approved' || item.status === 'published')
      );
      return !submission;
    });
    if (missingSubmissions.length > 0) {
      return {
        success: false,
        error: `Cannot publish term results: ${missingSubmissions.length} configured class-subject submission(s) are not approved.`,
      };
    }

    const pendingCorrections = this.corrections.filter(
      c => c.status === 'pending' && (!c.termId || c.termId === termId)
    );
    if (pendingCorrections.length > 0) {
      return {
        success: false,
        error: `Cannot publish term results: ${pendingCorrections.length} mark correction request(s) remain pending.`,
      };
    }

    for (const mapping of expectedClassSubjects) {
      const expectedLearners = this.getExpectedLearners(mapping.classId, mapping.subjectId, termId);
      const classSubResults = this.getResults(mapping.classId, mapping.subjectId, termId);
      const invalidMarksCount = expectedLearners.filter(lrn => {
        const res = classSubResults.find(r => r.learnerId === lrn.id);
        return (
          !res ||
          (res.status !== 'approved' && res.status !== 'published') ||
          !this.isResultPolicyCompliant(res)
        );
      }).length;
      if (expectedLearners.length === 0 || invalidMarksCount > 0) {
        return {
          success: false,
          error: `Cannot publish term results: ${mapping.classId} — ${mapping.subjectId} has no expected learners or ${invalidMarksCount} expected learner(s) with incomplete, inconsistent or unapproved marks.`,
        };
      }
    }

    const actor = this.getAuditActor();
    term.resultsPublished = true;
    term.publishedAt = new Date().toISOString();

    this.submissions
      .filter(s => s.termId === termId && s.status === 'approved')
      .forEach(s => {
        s.status = 'published';
        s.publishedAt = term.publishedAt;
      });

    this.results
      .filter(r => r.termId === termId && r.status === 'approved')
      .forEach(r => {
        r.status = 'published';
        r.updatedAt = new Date().toISOString();
      });

    saveStorage(STORAGE_KEYS.TERMS, this.terms);
    saveStorage(STORAGE_KEYS.SUBMISSIONS, this.submissions);
    saveStorage(STORAGE_KEYS.RESULTS, this.results);

    this.logAudit(
      actor.id,
      actor.name,
      actor.role,
      'RESULTS_PUBLISHED',
      `Administrator published official results for ${term.name}. Results are now viewable by parents and learners.`,
      termId
    );
    return { success: true };
  }

  public async publishTermResultsAsync(
    termId: string,
    amendmentReason?: string
  ): Promise<PortalOperationResult<{ snapshotCount: number }>> {
    if (this.isModuleRemoteActive('publicationAndSnapshots')) {
      if (this.isOffline()) {
        return {
          success: false,
          error: 'Publishing term results requires an online connection.',
          errorCode: 'OFFLINE',
        };
      }
      const repo = this.getRepository()!;
      try {
        const snapshotCount = await repo.publishTermResultsRpc(termId, true, amendmentReason);
        await this.hydrateFromRemote({ force: true });
        return { success: true, data: { snapshotCount }, synced: true };
      } catch (err) {
        const norm = normalizeSupabaseError(err, 'Unable to publish terminal results.');
        return { success: false, error: norm.message, errorCode: norm.errorCode };
      }
    }

    const res = this.publishTermResults(termId);
    if (!res.success) {
      return { success: false, error: res.error, errorCode: 'VALIDATION_ERROR' };
    }
    const preview = this.getPublicationPreview(termId);
    return {
      success: true,
      data: { snapshotCount: preview.expectedSnapshotCount },
      synced: false,
    };
  }

  public unpublishTermResults(termId: string): { success: boolean; error?: string } {
    if (this.currentSession && this.currentSession.role !== 'admin') {
      return {
        success: false,
        error: 'Only an authenticated System Administrator may retract published results.',
      };
    }
    const term = this.terms.find(t => t.id === termId);
    if (!term) {
      return { success: false, error: 'Selected academic term was not found.' };
    }
    const actor = this.getAuditActor();

    term.resultsPublished = false;

    this.results
      .filter(r => r.termId === termId && r.status === 'published')
      .forEach(r => {
        r.status = 'approved';
      });

    this.submissions
      .filter(s => s.termId === termId && s.status === 'published')
      .forEach(s => {
        s.status = 'approved';
      });

    saveStorage(STORAGE_KEYS.TERMS, this.terms);
    saveStorage(STORAGE_KEYS.SUBMISSIONS, this.submissions);
    saveStorage(STORAGE_KEYS.RESULTS, this.results);

    this.logAudit(
      actor.id,
      actor.name,
      actor.role,
      'RESULTS_UNPUBLISHED',
      `Administrator temporarily retracted publication for ${term.name}.`,
      termId
    );
    return { success: true };
  }

  public async unpublishTermResultsAsync(
    termId: string,
    reason?: string
  ): Promise<PortalOperationResult<void>> {
    if (this.isModuleRemoteActive('publicationAndSnapshots')) {
      if (this.isOffline()) {
        return {
          success: false,
          error: 'Retracting published results requires an online connection.',
          errorCode: 'OFFLINE',
        };
      }
      const repo = this.getRepository()!;
      try {
        await repo.publishTermResultsRpc(termId, false, reason);
        await this.hydrateFromRemote({ force: true });
        return { success: true, synced: true };
      } catch (err) {
        const norm = normalizeSupabaseError(err, 'Unable to retract published results.');
        return { success: false, error: norm.message, errorCode: norm.errorCode };
      }
    }

    const res = this.unpublishTermResults(termId);
    if (!res.success) {
      return { success: false, error: res.error, errorCode: 'FORBIDDEN' };
    }
    return { success: true, synced: false };
  }

  // --- Correction Requests Workflow ---
  public getCorrectionRequests(): CorrectionRequest[] {
    return [...this.corrections];
  }

  public requestCorrection(
    req: Omit<CorrectionRequest, 'id' | 'requestedAt' | 'status'>
  ): CorrectionRequest {
    const actor = this.getAuditActor();
    const newReq: CorrectionRequest = {
      ...req,
      id: `cor-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      requestedAt: new Date().toISOString(),
      status: 'pending',
    };
    this.corrections.unshift(newReq);

    const existingResult = this.results.find(
      r =>
        r.learnerId === req.learnerId &&
        r.subjectId === req.subjectId &&
        (!req.termId || r.termId === req.termId)
    );
    if (existingResult) {
      existingResult.status = 'correction_requested';
      existingResult.updatedAt = new Date().toISOString();
    }

    saveStorage(STORAGE_KEYS.CORRECTIONS, this.corrections);
    saveStorage(STORAGE_KEYS.RESULTS, this.results);

    this.logAudit(
      actor.id,
      actor.name,
      actor.role,
      'CORRECTION_REQUESTED',
      `Requested mark amendment for ${req.learnerName} in ${req.subjectName}: Old (${req.oldCaMark}/${req.oldExamMark}) -> New (${req.newCaMark}/${req.newExamMark}). Reason: ${req.reason}`,
      newReq.id
    );
    return newReq;
  }

  public async requestCorrectionAsync(
    req: Omit<CorrectionRequest, 'id' | 'requestedAt' | 'status'>
  ): Promise<PortalOperationResult<CorrectionRequest>> {
    if (this.isModuleRemoteActive('approvalsAndCorrections')) {
      if (this.isOffline()) {
        return {
          success: false,
          error: 'Correction requests require an active online connection.',
          errorCode: 'OFFLINE',
        };
      }

      const targetResult =
        (req.subjectResultId && this.results.find(r => r.id === req.subjectResultId)) ||
        this.results.find(
          r =>
            r.learnerId === req.learnerId &&
            r.subjectId === req.subjectId &&
            (!req.termId || r.termId === req.termId)
        );

      if (!targetResult) {
        return {
          success: false,
          error: 'Target subject result record was not found for this correction request.',
          errorCode: 'NOT_FOUND',
        };
      }

      const repo = this.getRepository()!;
      try {
        const row = await repo.requestCorrectionRpc(
          targetResult.id,
          req.newCaMark,
          req.newExamMark,
          req.reason
        );
        await this.hydrateFromRemote({ force: true });
        const hydrated = this.corrections.find(c => c.id === String(row.id));
        return {
          success: true,
          data: hydrated || {
            ...req,
            id: String(row.id),
            subjectResultId: targetResult.id,
            requestedAt: String(row.requested_at || new Date().toISOString()),
            status: 'pending',
          },
          synced: true,
        };
      } catch (err) {
        const norm = normalizeSupabaseError(err, 'Unable to submit correction request.');
        return { success: false, error: norm.message, errorCode: norm.errorCode };
      }
    }

    const created = this.requestCorrection(req);
    return { success: true, data: created, synced: false };
  }

  public authorizeCorrection(correctionId: string): boolean {
    if (this.currentSession && this.currentSession.role !== 'headteacher') {
      return false;
    }
    const corr = this.corrections.find(c => c.id === correctionId);
    if (!corr || corr.status !== 'pending') return false;
    const actor = this.getAuditActor();
    const now = new Date().toISOString();

    corr.status = 'authorized';
    corr.authorizedBy = actor.name;
    corr.authorizedAt = now;

    const result = this.results.find(
      r =>
        r.learnerId === corr.learnerId &&
        r.subjectId === corr.subjectId &&
        (!corr.termId || r.termId === corr.termId)
    );
    if (result) {
      result.caMark = corr.newCaMark;
      result.examMark = corr.newExamMark;
      const finalMark = calculateFinalMark(
        corr.newCaMark,
        corr.newExamMark,
        this.assessmentConfig.caWeight,
        this.assessmentConfig.examWeight,
        this.assessmentConfig.maxCaMark,
        this.assessmentConfig.maxExamMark
      );
      result.finalMark = finalMark;
      result.grade = calculateGrade(finalMark, this.gradingScale).grade;
      result.status = 'submitted';
      result.updatedAt = now;

      const subm = this.submissions.find(
        s =>
          s.classId === result.classId &&
          s.subjectId === result.subjectId &&
          s.termId === result.termId
      );
      if (subm) {
        subm.status = 'submitted';
        subm.approvedAt = undefined;
        subm.approvedBy = undefined;
        subm.publishedAt = undefined;
        saveStorage(STORAGE_KEYS.SUBMISSIONS, this.submissions);
      }
    }

    saveStorage(STORAGE_KEYS.CORRECTIONS, this.corrections);
    saveStorage(STORAGE_KEYS.RESULTS, this.results);

    this.logAudit(
      actor.id,
      actor.name,
      actor.role,
      'CORRECTION_AUTHORIZED',
      `Authorized mark correction for ${corr.learnerName} in ${corr.subjectName}; batch returned to submitted state for reapproval.`,
      correctionId
    );
    return true;
  }

  public async authorizeCorrectionAsync(
    correctionId: string
  ): Promise<PortalOperationResult<CorrectionRequest>> {
    if (this.isModuleRemoteActive('approvalsAndCorrections')) {
      if (this.isOffline()) {
        return {
          success: false,
          error: 'Authorizing corrections requires an online connection.',
          errorCode: 'OFFLINE',
        };
      }
      const repo = this.getRepository()!;
      try {
        await repo.authorizeCorrectionRpc(correctionId, true);
        await this.hydrateFromRemote({ force: true });
        return {
          success: true,
          data: this.corrections.find(c => c.id === correctionId),
          synced: true,
        };
      } catch (err) {
        const norm = normalizeSupabaseError(err, 'Unable to authorize correction.');
        return { success: false, error: norm.message, errorCode: norm.errorCode };
      }
    }

    const ok = this.authorizeCorrection(correctionId);
    if (!ok) {
      return {
        success: false,
        error: 'Unable to authorize correction. Verify your Headteacher session.',
        errorCode: 'FORBIDDEN',
      };
    }
    return {
      success: true,
      data: this.corrections.find(c => c.id === correctionId),
      synced: false,
    };
  }

  public rejectCorrection(correctionId: string, reason: string): boolean {
    if (this.currentSession && this.currentSession.role !== 'headteacher') {
      return false;
    }
    const corr = this.corrections.find(c => c.id === correctionId);
    if (!corr || corr.status !== 'pending') return false;
    const actor = this.getAuditActor();

    corr.status = 'rejected';
    corr.rejectionReason = reason;

    saveStorage(STORAGE_KEYS.CORRECTIONS, this.corrections);
    this.logAudit(
      actor.id,
      actor.name,
      actor.role,
      'CORRECTION_REJECTED',
      `Declined mark amendment for ${corr.learnerName}. Reason: ${reason}`,
      correctionId
    );
    return true;
  }

  public async rejectCorrectionAsync(
    correctionId: string,
    reason: string
  ): Promise<PortalOperationResult<CorrectionRequest>> {
    if (!reason.trim()) {
      return { success: false, error: 'Rejection reason is required.', errorCode: 'VALIDATION_ERROR' };
    }
    if (this.isModuleRemoteActive('approvalsAndCorrections')) {
      if (this.isOffline()) {
        return {
          success: false,
          error: 'Rejecting corrections requires an online connection.',
          errorCode: 'OFFLINE',
        };
      }
      const repo = this.getRepository()!;
      try {
        await repo.authorizeCorrectionRpc(correctionId, false, reason);
        await this.hydrateFromRemote({ force: true });
        return {
          success: true,
          data: this.corrections.find(c => c.id === correctionId),
          synced: true,
        };
      } catch (err) {
        const norm = normalizeSupabaseError(err, 'Unable to reject correction.');
        return { success: false, error: norm.message, errorCode: norm.errorCode };
      }
    }

    const ok = this.rejectCorrection(correctionId, reason);
    if (!ok) {
      return {
        success: false,
        error: 'Unable to reject correction. Verify your Headteacher session.',
        errorCode: 'FORBIDDEN',
      };
    }
    return {
      success: true,
      data: this.corrections.find(c => c.id === correctionId),
      synced: false,
    };
  }

  // --- Attendance ---
  private canManageClassAttendance(classId: string): { authorized: boolean; error?: string } {
    if (!this.currentSession) {
      return {
        authorized: false,
        error: 'Authentication required to manage learner attendance.',
      };
    }

    if (this.currentSession.role === 'admin') {
      return { authorized: true };
    }

    if (this.currentSession.role !== 'teacher') {
      return {
        authorized: false,
        error: 'Only Administrators and appointed Class Teachers can record or amend attendance.',
      };
    }

    const staffRecord = this.staff.find(s => s.id === this.currentSession?.id);
    if (staffRecord && staffRecord.status !== 'active') {
      return {
        authorized: false,
        error: 'Inactive staff accounts are not permitted to record or amend attendance.',
      };
    }

    const cls = this.classes.find(c => c.id === classId);
    const isClassTeacher =
      cls?.classTeacherId === this.currentSession.id ||
      Boolean(
        staffRecord?.assignedClasses.some(
          ac => ac.classId === classId && ac.isClassTeacher
        )
      );

    if (!isClassTeacher) {
      return {
        authorized: false,
        error: `Access denied: ${cls?.name || 'this class'} is not assigned to you as Class Teacher.`,
      };
    }

    return { authorized: true };
  }

  public getAttendanceRecord(learnerId: string, termId: string): AttendanceRecord | undefined {
    return this.attendance.find(a => a.learnerId === learnerId && a.termId === termId);
  }

  public getAttendanceRecordsForClass(classId: string, termId: string): AttendanceRecord[] {
    if (!classId || !termId) return [];
    const auth = this.canManageClassAttendance(classId);
    if (!auth.authorized) return [];

    const classLearnerIds = new Set(
      this.learners.filter(l => l.classId === classId).map(l => l.id)
    );
    return this.attendance.filter(
      a => a.termId === termId && classLearnerIds.has(a.learnerId)
    );
  }

  public async upsertAttendanceRecord(
    input: AttendanceUpsertInput
  ): Promise<AttendanceUpsertResult> {
    if (!this.currentSession) {
      return {
        success: false,
        error: 'Authentication required to record or amend attendance.',
        errorCode: 'UNAUTHENTICATED',
      };
    }

    if (this.currentSession.role !== 'admin' && this.currentSession.role !== 'teacher') {
      return {
        success: false,
        error: 'Only Administrators and appointed Class Teachers can manage attendance.',
        errorCode: 'FORBIDDEN',
      };
    }

    const learnerId = (input.learnerId || '').trim();
    const termId = (input.termId || '').trim();
    const yearId = input.yearId ? input.yearId.trim() : undefined;

    if (!learnerId || !termId) {
      return {
        success: false,
        error: 'Learner and Academic Term are required.',
        errorCode: 'VALIDATION_ERROR',
      };
    }

    const learner = this.learners.find(l => l.id === learnerId);
    if (!learner) {
      return {
        success: false,
        error: 'Selected learner was not found.',
        errorCode: 'NOT_FOUND',
      };
    }

    const auth = this.canManageClassAttendance(learner.classId);
    if (!auth.authorized) {
      return {
        success: false,
        error: auth.error,
        errorCode: 'FORBIDDEN',
      };
    }

    const term = this.terms.find(t => t.id === termId);
    if (!term) {
      return {
        success: false,
        error: 'Selected academic term was not found.',
        errorCode: 'NOT_FOUND',
      };
    }

    if (yearId) {
      const yearExists = this.years.some(y => y.id === yearId);
      if (!yearExists) {
        return {
          success: false,
          error: 'Selected academic year was not found.',
          errorCode: 'NOT_FOUND',
        };
      }
      if (term.yearId !== yearId) {
        return {
          success: false,
          error: 'Selected term does not belong to the chosen academic year.',
          errorCode: 'VALIDATION_ERROR',
        };
      }
    }

    const { daysPresent, daysAbsent } = input;
    if (
      typeof daysPresent !== 'number' ||
      !Number.isFinite(daysPresent) ||
      !Number.isInteger(daysPresent) ||
      daysPresent < 0
    ) {
      return {
        success: false,
        error: 'Days present must be a non-negative whole integer (0 or greater).',
        errorCode: 'VALIDATION_ERROR',
      };
    }

    if (
      typeof daysAbsent !== 'number' ||
      !Number.isFinite(daysAbsent) ||
      !Number.isInteger(daysAbsent) ||
      daysAbsent < 0
    ) {
      return {
        success: false,
        error: 'Days absent must be a non-negative whole integer (0 or greater).',
        errorCode: 'VALIDATION_ERROR',
      };
    }

    const existing = this.attendance.find(
      a => a.learnerId === learnerId && a.termId === termId
    );
    const baseTimestamp = existing?.updatedAt;

    if (existing && !input.allowCorrection) {
      return {
        success: false,
        error:
          'Attendance record already exists for this learner and term. Authorize a correction to amend existing figures.',
        errorCode: 'CONFLICT',
      };
    }

    const trimmedReason = input.allowCorrection ? (input.correctionReason || '').trim() : undefined;
    if (existing && input.allowCorrection && !trimmedReason) {
      return {
        success: false,
        error: 'A correction reason is required to amend an existing attendance record.',
        errorCode: 'VALIDATION_ERROR',
      };
    }

    // Online remote path via RPC
    if (this.isModuleRemoteActive('attendance') && !this.isOffline()) {
      const repo = this.getRepository()!;
      try {
        const remoteRec = await repo.upsertAttendanceRpc({
          learnerId,
          termId,
          daysPresent,
          daysAbsent,
          allowCorrection: Boolean(existing && input.allowCorrection),
          correctionReason: trimmedReason,
        });
        this.attendance = [
          ...this.attendance.filter(a => !(a.learnerId === learnerId && a.termId === termId)),
          remoteRec,
        ];
        saveStorage(STORAGE_KEYS.ATTENDANCE, this.attendance);
        return {
          success: true,
          record: remoteRec,
          synced: true,
          isCorrection: Boolean(existing),
        };
      } catch (err) {
        const norm = normalizeSupabaseError(err, 'Failed to save attendance record.');
        return { success: false, error: norm.message, errorCode: norm.errorCode };
      }
    }

    const termTotalDays = daysPresent + daysAbsent;
    const now = new Date().toISOString();
    const actor = this.getAuditActor();
    const yearName = this.years.find(y => y.id === term.yearId)?.name || '';
    const periodLabel = yearName ? `${yearName} · ${term.name}` : term.name;

    let savedRecord: AttendanceRecord;
    let isCorrection = false;

    if (existing) {
      isCorrection = true;
      const prevPresent = existing.daysPresent;
      const prevAbsent = existing.daysAbsent;
      const prevTotal = existing.termTotalDays;

      savedRecord = {
        ...existing,
        yearId: term.yearId,
        classId: learner.classId,
        daysPresent,
        daysAbsent,
        termTotalDays,
        recordedBy: actor.name,
        correctionReason: trimmedReason,
        updatedAt: now,
      };

      this.attendance = this.attendance.filter(
        a => !(a.learnerId === learnerId && a.termId === termId)
      );
      this.attendance.push(savedRecord);
      saveStorage(STORAGE_KEYS.ATTENDANCE, this.attendance);

      this.logAudit(
        actor.id,
        actor.name,
        actor.role,
        'ATTENDANCE_CORRECTED',
        `Corrected attendance for ${learner.firstName} ${learner.lastName} (${learner.studentId}) · ${periodLabel}: Present ${prevPresent}→${daysPresent}, Absent ${prevAbsent}→${daysAbsent}, Total ${prevTotal}→${termTotalDays}. Reason: ${trimmedReason}`,
        savedRecord.id
      );
    } else {
      savedRecord = {
        id: `att-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
        learnerId,
        yearId: term.yearId,
        termId,
        classId: learner.classId,
        termTotalDays,
        daysPresent,
        daysAbsent,
        recordedBy: actor.name,
        updatedAt: now,
      };

      this.attendance.push(savedRecord);
      saveStorage(STORAGE_KEYS.ATTENDANCE, this.attendance);

      this.logAudit(
        actor.id,
        actor.name,
        actor.role,
        'ATTENDANCE_RECORDED',
        `Recorded attendance for ${learner.firstName} ${learner.lastName} (${learner.studentId}) · ${periodLabel}: ${daysPresent} present, ${daysAbsent} absent (${termTotalDays} total days).`,
        savedRecord.id
      );
    }

    if (this.isOffline()) {
      await offlineStorage.enqueueSyncItem({
        id: `sync-att-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
        idempotencyKey: `att-${learnerId}-${termId}-${now}`,
        type: 'attendance_save',
        payload: {
          learnerId,
          yearId: term.yearId,
          termId,
          classId: learner.classId,
          daysPresent,
          daysAbsent,
          termTotalDays,
          allowCorrection: isCorrection,
          correctionReason: trimmedReason,
        },
        createdAt: now,
        clientUpdatedAt: now,
        baseTimestamp,
        status: 'pending',
        retries: 0,
      });
      return { success: true, record: savedRecord, synced: false, isCorrection };
    }

    return { success: true, record: savedRecord, synced: true, isCorrection };
  }

  private getExpectedLearners(classId: string, subjectId: string, termId: string): Learner[] {
    const mapping = this.classSubjects.find(
      item =>
        item.classId === classId &&
        item.subjectId === subjectId &&
        item.termId === termId &&
        item.isActive
    );
    if (!mapping) return [];

    return this.learners.filter(candidate => {
      if (candidate.classId !== classId || candidate.status !== 'active') return false;
      const enrollment = this.learnerSubjectEnrollments.find(
        item =>
          item.learnerId === candidate.id &&
          item.classId === classId &&
          item.subjectId === subjectId &&
          item.termId === termId
      );
      return enrollment ? enrollment.status === 'enrolled' : mapping.isCompulsory;
    });
  }

  private isResultPolicyCompliant(result: SubjectResult): boolean {
    if (result.caMark === null || result.examMark === null || result.finalMark === null) return false;

    try {
      const expectedFinalMark = calculateFinalMark(
        result.caMark,
        result.examMark,
        this.assessmentConfig.caWeight,
        this.assessmentConfig.examWeight,
        this.assessmentConfig.maxCaMark,
        this.assessmentConfig.maxExamMark
      );
      return (
        expectedFinalMark === result.finalMark &&
        calculateGrade(result.finalMark, this.gradingScale).grade === result.grade
      );
    } catch {
      return false;
    }
  }

  private getExpectedSubjectIds(learnerId: string, classId: string, termId: string): string[] {
    return this.classSubjects
      .filter(
        mapping =>
          mapping.classId === classId &&
          mapping.termId === termId &&
          mapping.isActive
      )
      .filter(mapping => {
        const enrollment = this.learnerSubjectEnrollments.find(
          item =>
            item.learnerId === learnerId &&
            item.classId === classId &&
            item.subjectId === mapping.subjectId &&
            item.termId === termId
        );
        return enrollment ? enrollment.status === 'enrolled' : mapping.isCompulsory;
      })
      .map(mapping => mapping.subjectId);
  }

  // --- Official Report Card Generator ---
  public generateReportCard(learnerId: string, termId: string): LearnerReportCard | null {
    // Prefer immutable published snapshot if present for learner + term
    const snap = this.snapshots.find(
      s => s.learnerId === learnerId && s.termId === termId && s.status === 'published' && s.isCurrent
    );
    if (snap && (this.currentSession?.role === 'parent' || snap.isCurrent)) {
      return snapshotToLearnerReportCard(snap, this.getLearnerById(learnerId));
    }

    const learner = this.learners.find(l => l.id === learnerId);
    if (!learner) return null;

    const term = this.terms.find(t => t.id === termId);
    if (!term) return null;

    const isPublished = term.resultsPublished;
    if (this.currentSession?.role === 'parent' && !isPublished) {
      return null;
    }

    const isParentView = this.currentSession?.role === 'parent';
    const expectedSubjectIds = new Set(
      this.getExpectedSubjectIds(learnerId, learner.classId, termId)
    );
    const subjectResults = this.results.filter(
      r =>
        r.learnerId === learnerId &&
        r.termId === termId &&
        expectedSubjectIds.has(r.subjectId) &&
        (!isPublished || r.status === 'published') &&
        (!isParentView || r.status === 'published')
    );

    if (subjectResults.length === 0) return null;

    const classLearners = this.learners.filter(
      classLearner => classLearner.classId === learner.classId && classLearner.status === 'active'
    );
    const learnerRanking = calculatePublishedClassRanks(
      classLearners.map(classLearner => ({
        learnerId: classLearner.id,
        expectedSubjectIds: this.getExpectedSubjectIds(classLearner.id, classLearner.classId, termId),
      })),
      this.results
        .filter(result => result.classId === learner.classId && result.termId === termId)
        .map(result => ({
          learnerId: result.learnerId,
          subjectId: result.subjectId,
          finalMark: result.finalMark,
          status: result.status,
        }))
    );
    const learnerPosition = learnerRanking.find(entry => entry.learnerId === learnerId);
    const learnerRank = learnerPosition?.rank ?? null;
    const isTied = learnerPosition?.tied ?? false;

    const rankSuffix = (n: number) => {
      const s = ['th', 'st', 'nd', 'rd'];
      const v = n % 100;
      return n + (s[(v - 20) % 10] || s[v] || s[0]);
    };

    const rankedLearnerCount = learnerRanking.filter(entry => entry.rank !== null).length;
    const positionSuffix = learnerRank === null
      ? '—'
      : isTied
        ? `${rankSuffix(learnerRank)} (tied)`
        : rankSuffix(learnerRank);

    const subjectsEnriched = subjectResults.map(sr => {
      const expectedSubjectLearnerIds = new Set(
        classLearners
          .filter(classLearner =>
            this.getExpectedSubjectIds(classLearner.id, classLearner.classId, termId).includes(sr.subjectId)
          )
          .map(classLearner => classLearner.id)
      );
      const allClassMarksForSubject = this.results
        .filter(
          r =>
            r.classId === learner.classId &&
            r.subjectId === sr.subjectId &&
            r.termId === termId &&
            r.status === 'published' &&
            expectedSubjectLearnerIds.has(r.learnerId) &&
            r.finalMark !== null
        )
        .sort((a, b) => (b.finalMark || 0) - (a.finalMark || 0));

      const avg =
        allClassMarksForSubject.length > 0
          ? allClassMarksForSubject.reduce((acc, c) => acc + (c.finalMark || 0), 0) /
            allClassMarksForSubject.length
          : 0;

      const subjectRanking = calculateCompetitionRanks(
        allClassMarksForSubject,
        result => result.finalMark
      );
      const subjectPosition = subjectRanking.find(entry => entry.item.learnerId === learnerId);
      const subRank = subjectPosition?.rank ?? null;

      const descriptor = getGradingPolicyError(this.gradingScale)
        ? this.gradingScale.find(tier => tier.grade === sr.grade)?.descriptor ||
          'Stored grading scale unavailable'
        : calculateGrade(sr.finalMark, this.gradingScale).descriptor;
      const subjectDef = this.subjects.find(s => s.id === sr.subjectId);

      return {
        subjectName: sr.subjectName,
        subjectCode: subjectDef?.code || 'SUB',
        caMark: sr.caMark,
        examMark: sr.examMark,
        finalMark: sr.finalMark,
        grade: sr.grade || '—',
        descriptor,
        subjectRank: subRank,
        subjectRankTied: subjectPosition?.tied ?? false,
        totalInClass: allClassMarksForSubject.length,
        classAverage:
          allClassMarksForSubject.length > 0 ? Math.round(avg * 10) / 10 : null,
        teacherRemark: sr.subjectTeacherRemarks || '',
      };
    });

    const scoredSubjects = subjectsEnriched.filter(s => s.finalMark !== null);
    const totalMarks = scoredSubjects.reduce((acc, s) => acc + (s.finalMark || 0), 0);
    const averagePercentage =
      scoredSubjects.length > 0
        ? Math.round((totalMarks / scoredSubjects.length) * 10) / 10
        : 0;

    const attendanceRec = this.getAttendanceRecord(learnerId, termId);
    const totalDays = attendanceRec?.termTotalDays ?? term.totalDays ?? 0;
    const daysPresent = attendanceRec?.daysPresent ?? 0;
    const daysAbsent = attendanceRec?.daysAbsent ?? 0;

    const savedComment = this.comments.find(
      c => c.learnerId === learnerId && c.termId === termId
    );
    const cls = this.classes.find(c => c.id === learner.classId);

    const classTeacherComment = savedComment?.classTeacherComment || '';
    const headteacherComment = savedComment?.headteacherComment || '';
    const classTeacherName = savedComment?.classTeacherName || cls?.classTeacherName || '';
    const classTeacherSignedDate = savedComment?.classTeacherSignedDate || '';
    const headteacherName = savedComment?.headteacherName || this.settings.headteacherName || '';
    const headteacherSignedDate = savedComment?.headteacherSignedDate || '';

    const currentTermIndex = this.terms.findIndex(t => t.id === termId);
    let nextTermStartDate = '';
    if (currentTermIndex >= 0 && currentTermIndex < this.terms.length - 1) {
      const nextTerm = this.terms[currentTermIndex + 1];
      if (nextTerm.startDate) {
        try {
          const d = new Date(nextTerm.startDate);
          nextTermStartDate = d.toLocaleDateString('en-GB', {
            day: 'numeric',
            month: 'long',
            year: 'numeric',
          });
        } catch {
          nextTermStartDate = nextTerm.startDate;
        }
      }
    }

    const reportStatus: 'published' | 'approved' | 'draft' = isPublished
      ? 'published'
      : subjectResults.every(sr => sr.status === 'approved' || sr.status === 'published')
      ? 'approved'
      : 'draft';

    return {
      learner,
      academicYear: this.years.find(y => y.id === term.yearId)?.name || '',
      academicTerm: term.name,
      termTotalDays: totalDays,
      daysPresent,
      daysAbsent,
      attendanceRecorded: Boolean(attendanceRec),
      subjectResults: subjectsEnriched,
      totalMarks: Math.round(totalMarks * 10) / 10,
      averagePercentage,
      classPosition: learnerRank,
      totalLearnersInClass: rankedLearnerCount,
      positionSuffix,
      classTeacherComment,
      classTeacherName,
      classTeacherSignedDate,
      headteacherComment,
      headteacherName,
      headteacherSignedDate,
      status: reportStatus,
      publishedDate: term.publishedAt || undefined,
      verificationCode: `GMA-VERIFY-${termId.slice(-4)}-${learner.studentId}`,
      nextTermStartDate: nextTermStartDate || undefined,
      assessmentConfigSnapshot: { ...this.assessmentConfig },
      gradingScaleSnapshot: [...this.gradingScale],
      policySnapshotsAvailable:
        !getAssessmentPolicyError(this.assessmentConfig) &&
        !getGradingPolicyError(this.gradingScale),
    };
  }

  // --- Offline Sync Runner ---
  public async getPendingSyncCount(): Promise<number> {
    const queue = await offlineStorage.getSyncQueue();
    return queue.filter(
      q => q.status === 'pending' || q.status === 'failed' || q.status === 'conflict'
    ).length;
  }

  public async resolveSyncConflict(
    itemId: string,
    resolution: 'keep_local' | 'discard_local'
  ): Promise<PortalOperationResult<void>> {
    const item = await offlineStorage.getSyncItemById(itemId);
    if (!item) {
      return { success: false, error: 'Sync item no longer exists in queue.', errorCode: 'NOT_FOUND' };
    }

    if (resolution === 'discard_local') {
      await offlineStorage.removeSyncItem(itemId);
      if (item.type === 'mark_save' && item.payload) {
        try {
          await offlineStorage.clearOfflineMarks([
            `offmark:${item.payload.classId}:${item.payload.subjectId}:${item.payload.termId}`,
          ]);
        } catch {
          // ignore
        }
      }
      if (this.anyRemoteModuleActive() && !this.isOffline()) {
        await this.hydrateFromRemote({ force: true });
      }
      return { success: true };
    }

    // keep_local -> rebase timestamp and re-queue for authoritative overwrite on next sync pass
    const now = new Date().toISOString();
    await offlineStorage.updateSyncItem({
      ...item,
      status: 'pending',
      baseTimestamp: now,
      clientUpdatedAt: now,
      conflictDetails: undefined,
      errorMessage: undefined,
    });
    return { success: true };
  }

  public async processSyncQueue(): Promise<{ processed: number; failed: number }> {
    if (this.isOffline()) {
      return { processed: 0, failed: 0 };
    }

    const queue = await offlineStorage.getSyncQueue();
    const pending = queue.filter(q => q.status === 'pending' || q.status === 'failed');
    let processed = 0;
    let failed = 0;
    const repo = this.getRepository();

    for (const item of pending) {
      try {
        if (item.retries >= 5) {
          item.status = 'failed';
          item.errorMessage =
            'Exceeded maximum synchronization retry limit (5 retries). Requires manual reconciliation.';
          await offlineStorage.updateSyncItem(item);
          failed++;
          continue;
        }

        item.status = 'syncing';
        await offlineStorage.updateSyncItem(item);

        const baselineTs = item.baseTimestamp || item.clientUpdatedAt;

        if (item.type === 'mark_save') {
          const { classId, subjectId, termId, updatedMarks } = item.payload;

          if (this.isModuleRemoteActive('marksAndSubmissions') && repo) {
            const remoteUpdatedAt = await repo.fetchLatestMarkUpdatedAt(classId, subjectId, termId);
            if (
              remoteUpdatedAt &&
              baselineTs &&
              new Date(remoteUpdatedAt).getTime() > new Date(baselineTs).getTime()
            ) {
              item.status = 'conflict';
              item.conflictDetails =
                'Central server marks were updated after this offline edit was drafted. Choose Keep Local or Discard Local.';
              await offlineStorage.updateSyncItem(item);
              failed++;
              continue;
            }
            await repo.saveSubjectMarksRpc(classId, subjectId, termId, updatedMarks);
          } else {
            const currentResults = this.getResults(classId, subjectId, termId);
            const hasConflict = currentResults.some(
              r =>
                item.clientUpdatedAt &&
                r.updatedAt &&
                new Date(r.updatedAt).getTime() > new Date(item.clientUpdatedAt).getTime()
            );

            if (hasConflict) {
              item.status = 'conflict';
              item.conflictDetails =
                'Central marks were modified by another session while this device was offline. Reconciliation required.';
              await offlineStorage.updateSyncItem(item);
              failed++;
              continue;
            }

            const wasSim = this.isSimulatedOffline;
            this.isSimulatedOffline = false;
            await this.saveSubjectMarks(classId, subjectId, termId, updatedMarks);
            this.isSimulatedOffline = wasSim;
          }

          try {
            await offlineStorage.clearOfflineMarks([`offmark:${classId}:${subjectId}:${termId}`]);
          } catch {
            // ignore
          }
        } else if (item.type === 'attendance_save') {
          const {
            learnerId,
            yearId,
            termId,
            daysPresent,
            daysAbsent,
            allowCorrection,
            correctionReason,
          } = item.payload || {};

          if (this.isModuleRemoteActive('attendance') && repo) {
            const remoteUpdatedAt = await repo.fetchAttendanceUpdatedAt(learnerId, termId);
            if (
              remoteUpdatedAt &&
              baselineTs &&
              new Date(remoteUpdatedAt).getTime() > new Date(baselineTs).getTime()
            ) {
              item.status = 'conflict';
              item.conflictDetails =
                'Server attendance record was modified after this offline edit. Reconciliation required.';
              await offlineStorage.updateSyncItem(item);
              failed++;
              continue;
            }
            await repo.upsertAttendanceRpc({
              learnerId,
              termId,
              daysPresent,
              daysAbsent,
              allowCorrection: Boolean(remoteUpdatedAt) || Boolean(allowCorrection),
              correctionReason:
                Boolean(remoteUpdatedAt) || Boolean(allowCorrection)
                  ? correctionReason || 'Offline synchronization replay'
                  : undefined,
            });
          } else {
            const existing = this.getAttendanceRecord(learnerId, termId);
            const hasConflict = Boolean(
              existing &&
                item.clientUpdatedAt &&
                existing.updatedAt &&
                new Date(existing.updatedAt).getTime() > new Date(item.clientUpdatedAt).getTime()
            );

            if (hasConflict) {
              item.status = 'conflict';
              item.conflictDetails =
                'Central attendance record was modified by another session while this device was offline. Reconciliation required.';
              await offlineStorage.updateSyncItem(item);
              failed++;
              continue;
            }

            const needsReplay =
              !existing ||
              existing.daysPresent !== daysPresent ||
              existing.daysAbsent !== daysAbsent ||
              (correctionReason && existing.correctionReason !== correctionReason);

            if (needsReplay) {
              const wasSim = this.isSimulatedOffline;
              this.isSimulatedOffline = false;
              const res = await this.upsertAttendanceRecord({
                learnerId,
                yearId,
                termId,
                daysPresent,
                daysAbsent,
                allowCorrection: Boolean(existing),
                correctionReason: existing
                  ? correctionReason || 'Offline synchronization replay'
                  : undefined,
              });
              this.isSimulatedOffline = wasSim;
              if (!res.success) {
                throw new Error(res.error || 'Attendance sync rejected');
              }
            }
          }
        } else if (item.type === 'comment_save') {
          const { learnerId, yearId, termId, comment, commentRole } = item.payload || {};
          if (this.isModuleRemoteActive('comments') && repo) {
            const remoteUpdatedAt = await repo.fetchTerminalCommentUpdatedAt(learnerId, termId);
            if (
              remoteUpdatedAt &&
              baselineTs &&
              new Date(remoteUpdatedAt).getTime() > new Date(baselineTs).getTime()
            ) {
              item.status = 'conflict';
              item.conflictDetails =
                'Terminal comment was updated on the server after your offline edit. Reconciliation required.';
              await offlineStorage.updateSyncItem(item);
              failed++;
              continue;
            }
            if (commentRole === 'headteacher') {
              await repo.saveHeadteacherCommentRpc(learnerId, termId, comment);
            } else {
              await repo.saveClassTeacherCommentRpc(learnerId, termId, comment);
            }
          } else {
            if (commentRole === 'headteacher') {
              this.updateHeadteacherComment(learnerId, yearId, termId, comment);
            } else {
              this.updateClassTeacherComment(learnerId, yearId, termId, comment);
            }
          }
        } else if (item.type === 'submission') {
          const { classId, subjectId, termId } = item.payload || {};
          if (this.isModuleRemoteActive('marksAndSubmissions') && repo) {
            await repo.submitClassResultsRpc(classId, subjectId, termId);
          } else {
            const res = await this.submitClassResults(classId, subjectId, termId);
            if (!res.success) {
              throw new Error(res.error || 'Submission sync rejected');
            }
          }
        } else if (item.type === 'learner_register') {
          const res = await this.addLearnerAsync(item.payload);
          if (!res.success) {
            throw new Error(res.error || 'Learner registration sync rejected');
          }
        }

        item.status = 'synced';
        await offlineStorage.removeSyncItem(item.id);
        processed++;
      } catch (err: unknown) {
        const norm = normalizeSupabaseError(err, 'Sync failed');
        item.status = 'failed';
        item.retries = (item.retries || 0) + 1;
        item.errorMessage = norm.message;
        await offlineStorage.updateSyncItem(item);
        failed++;
      }
    }

    if (processed > 0 && this.anyRemoteModuleActive()) {
      await this.hydrateFromRemote({ force: true });
    }

    return { processed, failed };
  }

  // --- Backend Readiness Boundary ---
  public getBackendReadiness(): PortalBackendReadiness {
    return getPortalBackendReadiness(this.remoteModules);
  }
}

function getInitialRemoteModules(): Partial<RemoteModuleFlags> {
  if (import.meta.env.VITE_GMA_ENABLE_LOCAL_SUPABASE_WORKFLOWS !== 'true') {
    return {};
  }

  if (!isSupabaseConfigured) {
    throw new Error(
      'Local Supabase workflows require valid VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY values.'
    );
  }

  const hostname = new URL(import.meta.env.VITE_SUPABASE_URL).hostname.toLowerCase();
  if (!['localhost', '127.0.0.1', '::1', '[::1]'].includes(hostname)) {
    throw new Error(
      'VITE_GMA_ENABLE_LOCAL_SUPABASE_WORKFLOWS can only be enabled for a loopback Supabase URL.'
    );
  }

  return {
    schoolConfig: true,
    learners: true,
    staffHydration: true,
    marksAndSubmissions: true,
    approvalsAndCorrections: true,
    comments: true,
    attendance: true,
    publicationAndSnapshots: true,
  };
}

// Keep production/default behavior local until a loopback-only development opt-in is set.
export const portalService = new PortalService({
  remoteModules: getInitialRemoteModules(),
});
