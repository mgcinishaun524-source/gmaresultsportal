/**
 * Growing Minds Academy Results Portal — Type Definitions
 * Complete type contracts for learners, staff, results workflow, configurations,
 * report snapshots, offline synchronization, and audit trails.
 */

export type UserRole = 'parent' | 'teacher' | 'headteacher' | 'admin';

export type SchoolSectionCode = 'ECD' | 'Primary' | 'Secondary';

export interface UserSession {
  id: string;
  name: string;
  username?: string;
  email?: string;
  role: UserRole;
  schoolId?: string;
  studentId?: string; // For parent/learner session
  learnerName?: string;
  assignedClassIds?: string[];
  assignedSubjectIds?: string[];
  avatarUrl?: string;
  mustChangePassword?: boolean;
  mustChangePin?: boolean;
  tokenExpiresAt?: string;
}

export interface SchoolSectionEntity {
  id: string;
  schoolId?: string;
  code: SchoolSectionCode;
  name: string;
  sortOrder: number;
}

export interface SchoolGrade {
  id: string;
  schoolId?: string;
  sectionId: string;
  name: string;
  sortOrder: number;
}

export interface Learner {
  id: string;
  schoolId?: string;
  studentId: string; // e.g. "GMA-2026-001"
  firstName: string;
  lastName: string;
  gender: 'M' | 'F';
  dob: string;
  classId: string;
  className: string;
  gradeLevel: string; // e.g. "Form 3", "Grade 7"
  parentName: string;
  parentPhone: string;
  parentEmail?: string;
  status: 'active' | 'transferred' | 'graduated';
  enrollmentYear: number;
}

export interface LearnerEnrollmentHistory {
  id: string;
  schoolId?: string;
  learnerId: string;
  academicYearId: string;
  classId: string;
  isCurrent: boolean;
  enrolledAt: string;
  endedAt?: string;
}

export interface StaffMember {
  id: string;
  schoolId?: string;
  staffId: string;
  username?: string;
  authUserId?: string;
  fullName: string;
  email: string;
  role: 'teacher' | 'headteacher' | 'admin';
  assignedClasses: {
    classId: string;
    className: string;
    subjectIds: string[];
    isClassTeacher?: boolean;
  }[];
  phone: string;
  status: 'active' | 'inactive';
  mustChangePassword?: boolean;
  lastLoginAt?: string;
}

export interface AcademicYear {
  id: string;
  schoolId?: string;
  name: string; // "2026"
  isCurrent: boolean;
  startDate: string;
  endDate: string;
}

export interface AcademicTerm {
  id: string;
  schoolId?: string;
  yearId: string;
  name: string; // "Term 1", "Term 2", "Term 3"
  isCurrent: boolean;
  totalDays: number;
  startDate: string;
  endDate: string;
  resultsPublished: boolean;
  publishedAt?: string;
  publishedByStaffId?: string;
}

export interface SchoolClass {
  id: string;
  schoolId?: string;
  sectionId?: string;
  gradeId?: string;
  name: string; // "Form 3 Blue", "Form 4 Gold"
  gradeLevel: string; // "Form 3"
  section: SchoolSectionCode | string; // V2.1 expects 'ECD' | 'Primary' | 'Secondary'
  classTeacherId: string;
  classTeacherName: string;
  learnerCount: number;
  capacity?: number;
}

export interface Subject {
  id: string;
  schoolId?: string;
  code: string; // "MATH-01", "ENG-01"
  name: string; // "Mathematics", "English Language"
  category: 'Core' | 'Sciences' | 'Humanities' | 'Languages' | 'Practical';
  section?: SchoolSectionCode | 'All';
  gradesApplicable: string[]; // ["Form 1", "Form 2", "Form 3", "Form 4"]
  isCore?: boolean;
}

export interface GradingScaleTier {
  id?: string;
  yearId?: string | null;
  termId?: string | null;
  grade: string; // "A*", "A", "B", "C", "D", "U"
  minMark: number; // 75
  maxMark: number; // 100
  gpaPoint: number; // 1.0 (or ZIMSEC points 1, 2, 3...)
  descriptor: string; // "Distinction", "Merit", "Credit", "Pass", "Ungraded"
  sortOrder?: number;
}

export interface AssessmentConfig {
  id?: string;
  yearId?: string | null;
  termId?: string | null;
  caWeight: number; // e.g. 30 (%)
  examWeight: number; // e.g. 70 (%)
  maxCaMark: number; // e.g. 100 or 50
  maxExamMark: number; // e.g. 100
  passMark: number; // e.g. 50 (%)
}

