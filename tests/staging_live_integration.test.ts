/**
 * Growing Minds Academy Results Portal — Live Staging Integration Test Suite
 *
 * Opt-in executable test suite targeting a dedicated STAGING Supabase project.
 * When `STAGING_SUPABASE_URL` and `STAGING_SUPABASE_ANON_KEY` are unset, all live
 * suites skip gracefully so local unit/contract `bun test` runs remain fast and safe.
 *
 * Required env vars for full staging run:
 *   STAGING_SUPABASE_URL=https://<staging-ref>.supabase.co
 *   STAGING_SUPABASE_ANON_KEY=<staging-anon-key>
 *   STAGING_ADMIN_USERNAME=gma.century
 *   STAGING_ADMIN_PASSWORD=<12+ char admin password>
 *   STAGING_BOOTSTRAP_SECRET=<bootstrap secret if fresh staging DB>
 *   STAGING_RUN_DESTRUCTIVE=true   # Required to create synthetic staging records & test workflows
 *   STAGING_TEST_ORIGIN=http://localhost:3000
 */

import { describe, it, expect, beforeAll } from 'bun:test';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { RemoteModuleFlags } from '../src/types';

// Minimal Node/Bun localStorage + navigator polyfills if invoked standalone
if (typeof (globalThis as Record<string, unknown>).localStorage === 'undefined') {
  const store = new Map<string, string>();
  (globalThis as Record<string, unknown>).localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => store.set(k, String(v)),
    removeItem: (k: string) => store.delete(k),
    clear: () => store.clear(),
    key: (i: number) => Array.from(store.keys())[i] ?? null,
    get length() {
      return store.size;
    },
  };
}
if (typeof (globalThis as Record<string, unknown>).navigator === 'undefined') {
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: { onLine: true },
  });
}

const STAGING_URL = process.env.STAGING_SUPABASE_URL?.trim() || '';
const STAGING_ANON_KEY = process.env.STAGING_SUPABASE_ANON_KEY?.trim() || '';
const STAGING_BOOTSTRAP_SECRET = process.env.STAGING_BOOTSTRAP_SECRET?.trim() || '';
const STAGING_ADMIN_USERNAME = process.env.STAGING_ADMIN_USERNAME?.trim().toLowerCase() || 'gma.century';
const STAGING_ADMIN_PASSWORD = process.env.STAGING_ADMIN_PASSWORD?.trim() || '';
const STAGING_RUN_DESTRUCTIVE = process.env.STAGING_RUN_DESTRUCTIVE === 'true';
const STAGING_ORIGIN = process.env.STAGING_TEST_ORIGIN?.trim() || 'http://localhost:3000';

const HAS_STAGING_ENV = Boolean(STAGING_URL && STAGING_ANON_KEY);
const CAN_RUN_WORKFLOWS = HAS_STAGING_ENV && STAGING_RUN_DESTRUCTIVE && Boolean(STAGING_ADMIN_PASSWORD);

const ALL_REMOTE_MODULES: RemoteModuleFlags = {
  schoolConfig: true,
  learners: true,
  staffHydration: true,
  marksAndSubmissions: true,
  approvalsAndCorrections: true,
  comments: true,
  attendance: true,
  publicationAndSnapshots: true,
};

function makeStagingClient(origin = STAGING_ORIGIN): SupabaseClient {
  return createClient(STAGING_URL, STAGING_ANON_KEY, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
    global: {
      headers: {
        Origin: origin,
      },
    },
  });
}

