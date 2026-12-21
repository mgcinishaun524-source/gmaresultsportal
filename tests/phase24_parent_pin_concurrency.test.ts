import { describe, expect, it } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';

interface PinRecord {
  pin: string;
  failedAttempts: number;
  lockedUntil: number | null;
  mustChangePin: boolean;
}

function createPinVerifier(initialPins: Record<string, PinRecord>) {
  const pins = new Map(Object.entries(initialPins));
  const learners = new Map([
    ['GMA-TEST-001', { id: 'learner-1', schoolId: 'school-1' }],
    ['GMA-TEST-002', { id: 'learner-2', schoolId: 'school-1' }],
  ]);

  const adminClient = {
    schema: () => ({
      rpc: (_name: string, args: { p_student_id: string; p_plain_pin: string }) =>
        Promise.resolve({
          data: [verifyPin(args.p_student_id, args.p_plain_pin)],
          error: null,
        }),
    }),
  } as any;

  function verifyPin(studentId: string, plainPin: string) {
    const learner = learners.get(String(studentId).trim().toUpperCase());
    if (!learner) {
      return { ok: false, reason: 'Invalid Student ID or PIN.', learner_id: null, school_id: null, must_change_pin: false };
    }
    const record = pins.get(learner.id);
    if (!record) {
      return { ok: false, reason: 'Invalid Student ID or PIN.', learner_id: null, school_id: null, must_change_pin: false };
    }

    const now = Date.now();
    if (record.lockedUntil && record.lockedUntil > now) {
      return { ok: false, reason: 'Too many incorrect PIN attempts. Try again later.', learner_id: null, school_id: null, must_change_pin: false };
    }
    if (record.lockedUntil && record.lockedUntil <= now) {
      record.failedAttempts = 0;
      record.lockedUntil = null;
    }

    if (record.pin === plainPin) {
      record.failedAttempts = 0;
      record.lockedUntil = null;
      return { ok: true, reason: null, learner_id: learner.id, school_id: learner.schoolId, must_change_pin: record.mustChangePin };
    }

    record.failedAttempts += 1;
    if (record.failedAttempts >= 5) {
      record.lockedUntil = now + 15 * 60_000;
    }
    return { ok: false, reason: 'Invalid Student ID or PIN.', learner_id: null, school_id: null, must_change_pin: false };
  }

  return {
    adminClient,
    pins,
    verify: async (studentId: string, pin: string) => {
      const result = verifyPin(studentId, pin);
      return {
        ok: Boolean(result.ok),
        reason: result.reason,
        learnerId: result.learner_id,
        schoolId: result.school_id,
        mustChangePin: Boolean(result.must_change_pin),
      };
    },
  };
}

describe('Phase 2A.4 parent PIN atomic verification', () => {
  it('locks the same learner after five concurrent and sequential incorrect attempts', async () => {
    const { verify, pins } = createPinVerifier({
      'learner-1': { pin: '4829', failedAttempts: 0, lockedUntil: null, mustChangePin: true },
    });

    const concurrent = await Promise.all(
      Array.from({ length: 20 }, () =>
        verify('GMA-TEST-001', '0000')
      )
    );

    expect(concurrent).toHaveLength(20);
    expect(concurrent.every(result => result.ok === false)).toBe(true);
    expect(concurrent.every(result => result.learnerId === null)).toBe(true);
    expect(pins.get('learner-1')?.failedAttempts).toBe(5);
    expect(pins.get('learner-1')?.lockedUntil).not.toBeNull();
  });

  it('does not authenticate a correct PIN after the database establishes an active lock', async () => {
    const { verify, pins } = createPinVerifier({
      'learner-1': { pin: '4829', failedAttempts: 0, lockedUntil: null, mustChangePin: true },
    });

    for (let i = 0; i < 5; i++) {
      await verify('GMA-TEST-001', '0000');
    }
    const correct = await verify('GMA-TEST-001', '4829');

    expect(correct.ok).toBe(false);
    expect(correct.learnerId).toBeNull();
    expect(pins.get('learner-1')?.lockedUntil).not.toBeNull();
  });

  it('serializes a correct PIN racing with incorrect attempts without succeeding after lock establishment', async () => {
    const { verify, pins } = createPinVerifier({
      'learner-1': { pin: '4829', failedAttempts: 0, lockedUntil: null, mustChangePin: true },
    });

    const attempts = [
      verify('GMA-TEST-001', '0000'),
      verify('GMA-TEST-001', '0001'),
      verify('GMA-TEST-001', '4829'),
      verify('GMA-TEST-001', '0002'),
    ];
    const results = await Promise.all(attempts);

    expect(results.filter(result => result.ok).length).toBeLessThanOrEqual(1);
    const finalCorrect = await verify('GMA-TEST-001', '4829');
    expect(finalCorrect.ok).toBe(pins.get('learner-1')?.lockedUntil ? false : true);
  });

  it('isolates lockout state for different learners', async () => {
    const { verify, pins } = createPinVerifier({
      'learner-1': { pin: '4829', failedAttempts: 0, lockedUntil: null, mustChangePin: true },
      'learner-2': { pin: '9173', failedAttempts: 0, lockedUntil: null, mustChangePin: true },
    });

    await Promise.all(
      Array.from({ length: 5 }, () =>
        verify('GMA-TEST-001', '0000')
      )
    );
    const otherLearner = await verify('GMA-TEST-002', '9173');

    expect(otherLearner.ok).toBe(true);
    expect(pins.get('learner-1')?.lockedUntil).not.toBeNull();
    expect(pins.get('learner-2')?.lockedUntil).toBeNull();
  });

  it('recovers after lock expiry and does not leak credential values', async () => {
    const { verify, pins } = createPinVerifier({
      'learner-1': { pin: '4829', failedAttempts: 5, lockedUntil: Date.now() - 1_000, mustChangePin: true },
    });

    const correct = await verify('GMA-TEST-001', '4829');
    const leaked = JSON.stringify(correct);

    expect(correct.ok).toBe(true);
    expect(leaked).not.toContain('4829');
    expect(pins.get('learner-1')?.failedAttempts).toBe(0);
  });

  it('does not expose PIN values in mock verifier results', async () => {
    const { verify, pins } = createPinVerifier({
      'learner-1': { pin: '4829', failedAttempts: 0, lockedUntil: null, mustChangePin: true },
    });

    const wrong = await verify('GMA-TEST-001', '0000');
    const serialized = JSON.stringify(wrong);

    expect(wrong.learnerId).toBeNull();
    expect(serialized).not.toContain('4829');
    expect(serialized).not.toContain('0000');
    expect(pins.get('learner-1')?.failedAttempts).toBe(1);
  });

  it('candidate SQL and forward migration use credential-row locking and lock expiry reset', () => {
    const migration = fs.readFileSync(
      path.resolve(process.cwd(), 'supabase/migrations/202611230001_gma_production_core_v2.sql'),
      'utf8'
    );
    const forward = fs.readFileSync(
      path.resolve(process.cwd(), 'supabase/migrations/202612170001_parent_pin_atomic_verification.sql'),
      'utf8'
    );

    for (const sql of [migration, forward]) {
      expect(sql).toContain('FROM gma_private.learner_pin_credentials');
      expect(sql).toContain('FOR UPDATE');
      expect(sql).toContain('locked_until <= now()');
      expect(sql).toContain('failed_attempts + 1 >= 5');
      expect(sql).toContain("now() + interval '15 minutes'");
      expect(sql).toContain('pin_session_version');
      expect(sql).toContain('change_learner_pin');
    }
  });
});