export type ResultStatus = 'draft' | 'submitted' | 'approved' | 'published' | 'correction_requested';

export interface SubjectResult {
  id: string;
  learnerId: string;
  learnerStudentId: string;
  learnerName: string;
  subjectId: string;
  subjectName: string;
  classId: string;
  yearId: string;
  termId: string;
  caMark: number | null; // Raw or percentage
  examMark: number | null;
  finalMark: number | null; // Automatically calculated
  grade: string | null;
  positionInSubject?: number;
  subjectTeacherRemarks: string;
  teacherId: string;
  status: ResultStatus;
  updatedAt: string;
}

export interface ClassResultSubmission {
  id: string;
  classId: string;
  className: string;
  subjectId: string;
  subjectName: string;
  teacherId: string;
  teacherName: string;
  yearId: string;
  termId: string;
  totalLearners: number;
  completedLearners: number;
  status: ResultStatus | 'rejected';
  submittedAt?: string;
  approvedAt?: string;
  approvedBy?: string;
  headteacherComments?: string;
  rejectionReason?: string;
  publishedAt?: string;
}

export interface AttendanceRecord {
  id: string;
  learnerId: string;
  yearId?: string;
  termId: string;
  classId?: string;
  termTotalDays: number;
  daysPresent: number;
  daysAbsent: number;
  recordedBy?: string;
  correctionReason?: string;
  updatedAt: string;
}

export interface ReportCardSubjectItem {
  subjectName: string;
  subjectCode: string;
  caMark: number | null;
  examMark: number | null;
  finalMark: number | null;
  grade: string;
  descriptor: string;
  subjectRank?: number | null;
  subjectRankTied?: boolean;
  totalInClass?: number | null;
  classAverage?: number | null;
  teacherRemark: string;
}

export interface LearnerReportCard {
  learner: Learner;
  academicYear: string;
  academicTerm: string;
  termTotalDays: number;
  daysPresent: number;
  daysAbsent: number;
  attendanceRecorded?: boolean;
  subjectResults: ReportCardSubjectItem[];
  totalMarks: number;
  averagePercentage: number;
  classPosition: number | null;
  totalLearnersInClass: number;
  positionSuffix: string; // "1st", "2nd", "3rd", or "—"
  classTeacherComment: string;
  classTeacherName: string;
  classTeacherSignedDate: string;
  headteacherComment: string;
  headteacherName: string;
  headteacherSignedDate: string;
  status: 'published' | 'draft' | 'approved';
  publishedDate?: string;
  verificationCode: string;
  nextTermStartDate?: string;
  assessmentConfigSnapshot?: AssessmentConfig;
  gradingScaleSnapshot?: GradingScaleTier[];
  policySnapshotsAvailable?: boolean;
  publicationVersion?: number;
  isHistoricalSnapshot?: boolean;
}

export interface TerminalComment {
  id: string;
  learnerId: string;
  yearId: string;
  termId: string;
  classTeacherComment?: string;
  classTeacherName?: string;
  classTeacherSignedDate?: string;
  headteacherComment?: string;
  headteacherName?: string;
  headteacherSignedDate?: string;
  updatedAt: string;
}

export interface CorrectionRequest {
  id: string;
  subjectResultId?: string;
  learnerId: string;
  learnerName: string;
  studentId: string;
  subjectId: string;
  subjectName: string;
  classId: string;
  className: string;
  termId?: string;
  oldCaMark: number | null;
  oldExamMark: number | null;
  newCaMark: number;
  newExamMark: number;
  reason: string;
  requestedBy: string;
  requestedAt: string;
  status: 'pending' | 'authorized' | 'rejected';
  authorizedBy?: string;
  authorizedAt?: string;
  rejectionReason?: string;
}

export interface AuditLogEntry {
  id: string;
  timestamp: string;
  userId: string;
  userName: string;
  userRole: UserRole | 'system';
  action: string;
  details: string;
  targetId?: string;
  ipAddress?: string;
}

export type OfflineSyncItemType =
  | 'mark_save'
  | 'submission'
  | 'comment_save'
  | 'attendance_save'
  | 'learner_register';

