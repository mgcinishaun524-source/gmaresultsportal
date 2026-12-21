/**
 * Growing Minds Academy — Deterministic Academic Calculation Helpers
 * Pure calculation utilities for Continuous Assessment + Examination weighting and grading scales.
 */

import { GradingScaleTier } from '../types';
import { DEFAULT_GRADING_SCALE } from '../services/api/portalDefaults';

export const APPROVED_ASSESSMENT_CONFIG = {
  caWeight: 30,
  examWeight: 70,
  maxCaMark: 100,
  maxExamMark: 100,
  passMark: 50,
} as const;

const APPROVED_GRADE_BOUNDS: Record<string, [number, number]> = {
  'A*': [85, 100],
  A: [75, 84],
  B: [65, 74],
  C: [50, 64],
  D: [40, 49],
  U: [0, 39],
};

export function getAssessmentPolicyError(config: {
  caWeight: number;
  examWeight: number;
  maxCaMark: number;
  maxExamMark: number;
  passMark: number;
}): string | null {
  if (
    config.caWeight !== APPROVED_ASSESSMENT_CONFIG.caWeight ||
    config.examWeight !== APPROVED_ASSESSMENT_CONFIG.examWeight ||
    config.maxCaMark !== APPROVED_ASSESSMENT_CONFIG.maxCaMark ||
    config.maxExamMark !== APPROVED_ASSESSMENT_CONFIG.maxExamMark ||
    config.passMark !== APPROVED_ASSESSMENT_CONFIG.passMark
  ) {
    return 'Assessment policy is fixed at CA 30%, Examination 70%, universal maxima 100, and pass mark 50%.';
  }
  return null;
}

export function getGradingPolicyError(scale: GradingScaleTier[]): string | null {
  if (scale.length !== Object.keys(APPROVED_GRADE_BOUNDS).length) {
    return 'The approved grading scale must contain exactly A*, A, B, C, D and U.';
  }

  const grades = new Set<string>();
  for (const tier of scale) {
    const bounds = APPROVED_GRADE_BOUNDS[tier.grade];
    if (!bounds || grades.has(tier.grade) || tier.minMark !== bounds[0] || tier.maxMark !== bounds[1]) {
      return `Grade ${tier.grade} does not match the approved grading boundaries.`;
    }
    grades.add(tier.grade);
  }
  return null;
}

/**
 * Resolve grade symbol and descriptor from an active grading scale.
 */
export function calculateGrade(
  mark: number | null,
  gradingScale: GradingScaleTier[] = DEFAULT_GRADING_SCALE
): { grade: string; descriptor: string } {
  if (mark === null) {
    return { grade: '-', descriptor: 'Unassessed' };
  }
  if (!Number.isFinite(mark) || mark < 0 || mark > 100) {
    throw new Error('Final mark must be a finite value between 0 and 100.');
  }
  const gradingPolicyError = getGradingPolicyError(gradingScale);
  if (gradingPolicyError) throw new Error(gradingPolicyError);

  const roundedMark = roundHalfAwayFromZero(mark);
  const sortedTiers = [...gradingScale].sort((a, b) => b.minMark - a.minMark);

  for (const tier of sortedTiers) {
    if (roundedMark >= tier.minMark && roundedMark <= tier.maxMark) {
      return { grade: tier.grade, descriptor: tier.descriptor };
    }
  }

  return { grade: '-', descriptor: 'Ungraded' };
}

/**
 * Compute weighted final mark from Continuous Assessment and Examination scores.
 */
