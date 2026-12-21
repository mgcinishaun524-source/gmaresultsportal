import { describe, expect, it } from 'bun:test';

import {
  calculateCompetitionRanks,
  calculateFinalMark,
  calculateGrade,
  calculatePublishedClassRanks,
  getAssessmentPolicyError,
  getGradingPolicyError,
} from '../src/utils/academicCalculations';
import { DEFAULT_ASSESSMENT_CONFIG, DEFAULT_GRADING_SCALE } from '../src/services/api/portalDefaults';

describe('approved academic calculation policy', () => {
  it('applies the approved 30/70 weighting with universal 100-mark maxima', () => {
    expect(calculateFinalMark(80, 90)).toBe(87);
    expect(calculateFinalMark(100, 0)).toBe(30);
    expect(calculateFinalMark(0, 100)).toBe(70);
    expect(calculateFinalMark(100, 100)).toBe(100);
    expect(getAssessmentPolicyError(DEFAULT_ASSESSMENT_CONFIG)).toBeNull();
  });

  it('keeps missing components unassessed and rejects invalid marks or policy overrides', () => {
    expect(calculateFinalMark(null, null)).toBeNull();
    expect(calculateFinalMark(40, null)).toBeNull();
    expect(calculateFinalMark(null, 60)).toBeNull();
    for (const invalidMark of [-0.1, 100.1, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => calculateFinalMark(invalidMark, 60)).toThrow();
      expect(() => calculateFinalMark(60, invalidMark)).toThrow();
    }
    expect(() => calculateFinalMark(50, 50, 40, 60, 100, 100)).toThrow();
    expect(() => calculateFinalMark(50, 50, 30, 70, 50, 100)).toThrow();
    expect(getAssessmentPolicyError({ ...DEFAULT_ASSESSMENT_CONFIG, caWeight: 40 })).not.toBeNull();
  });

  it('applies every approved inclusive grade boundary', () => {
    const expected = [
      [100, 'A*'],
      [85, 'A*'],
      [84, 'A'],
      [75, 'A'],
      [74, 'B'],
      [65, 'B'],
      [64, 'C'],
      [50, 'C'],
      [49, 'D'],
      [40, 'D'],
      [39, 'U'],
      [0, 'U'],
    ] as const;

    for (const [mark, grade] of expected) {
      expect(calculateGrade(mark).grade).toBe(grade);
    }
    expect(calculateGrade(84.5).grade).toBe('A*');
    expect(calculateGrade(null)).toEqual({ grade: '-', descriptor: 'Unassessed' });
    expect(() => calculateGrade(-1)).toThrow();
    expect(() => calculateGrade(101)).toThrow();
    expect(getGradingPolicyError(DEFAULT_GRADING_SCALE)).toBeNull();
    expect(getGradingPolicyError(DEFAULT_GRADING_SCALE.map(tier =>
      tier.grade === 'A' ? { ...tier, minMark: 74 } : tier
    ))).not.toBeNull();
  });

  it('uses competition ranking for ties, gaps, and unassessed results', () => {
    const ranked = calculateCompetitionRanks(
      [
        { id: 'a', score: 90 },
        { id: 'b', score: 90 },
        { id: 'c', score: 80 },
        { id: 'd', score: null },
      ],
      item => item.score
    );

    expect(ranked.map(entry => entry.rank)).toEqual([1, 1, 3, null]);
    expect(ranked[0].tied).toBe(true);
    expect(ranked[2].tied).toBe(false);
  });

  it('ranks complete published class averages only, using mean percentages and competition ties', () => {
    const ranks = calculatePublishedClassRanks(
      [
        { learnerId: 'a', expectedSubjectIds: ['math', 'science'] },
        { learnerId: 'b', expectedSubjectIds: ['math', 'science'] },
        { learnerId: 'c', expectedSubjectIds: ['math', 'science'] },
        { learnerId: 'd', expectedSubjectIds: ['math', 'science'] },
      ],
      [
        { learnerId: 'a', subjectId: 'math', finalMark: 90, status: 'published' },
        { learnerId: 'a', subjectId: 'science', finalMark: 70, status: 'published' },
        { learnerId: 'b', subjectId: 'math', finalMark: 80, status: 'published' },
        { learnerId: 'b', subjectId: 'science', finalMark: 80, status: 'published' },
        { learnerId: 'c', subjectId: 'math', finalMark: 75, status: 'published' },
        { learnerId: 'c', subjectId: 'science', finalMark: 75, status: 'published' },
        { learnerId: 'd', subjectId: 'math', finalMark: 100, status: 'published' },
        { learnerId: 'd', subjectId: 'science', finalMark: 100, status: 'approved' },
      ]
    );

    expect(ranks.map(({ learnerId, meanPercentage, rank, tied }) => ({
      learnerId,
      meanPercentage,
      rank,
      tied,
    }))).toEqual([
      { learnerId: 'a', meanPercentage: 80, rank: 1, tied: true },
      { learnerId: 'b', meanPercentage: 80, rank: 1, tied: true },
      { learnerId: 'c', meanPercentage: 75, rank: 3, tied: false },
      { learnerId: 'd', meanPercentage: null, rank: null, tied: false },
    ]);
  });

  it('excludes missing, duplicate, and unpublished expected subject marks from ranking', () => {
    const result = calculatePublishedClassRanks(
      [
        { learnerId: 'missing', expectedSubjectIds: ['math', 'science'] },
        { learnerId: 'duplicate', expectedSubjectIds: ['math'] },
        { learnerId: 'unpublished', expectedSubjectIds: ['math'] },
      ],
      [
        { learnerId: 'missing', subjectId: 'math', finalMark: 95, status: 'published' },
        { learnerId: 'duplicate', subjectId: 'math', finalMark: 90, status: 'published' },
        { learnerId: 'duplicate', subjectId: 'math', finalMark: 90, status: 'published' },
        { learnerId: 'unpublished', subjectId: 'math', finalMark: 100, status: 'approved' },
      ]
    );

    expect(result.every(learner => learner.rank === null && learner.meanPercentage === null)).toBe(true);
  });
});