export interface OfflineSyncItem {
  id: string;
  idempotencyKey?: string;
  type: OfflineSyncItemType;
  payload: any;
  createdAt: string;
  clientUpdatedAt?: string;
  baseTimestamp?: string;
  status: 'pending' | 'syncing' | 'synced' | 'failed' | 'conflict';
  retries: number;
  errorMessage?: string;
  conflictDetails?: string;
}

export interface SchoolSettings {
  schoolId?: string;
  schoolName: string;
  schoolMotto: string;
  schoolAddress: string;
  schoolPhone: string;
  schoolEmail: string;
  schoolWebsite: string;
  headteacherName: string;
  headteacherTitle?: string;
  officialRegNumber: string;
  examCentreNumber: string;
}

export interface ClassSubjectMapping {
  id: string;
  schoolId?: string;
  classId: string;
  subjectId: string;
  yearId: string;
  termId: string;
  isCompulsory: boolean;
  isActive: boolean;
}

export interface LearnerSubjectEnrollment {
  id: string;
  schoolId?: string;
  learnerId: string;
  classId: string;
  subjectId: string;
  yearId: string;
  termId: string;
  isCompulsory: boolean;
  status: 'enrolled' | 'exempt' | 'dropped';
}

export type ApprovingAuthorityEntry =
  | string
  | {
      subjectId: string;
      subjectName: string;
      approvedBy: string;
      approvedAt: string;
    };

export interface ReportCardSnapshot {
  id: string;
  schoolId: string;
  learnerId: string;
  yearId: string;
  termId: string;
  classId: string;
  publicationVersion: number;
  isCurrent: boolean;
  status: 'published' | 'superseded' | 'retracted';
  studentIdSnapshot: string;
  learnerFullName: string;
  genderSnapshot: 'M' | 'F';
  classNameSnapshot: string;
  gradeLevelSnapshot: string;
  academicYearName: string;
  academicTermName: string;
  assessmentConfigSnapshot: AssessmentConfig;
  gradingScaleSnapshot: GradingScaleTier[];
  policySnapshotsAvailable?: boolean;
  subjectResultsSnapshot: ReportCardSubjectItem[];
  expectedSubjectCount: number;
  completedSubjectCount: number;
  isComplete: boolean;
  totalMarks: number;
  averagePercentage: number;
  classPosition: number | null;
  totalLearnersInClass: number;
  positionSuffix: string;
  attendanceRecorded: boolean;
  daysPresent: number;
  daysAbsent: number;
  termTotalDays: number;
  classTeacherComment: string;
  classTeacherName: string;
  classTeacherSignedDate?: string;
  headteacherComment: string;
  headteacherName: string;
  headteacherSignedDate?: string;
  verificationCode: string;
  publishedAt: string;
  publishedByStaffId: string;
  publishedByName: string;
  approvingAuthorities: ApprovingAuthorityEntry[];
  supersededAt?: string;
  amendmentReason?: string;
}

export interface ParentSessionTokenClaims {
  learnerId: string;
  schoolId: string;
  studentId: string;
  iat: number;
  exp: number;
}

export interface PublicationPreviewItem {
  classId: string;
  className: string;
  subjectId: string;
  subjectName: string;
  isCompulsory: boolean;
  submissionStatus: ResultStatus | 'missing' | 'rejected';
  expectedLearners: number;
  completedMarks: number;
  missingMarks: number;
}

export interface PublicationPreview {
  termId: string;
  termName: string;
  readyToPublish: boolean;
  configuredClassSubjectsCount: number;
  approvedClassSubjectsCount: number;
  unapprovedClassSubjectsCount: number;
  pendingCorrectionsCount: number;
  incompleteMarksCount: number;
  expectedSnapshotCount: number;
  blockers: string[];
  items: PublicationPreviewItem[];
}

export interface RemoteModuleFlags {
  schoolConfig: boolean;
  learners: boolean;
  staffHydration: boolean;
  marksAndSubmissions: boolean;
  approvalsAndCorrections: boolean;
  comments: boolean;
  attendance: boolean;
  publicationAndSnapshots: boolean;
}

export type PortalErrorCode =
  | 'UNAUTHENTICATED'
  | 'FORBIDDEN'
  | 'SESSION_EXPIRED'
  | 'OFFLINE'
  | 'VALIDATION_ERROR'
  | 'CONFLICT'
  | 'NOT_FOUND'
  | 'RATE_LIMITED'
  | 'REMOTE_ERROR';

export interface PortalOperationResult<T = void> {
  success: boolean;
  data?: T;
  synced?: boolean;
  error?: string;
  errorCode?: PortalErrorCode;
}