describe('Staging Live Integration Suite (Opt-In via STAGING_SUPABASE_* env vars)', () => {
  if (!HAS_STAGING_ENV) {
    it('skips live staging checks gracefully when STAGING_SUPABASE_URL / STAGING_SUPABASE_ANON_KEY are unset', () => {
      expect(HAS_STAGING_ENV).toBe(false);
    });
    return;
  }

  let PortalServiceClass: typeof import('../src/services/api/portalService').PortalService;
  const runSuffix = Date.now().toString(36).slice(-5);

  beforeAll(async () => {
    const mod = await import('../src/services/api/portalService');
    PortalServiceClass = mod.PortalService;
  });

  it('1. Security Boundary: CORS allowlist, anon table isolation, and gma_private HTTP denial', async () => {
    // CORS preflight with untrusted origin must omit Access-Control-Allow-Origin
    const evilPreflight = await fetch(`${STAGING_URL}/functions/v1/staff-login`, {
      method: 'OPTIONS',
      headers: {
        Origin: 'https://untrusted-attacker.example',
        'Access-Control-Request-Method': 'POST',
      },
    });
    expect(evilPreflight.headers.get('access-control-allow-origin')).toBeNull();

    // CORS preflight with configured staging origin returns exact origin
    const allowedPreflight = await fetch(`${STAGING_URL}/functions/v1/staff-login`, {
      method: 'OPTIONS',
      headers: {
        Origin: STAGING_ORIGIN,
        'Access-Control-Request-Method': 'POST',
      },
    });
    expect(allowedPreflight.status).toBe(204);
    expect(allowedPreflight.headers.get('access-control-allow-origin')).toBe(STAGING_ORIGIN);

    // Anonymous browser client must read 0 rows from sensitive tables and cannot write
    const anonClient = makeStagingClient();
    const anonLearners = await anonClient.from('learners').select('id').limit(5);
    expect(anonLearners.error === null ? anonLearners.data?.length || 0 : 0).toBe(0);

    const anonAuditInsert = await anonClient.from('audit_logs').insert({
      school_id: '00000000-0000-0000-0000-000000000000',
      actor_name: 'Anon Spoof',
      actor_role: 'admin',
      action: 'SPOOF',
      details: 'Must fail',
    });
    expect(anonAuditInsert.error).not.toBeNull();

    // Direct REST access to gma_private schema with anon key must fail cleanly
    const privateSchemaProbe = await fetch(`${STAGING_URL}/rest/v1/system_bootstrap_state?select=*`, {
      method: 'GET',
      headers: {
        apikey: STAGING_ANON_KEY,
        Authorization: `Bearer ${STAGING_ANON_KEY}`,
        'Accept-Profile': 'gma_private',
      },
    });
    expect(privateSchemaProbe.ok).toBe(false);

    // Bootstrap GET endpoint responds cleanly without exposing secrets
    const bootstrapGet = await fetch(`${STAGING_URL}/functions/v1/bootstrap-first-admin`, {
      method: 'GET',
      headers: {
        apikey: STAGING_ANON_KEY,
        Origin: STAGING_ORIGIN,
      },
    });
    expect(bootstrapGet.status).toBe(200);
    const bootstrapBody = await bootstrapGet.json();
    expect(typeof bootstrapBody.bootstrapped).toBe('boolean');
  });

  if (!CAN_RUN_WORKFLOWS) {
    it('skips destructive staging E2E workflow tests unless STAGING_RUN_DESTRUCTIVE=true and STAGING_ADMIN_PASSWORD are set', () => {
      expect(CAN_RUN_WORKFLOWS).toBe(false);
    });
    return;
  }

  it('2. Full Staging E2E: Admin -> Teacher -> Headteacher -> Publish -> Fresh-Device Parent -> Security Boundaries', async () => {
    localStorage.clear();
    const client = makeStagingClient();
    const adminService = new PortalServiceClass({
      supabaseClient: client,
      remoteModules: ALL_REMOTE_MODULES,
    });

    // Optional fresh staging bootstrap if DB is uninitialized and secret is supplied
    const bootStatus = await adminService.getBootstrapStatus();
    if (!bootStatus.bootstrapped && STAGING_BOOTSTRAP_SECRET) {
      const bootRes = await adminService.bootstrapFirstAdmin({
        setupToken: STAGING_BOOTSTRAP_SECRET,
        fullName: 'Staging System Administrator',
        username: STAGING_ADMIN_USERNAME,
        password: STAGING_ADMIN_PASSWORD,
        contactEmail: 'admin.staging@growingminds.example',
      });
      expect(bootRes.success).toBe(true);
    }

    // Admin login
    const adminLogin = await adminService.loginStaff(STAGING_ADMIN_USERNAME, STAGING_ADMIN_PASSWORD);
    expect(adminLogin.success).toBe(true);
    expect(adminLogin.staff?.role).toBe('admin');

    // Create staging Year, Term, Classes, Subject
    const yearName = `STG-${runSuffix}`;
    const yearRes = await adminService.addAcademicYearAsync({
      name: yearName,
      isCurrent: true,
      startDate: '2026-01-12',
      endDate: '2026-12-04',
    });
    expect(yearRes.success).toBe(true);
    const yearId = yearRes.data!.id;

    const termRes = await adminService.addAcademicTermAsync({
      yearId,
      name: `Staging Term ${runSuffix}`,
      isCurrent: true,
      totalDays: 60,
      startDate: '2026-01-12',
      endDate: '2026-04-04',
      resultsPublished: false,
    });
    expect(termRes.success).toBe(true);
    const termId = termRes.data!.id;

    const clsARes = await adminService.addClassAsync({
      name: `Stg 6A ${runSuffix}`,
      gradeLevel: 'Grade 6',
      section: 'Primary',
      classTeacherId: '',
      classTeacherName: '',
    });
    expect(clsARes.success).toBe(true);
    const classAId = clsARes.data!.id;

    const clsBRes = await adminService.addClassAsync({
      name: `Stg 6B ${runSuffix}`,
      gradeLevel: 'Grade 6',
      section: 'Primary',
      classTeacherId: '',
      classTeacherName: '',
    });
    expect(clsBRes.success).toBe(true);
    const classBId = clsBRes.data!.id;

    const subRes = await adminService.addSubjectAsync({
      code: `STG-${runSuffix}`.toUpperCase(),
      name: `Staging Mathematics ${runSuffix}`,
      category: 'Core',
      section: 'Primary',
      gradesApplicable: ['Grade 6'],
      isCore: true,
    });
    expect(subRes.success).toBe(true);
    const subjectId = subRes.data!.id;

    const mapRes = await adminService.setClassSubjectsAsync(classAId, termId, [
      { subjectId, isCompulsory: true },
    ]);
    expect(mapRes.success).toBe(true);

    // Provision Teacher & Headteacher via admin-manage-staff Edge Function
    const teacherUsername = `stg.t.${runSuffix}`.toLowerCase();
    const teacherPassword = `StgTeacher!${runSuffix}#2026`;
    const headUsername = `stg.h.${runSuffix}`.toLowerCase();
    const headPassword = `StgHead!${runSuffix}#2026`;

    const provTeacher = await adminService.provisionStaffAccountRemote({
      fullName: `Staging Teacher ${runSuffix}`,
      staffId: `STG-T-${runSuffix}`.toUpperCase(),
      username: teacherUsername,
      password: teacherPassword,
      role: 'teacher',
      phone: '0970001111',
      assignedClasses: [{ classId: classAId, subjectIds: [subjectId], isClassTeacher: true }],
    });
    expect(provTeacher.success).toBe(true);

    const provHead = await adminService.provisionStaffAccountRemote({
      fullName: `Staging Headteacher ${runSuffix}`,
      staffId: `STG-H-${runSuffix}`.toUpperCase(),
      username: headUsername,
      password: headPassword,
      role: 'headteacher',
      phone: '0970002222',
      assignedClasses: [],
    });
    expect(provHead.success).toBe(true);

    // Enroll Learner A (Class A) and Learner B (Class B) & reset Learner A PIN
    const studentAId = `GMA-STG-${runSuffix}-1`.toUpperCase();
    const learnerARes = await adminService.addLearnerAsync({
      studentId: studentAId,
      firstName: 'Chanda',
      lastName: `Pilot${runSuffix}`,
      gender: 'F',
      dob: '2014-05-10',
      classId: classAId,
      className: `Stg 6A ${runSuffix}`,
      gradeLevel: 'Grade 6',
      parentName: 'Parent Chanda',
      parentPhone: '0971111111',
    });
    expect(learnerARes.success).toBe(true);
    const learnerAId = learnerARes.data!.id;

    const learnerBRes = await adminService.addLearnerAsync({
      studentId: `GMA-STG-${runSuffix}-2`.toUpperCase(),
      firstName: 'Lombe',
      lastName: `Pilot${runSuffix}`,
      gender: 'M',
      dob: '2014-06-12',
      classId: classBId,
      className: `Stg 6B ${runSuffix}`,
      gradeLevel: 'Grade 6',
      parentName: 'Parent Lombe',
      parentPhone: '0972222222',
    });
    expect(learnerBRes.success).toBe(true);
    const learnerBId = learnerBRes.data!.id;

    const pinResetRes = await adminService.resetLearnerPinRemote(learnerAId);
    expect(pinResetRes.success).toBe(true);
    expect(pinResetRes.temporaryPin).toMatch(/^\d{4}$/);
    const tempPin = pinResetRes.temporaryPin!;
    adminService.logout();

    // TEACHER FLOW (with fresh client/service)
    localStorage.clear();
    const teacherClient = makeStagingClient();
    const teacherService = new PortalServiceClass({
      supabaseClient: teacherClient,
      remoteModules: ALL_REMOTE_MODULES,
    });
    const tLogin = await teacherService.loginStaff(teacherUsername, teacherPassword);
    expect(tLogin.success).toBe(true);
    expect(tLogin.requiresPasswordChange).toBe(true);

    // Rotate temporary teacher password
    const rotatedTeacherPw = `StgTeacherRotated!${runSuffix}#2026`;
    const pwChange = await teacherService.changeStaffPasswordRemote(teacherPassword, rotatedTeacherPw);
    expect(pwChange.success).toBe(true);

    // Verify Teacher cannot directly INSERT into workflow tables or write unassigned Class B
    const directResultDml = await teacherClient.from('subject_results').insert({
      learner_id: learnerAId,
      class_id: classAId,
      subject_id: subjectId,
      academic_term_id: termId,
    });
    expect(directResultDml.error).not.toBeNull();

    const unassignedMarks = await teacherService.saveSubjectMarks(classBId, subjectId, termId, [
      { learnerId: learnerBId, caMark: 55, examMark: 60 },
    ]);
    expect(unassignedMarks.synced).toBe(false);

    // Save draft marks + submit + attendance + comment for Class A
    const saveMarks = await teacherService.saveSubjectMarks(classAId, subjectId, termId, [
      { learnerId: learnerAId, caMark: 76, examMark: 84, teacherRemark: 'Solid improvement' },
    ]);
    expect(saveMarks.synced).toBe(true);

    const submitRes = await teacherService.submitClassResults(classAId, subjectId, termId);
    expect(submitRes.success).toBe(true);

    // Teacher CANNOT publish results
    expect((await teacherService.publishTermResultsAsync(termId)).success).toBe(false);

    const attRes = await teacherService.upsertAttendanceRecord({
      learnerId: learnerAId,
      yearId,
      termId,
      daysPresent: 57,
      daysAbsent: 3,
    });
    expect(attRes.success).toBe(true);

    const ctComment = await teacherService.saveClassTeacherCommentAsync(
      learnerAId,
      termId,
      'Diligent and punctual throughout the term.'
    );
    expect(ctComment.success).toBe(true);

    // Request correction on submitted result
    const sr = teacherService.getResults(classAId, subjectId, termId)[0];
    const corrReq = await teacherService.requestCorrectionAsync({
      subjectResultId: sr.id,
      learnerId: learnerAId,
      learnerName: 'Chanda',
      studentId: studentAId,
      subjectId,
      subjectName: `Staging Mathematics ${runSuffix}`,
      classId: classAId,
      className: `Stg 6A ${runSuffix}`,
      termId,
      oldCaMark: 76,
      oldExamMark: 84,
      newCaMark: 80,
      newExamMark: 88,
      reason: 'Staging transcription verification adjustment',
      requestedBy: teacherUsername,
    });
    expect(corrReq.success).toBe(true);
    const correctionId = corrReq.data!.id;
    const submissionId = teacherService.getSubmissions().find(
      s => s.classId === classAId && s.subjectId === subjectId && s.termId === termId
    )!.id;
    teacherService.logout();

    // HEADTEACHER FLOW
    localStorage.clear();
    const headClient = makeStagingClient();
    const headService = new PortalServiceClass({
      supabaseClient: headClient,
      remoteModules: ALL_REMOTE_MODULES,
    });
    const hLogin = await headService.loginStaff(headUsername, headPassword);
    expect(hLogin.success).toBe(true);

    // Authorize correction -> verify batch reverts/stays submitted & authorize succeeds
    const authCorr = await headService.authorizeCorrectionAsync(correctionId);
    expect(authCorr.success).toBe(true);

    const approveRes = await headService.approveSubmissionAsync(submissionId, 'Moderated and verified');
    expect(approveRes.success).toBe(true);

    const htComment = await headService.saveHeadteacherCommentAsync(
      learnerAId,
      termId,
      'Commendable academic discipline.'
    );
    expect(htComment.success).toBe(true);

    // Headteacher CANNOT publish term results or directly toggle academic_terms.results_published
    expect((await headService.publishTermResultsAsync(termId)).success).toBe(false);
    const directTermPub = await headClient
      .from('academic_terms')
      .update({ results_published: true })
      .eq('id', termId);
    expect(directTermPub.error).not.toBeNull();
    headService.logout();

    // ADMIN PUBLISHES TERM RESULTS
    localStorage.clear();
    const adminPubClient = makeStagingClient();
    const adminPubService = new PortalServiceClass({
      supabaseClient: adminPubClient,
      remoteModules: ALL_REMOTE_MODULES,
    });
    expect((await adminPubService.loginStaff(STAGING_ADMIN_USERNAME, STAGING_ADMIN_PASSWORD)).success).toBe(true);
    const pubRes = await adminPubService.publishTermResultsAsync(termId, 'Staging release');
    expect(pubRes.success).toBe(true);
    adminPubService.logout();

    // FRESH-DEVICE PARENT FLOW (default frozen remoteModules=false!)
    localStorage.clear();
    const parentClient = makeStagingClient();
    const parentService = new PortalServiceClass({
      supabaseClient: parentClient,
    });
    const parentLogin = await parentService.loginParent(studentAId, tempPin);
    expect(parentLogin.success).toBe(true);
    expect(parentLogin.mustChangePin).toBe(true);

    // Rotate parent PIN
    const newParentPin = '6391';
    const pinRotate = await parentService.changePin(learnerAId, tempPin, newParentPin);
    expect(pinRotate.success).toBe(true);

    // Hydrate published archive cleanly on fresh device & verify report card
    const archiveRes = await parentService.hydrateParentPublishedArchive();
    expect(archiveRes.success).toBe(true);
    expect(parentService.getAcademicTerms().some(t => t.id === termId && t.resultsPublished)).toBe(true);

    const reportRes = await parentService.getPublishedReportCardAsync(learnerAId, termId);
    expect(reportRes.success).toBe(true);
    expect(reportRes.data?.source).toBe('remote_snapshot');
    expect(reportRes.data?.reportCard?.verificationCode).toContain('GMA-SNAP-');
    expect(reportRes.data?.reportCard?.daysPresent).toBe(57);

    // Cross-learner isolation check
    const crossRes = await parentService.getPublishedReportCardAsync(learnerBId, termId);
    expect(crossRes.success).toBe(false);
    expect(crossRes.errorCode).toBe('FORBIDDEN');

    // Rate-limit lockout verification using 6 failed PIN logins on staged learner
    for (let i = 0; i < 5; i++) {
      const badLogin = await parentService.loginParent(studentAId, '0000');
      expect(badLogin.success).toBe(false);
    }
    const lockedLogin = await parentService.loginParent(studentAId, newParentPin);
    expect(lockedLogin.success).toBe(false);
    expect(lockedLogin.error?.toLowerCase()).toMatch(/too many|locked|try again/);
  });
});