export function calculateFinalMark(
  ca: number | null,
  exam: number | null,
  caWeight = 30,
  examWeight = 70,
  maxCaMark = 100,
  maxExamMark = 100
): number | null {
  if (
    caWeight !== APPROVED_ASSESSMENT_CONFIG.caWeight ||
    examWeight !== APPROVED_ASSESSMENT_CONFIG.examWeight ||
    maxCaMark !== APPROVED_ASSESSMENT_CONFIG.maxCaMark ||
    maxExamMark !== APPROVED_ASSESSMENT_CONFIG.maxExamMark
  ) {
    throw new Error('Assessment policy is fixed at CA 30%, Examination 70%, and universal maxima 100.');
  }

  if (ca !== null && (!Number.isFinite(ca) || ca < 0 || ca > maxCaMark)) {
    throw new Error(`CA mark must be between 0 and ${maxCaMark}.`);
  }
  if (exam !== null && (!Number.isFinite(exam) || exam < 0 || exam > maxExamMark)) {
    throw new Error(`Exam mark must be between 0 and ${maxExamMark}.`);
  }

  // Submission requires both components. A missing component remains explicitly unassessed
  // rather than being replaced by a guessed score.
  if (ca === null && exam === null) return null;
  if (ca === null || exam === null) return null;

  const calculated =
    (ca / maxCaMark) * 100 * (caWeight / 100) +
    (exam / maxExamMark) * 100 * (examWeight / 100);
  return roundHalfAwayFromZero(calculated * 10) / 10;
}

export interface PublishedMarkForRanking {
  learnerId: string;
  subjectId: string;
  finalMark: number | null;
  status: string;
}

export function calculatePublishedClassRanks(
  learners: Array<{ learnerId: string; expectedSubjectIds: string[] }>,
  results: PublishedMarkForRanking[]
): Array<{
  learnerId: string;
  meanPercentage: number | null;
  rank: number | null;
  tied: boolean;
}> {
  const learnerScores = learners.map(learner => {
    const expectedSubjectIds = [...new Set(learner.expectedSubjectIds)];
    const marks = expectedSubjectIds.map(subjectId => {
      const matches = results.filter(
        result =>
          result.learnerId === learner.learnerId &&
          result.subjectId === subjectId &&
          result.status === 'published'
      );
      if (matches.length !== 1) return null;
      const mark = matches[0].finalMark;
      if (mark === null || !Number.isFinite(mark) || mark < 0 || mark > 100) return null;
      return Math.round(mark * 10);
    });

    const scoredMarks = marks.filter((mark): mark is number => mark !== null);
    const complete =
      expectedSubjectIds.length > 0 && scoredMarks.length === expectedSubjectIds.length;
    const meanPercentage = complete
      ? (scoredMarks.reduce((total, mark) => total + mark, 0) / scoredMarks.length) / 10
      : null;
    return { learnerId: learner.learnerId, meanPercentage };
  });

  return calculateCompetitionRanks(learnerScores, learner => learner.meanPercentage).map(
    entry => ({
      learnerId: entry.item.learnerId,
      meanPercentage: entry.item.meanPercentage,
      rank: entry.rank,
      tied: entry.tied,
    })
  );
}

function roundHalfAwayFromZero(value: number): number {
  if (!Number.isFinite(value)) return value;
  return value < 0
    ? -Math.floor(Math.abs(value) + 0.5)
    : Math.floor(value + 0.5);
}

export function calculateCompetitionRanks<T>(
  items: T[],
  getScore: (item: T) => number | null
): Array<{ item: T; rank: number | null; tied: boolean }> {
  const sorted = [...items].sort((a, b) => {
    const aScore = getScore(a);
    const bScore = getScore(b);
    if (aScore === null && bScore === null) return 0;
    if (aScore === null) return 1;
    if (bScore === null) return -1;
    return bScore - aScore;
  });

  let previousScore: number | null = null;
  let previousRank = 0;
  return sorted.map((item, index) => {
    const score = getScore(item);
    if (score === null) return { item, rank: null, tied: false };
    const rank = score === previousScore ? previousRank : index + 1;
    const tied =
      sorted.filter(other => getScore(other) === score).length > 1;
    previousScore = score;
    previousRank = rank;
    return { item, rank, tied };
  });
}
