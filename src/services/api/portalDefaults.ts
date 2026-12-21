/**
 * Growing Minds Academy — Empty / Structural Configuration Defaults
 * Contains NO demo learners, staff, classes, subjects, terms, marks, or audit history.
 */

import { AssessmentConfig, GradingScaleTier, SchoolSettings } from '../../types';

export const EMPTY_SCHOOL_SETTINGS: SchoolSettings = {
  schoolName: 'Growing Minds Academy',
  schoolMotto: '',
  schoolAddress: '',
  schoolPhone: '',
  schoolEmail: '',
  schoolWebsite: '',
  headteacherName: '',
  officialRegNumber: '',
  examCentreNumber: '',
};

export const DEFAULT_ASSESSMENT_CONFIG: AssessmentConfig = {
  caWeight: 30,
  examWeight: 70,
  maxCaMark: 100,
  maxExamMark: 100,
  passMark: 50,
};

export const DEFAULT_GRADING_SCALE: GradingScaleTier[] = [
  { grade: 'A*', minMark: 85, maxMark: 100, gpaPoint: 1, descriptor: 'Distinction — Exceptional Mastery' },
  { grade: 'A', minMark: 75, maxMark: 84, gpaPoint: 1, descriptor: 'Distinction — Excellent Standard' },
  { grade: 'B', minMark: 65, maxMark: 74, gpaPoint: 2, descriptor: 'Merit — Above Average Competence' },
  { grade: 'C', minMark: 50, maxMark: 64, gpaPoint: 3, descriptor: 'Credit — Satisfactory Pass' },
  { grade: 'D', minMark: 40, maxMark: 49, gpaPoint: 4, descriptor: 'Pass — Needs Targeted Remediation' },
  { grade: 'U', minMark: 0, maxMark: 39, gpaPoint: 5, descriptor: 'Ungraded — Significant Support Required' },
];
