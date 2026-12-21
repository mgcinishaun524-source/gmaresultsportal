/**
 * Growing Minds Academy Results Portal
 * Root Application Component with Multi-Workspace Routing & Global State
 */

import React from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { PortalProvider } from './context/PortalContext';

// Layouts
import { ParentLayout } from './layouts/ParentLayout';
import { TeacherLayout } from './layouts/TeacherLayout';
import { HeadteacherLayout } from './layouts/HeadteacherLayout';
import { AdminLayout } from './layouts/AdminLayout';

// Public Pages
import { LandingPage } from './pages/public/LandingPage';

// Parent Portal Pages
import { ParentDashboard } from './pages/parent/ParentDashboard';
import { ReportCardView } from './pages/parent/ReportCardView';
import { SubjectPerformance } from './pages/parent/SubjectPerformance';
import { ResultsHistory } from './pages/parent/ResultsHistory';
import { ChangePinPage } from './pages/parent/ChangePinPage';

// Teacher Workspace Pages
import { TeacherDashboard } from './pages/teacher/TeacherDashboard';
import { BulkMarksEntryPage } from './pages/teacher/BulkMarksEntryPage';
import { AssignedClassesPage } from './pages/teacher/AssignedClassesPage';
import { SubmissionsPage } from './pages/teacher/SubmissionsPage';
import { CorrectionRequestsPage } from './pages/teacher/CorrectionRequestsPage';
import { ClassCommentsPage } from './pages/teacher/ClassCommentsPage';
import { OfflineManagerPage } from './pages/teacher/OfflineManagerPage';

// Headteacher Workspace Pages
import { HeadteacherDashboard } from './pages/headteacher/HeadteacherDashboard';
import { ApprovalsQueuePage } from './pages/headteacher/ApprovalsQueuePage';
import { AcademicResultsReviewPage } from './pages/headteacher/AcademicResultsReviewPage';
import { HeadteacherCommentsPage } from './pages/headteacher/HeadteacherCommentsPage';
import { CorrectionAuthorisationsPage } from './pages/headteacher/CorrectionAuthorisationsPage';
import { ApprovalHistoryPage } from './pages/headteacher/ApprovalHistoryPage';

// Administrator Workspace Pages
import { AdminDashboard } from './pages/admin/AdminDashboard';
import { PublicationManagerPage } from './pages/admin/PublicationManagerPage';
import { LearnerManagementPage } from './pages/admin/LearnerManagementPage';
import { StaffManagementPage } from './pages/admin/StaffManagementPage';
import { ClassesManagementPage } from './pages/admin/ClassesManagementPage';
import { AssessmentConfigPage } from './pages/admin/AssessmentConfigPage';
import { GradingScalesPage } from './pages/admin/GradingScalesPage';
import { PinManagementPage } from './pages/admin/PinManagementPage';
import { DataTransferPage } from './pages/admin/DataTransferPage';
import { AuditLogsPage } from './pages/admin/AuditLogsPage';
import { SchoolSettingsPage } from './pages/admin/SchoolSettingsPage';
import { AttendanceManagementPage } from './pages/common/AttendanceManagementPage';
import { RoleGuard } from './components/common/RoleGuard';

export default function App() {
  return (
    <PortalProvider>
      <BrowserRouter>
        <Routes>
          {/* Public & Authentication Entry */}
          <Route path="/" element={<LandingPage />} />
          <Route path="/login" element={<LandingPage />} />

          {/* 1. Parent & Learner Portal */}
          <Route element={<RoleGuard allowedRoles={['parent', 'admin']} />}>
            <Route path="/parent" element={<ParentLayout />}>
              <Route index element={<ParentDashboard />} />
              <Route path="report-card" element={<ReportCardView />} />
              <Route path="subjects" element={<SubjectPerformance />} />
              <Route path="history" element={<ResultsHistory />} />
              <Route path="change-pin" element={<ChangePinPage />} />
            </Route>
          </Route>

          {/* 2. Teacher Workspace */}
          <Route element={<RoleGuard allowedRoles={['teacher', 'admin']} />}>
            <Route path="/teacher" element={<TeacherLayout />}>
              <Route index element={<TeacherDashboard />} />
              <Route path="marks" element={<BulkMarksEntryPage />} />
              <Route path="classes" element={<AssignedClassesPage />} />
              <Route path="submissions" element={<SubmissionsPage />} />
              <Route path="corrections" element={<CorrectionRequestsPage />} />
              <Route path="comments" element={<ClassCommentsPage />} />
              <Route path="attendance" element={<AttendanceManagementPage />} />
              <Route path="offline" element={<OfflineManagerPage />} />
            </Route>
          </Route>

          {/* 3. Headteacher Workspace */}
          <Route element={<RoleGuard allowedRoles={['headteacher', 'admin']} />}>
            <Route path="/headteacher" element={<HeadteacherLayout />}>
              <Route index element={<HeadteacherDashboard />} />
              <Route path="approvals" element={<ApprovalsQueuePage />} />
              <Route path="results" element={<AcademicResultsReviewPage />} />
              <Route path="comments" element={<HeadteacherCommentsPage />} />
              <Route path="corrections" element={<CorrectionAuthorisationsPage />} />
              <Route path="history" element={<ApprovalHistoryPage />} />
            </Route>
          </Route>

          {/* 4. Administrator Workspace */}
          <Route element={<RoleGuard allowedRoles={['admin']} />}>
            <Route path="/admin" element={<AdminLayout />}>
              <Route index element={<AdminDashboard />} />
              <Route path="publication" element={<PublicationManagerPage />} />
              <Route path="learners" element={<LearnerManagementPage />} />
              <Route path="staff" element={<StaffManagementPage />} />
              <Route path="classes" element={<ClassesManagementPage />} />
              <Route path="assessment-config" element={<AssessmentConfigPage />} />
              <Route path="grading-scales" element={<GradingScalesPage />} />
              <Route path="pins" element={<PinManagementPage />} />
              <Route path="data-transfer" element={<DataTransferPage />} />
              <Route path="attendance" element={<AttendanceManagementPage />} />
              <Route path="audit-logs" element={<AuditLogsPage />} />
              <Route path="settings" element={<SchoolSettingsPage />} />
            </Route>
          </Route>

          {/* Catch-all fallback */}
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </PortalProvider>
  );
}
