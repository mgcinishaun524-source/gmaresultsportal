import { buildCorsHeaders, jsonResponse } from '../_shared/cors.ts';
import {
  checkRateLimit,
  checkRateLimits,
  clearRateLimit,
  changeLearnerPinWithTimeout,
  consumeRateLimit,
  extractClientIp,
  getSupabaseClients,
  sha256Hex,
  signParentSessionToken,
  validateParentSessionCurrent,
  verifyLearnerPinWithTimeout,
  verifyParentSessionToken,
  type SupabaseClientDeps,
} from '../_shared/supabaseAdmin.ts';

function extractParentSessionToken(req: Request): string {
  const custom = req.headers.get('x-gma-parent-token')?.trim();
  if (custom) return custom;

  const authHeader = req.headers.get('authorization') || '';
  if (authHeader.startsWith('Bearer ')) {
    return authHeader.slice(7).trim();
  }
  return '';
}

export async function handleRequest(req: Request, deps?: SupabaseClientDeps): Promise<Response> {
  const cors = buildCorsHeaders(req);
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: cors.allowed ? 204 : 403, headers: cors.headers });
  }
  if (!cors.allowed) {
    return jsonResponse({ success: false, error: 'Origin not permitted.' }, 403, cors.headers);
  }
  if (req.method !== 'POST') {
    return jsonResponse({ success: false, error: 'Method not allowed.' }, 405, cors.headers);
  }

  let adminClient;
  let anonClient;
  let privateClient;
  try {
    ({ adminClient, anonClient, privateClient } = getSupabaseClients(deps));
  } catch {
    return jsonResponse(
      { success: false, error: 'Server authentication environment incomplete.' },
      500,
      cors.headers
    );
  }

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return jsonResponse({ success: false, error: 'Malformed JSON body.' }, 400, cors.headers);
  }

  const action = typeof body.action === 'string' ? body.action : '';
  const ip = extractClientIp(req);

  if (action === 'verify_pin') {
    const studentId = typeof body.studentId === 'string' ? body.studentId.trim().toUpperCase() : '';
    const pin = typeof body.pin === 'string' ? body.pin.trim() : '';

    if (!studentId || !/^\d{4}$/.test(pin)) {
      return jsonResponse({ success: false, error: 'Invalid Student ID or PIN.' }, 400, cors.headers);
    }

    const [ipBucketKey, studentBucketKey] = await Promise.all([
      sha256Hex(`parent_pin:${studentId}:${ip}`),
      sha256Hex(`parent_pin_student:${studentId}`),
    ]);

    const [ipRl, studentRl] = await checkRateLimits(privateClient, [ipBucketKey, studentBucketKey]);

    if (ipRl.unavailable || studentRl.unavailable) {
      return jsonResponse(
        { success: false, error: 'PIN verification is temporarily unavailable. Please try again later.' },
        503,
        cors.headers
      );
    }

    if (ipRl.blocked || studentRl.blocked) {
      const waitMins = Math.max(ipRl.retryAfterMinutes || 0, studentRl.retryAfterMinutes || 0, 1);
      return jsonResponse(
        {
          success: false,
          error: `Too many failed PIN attempts. Try again in ${waitMins} minute(s).`,
        },
        429,
        cors.headers
      );
    }

    const verdict = await verifyLearnerPinWithTimeout(privateClient, studentId, pin);
    if (verdict.unavailable) {
      return jsonResponse(
        { success: false, error: 'PIN verification is temporarily unavailable. Please try again later.' },
        503,
        cors.headers
      );
    }
    if (!verdict.ok || !verdict.learnerId) {
      await Promise.all([
        consumeRateLimit(privateClient, ipBucketKey, 'parent_pin_ip', 5, 15),
        consumeRateLimit(privateClient, studentBucketKey, 'parent_pin_student', 10, 15),
      ]);
      // Uniform error avoids learner enumeration / lock-state oracle
      return jsonResponse({ success: false, error: 'Invalid Student ID or PIN.' }, 401, cors.headers);
    }

    await Promise.all([
      clearRateLimit(privateClient, ipBucketKey),
      clearRateLimit(privateClient, studentBucketKey),
    ]);

    const { data: learner } = await adminClient
      .from('learners')
      .select(
        'id, student_id, first_name, last_name, gender, date_of_birth, current_class_id, parent_name, parent_phone, parent_email, status, enrollment_year, school_classes(name, grade_level)'
      )
      .eq('id', verdict.learnerId)
      .single();

    if (!learner) {
      return jsonResponse({ success: false, error: 'Learner profile unavailable.' }, 404, cors.headers);
    }

    let parentToken: string;
    try {
      parentToken = await signParentSessionToken({
        learnerId: learner.id,
        schoolId: verdict.schoolId!,
        studentId: learner.student_id,
        pinSessionVersion: verdict.pinSessionVersion,
      });
    } catch {
      return jsonResponse(
        { success: false, error: 'Parent session signing is not configured on server.' },
        503,
        cors.headers
      );
    }

    const clsMeta = Array.isArray(learner.school_classes)
      ? learner.school_classes[0]
      : learner.school_classes;

    const { error: loginAuditError } = await adminClient.from('audit_logs').insert({
      school_id: verdict.schoolId!,
      actor_staff_id: null,
      actor_name: learner.parent_name || `${learner.first_name} ${learner.last_name}`,
      actor_role: 'parent',
      action: 'PARENT_PORTAL_LOGIN',
      details: `Verified salted parent PIN sign-in for ${learner.student_id}.`,
      target_id: learner.id,
    });
    if (loginAuditError) {
      return jsonResponse(
        { success: false, error: 'Unable to record parent login audit event.' },
        503,
        cors.headers
      );
    }

    return jsonResponse(
      {
        success: true,
        parentToken,
        mustChangePin: verdict.mustChangePin,
        learner: {
          id: learner.id,
          studentId: learner.student_id,
          firstName: learner.first_name,
          lastName: learner.last_name,
          gender: learner.gender,
          dateOfBirth: learner.date_of_birth,
          classId: learner.current_class_id,
          className: clsMeta?.name || '',
          gradeLevel: clsMeta?.grade_level || '',
          parentName: learner.parent_name,
          parentPhone: learner.parent_phone,
          parentEmail: learner.parent_email || '',
          status: learner.status,
          enrollmentYear: learner.enrollment_year,
        },
      },
      200,
      cors.headers
    );
  }

  if (action === 'change_pin') {
    const token = extractParentSessionToken(req);
    if (!token) {
      return jsonResponse(
        { success: false, error: 'Authenticated parent session token is required.' },
        401,
        cors.headers
      );
    }

    const verifiedToken = await verifyParentSessionToken(token);
    if (!verifiedToken.valid) {
      return jsonResponse({ success: false, error: verifiedToken.error }, 401, cors.headers);
    }
    const currentSession = await validateParentSessionCurrent(adminClient, privateClient, verifiedToken.claims);
    if (!currentSession.valid) {
      return jsonResponse({ success: false, error: currentSession.error }, 401, cors.headers);
    }

    const learnerId = typeof body.learnerId === 'string' ? body.learnerId.trim() : '';
    const oldPin = typeof body.oldPin === 'string' ? body.oldPin.trim() : '';
    const newPin = typeof body.newPin === 'string' ? body.newPin.trim() : '';

    if (learnerId && learnerId !== verifiedToken.claims.learnerId) {
      return jsonResponse(
        { success: false, error: 'Session does not match requested learner.' },
        403,
        cors.headers
      );
    }

    if (!/^\d{4}$/.test(oldPin) || !/^\d{4}$/.test(newPin)) {
      return jsonResponse({ success: false, error: 'PINs must be 4 numeric digits.' }, 400, cors.headers);
    }
    if (newPin === oldPin) {
      return jsonResponse(
        { success: false, error: 'New PIN must be different from your current PIN.' },
        400,
        cors.headers
      );
    }

    const bucketKey = await sha256Hex(`parent_change_pin:${verifiedToken.claims.learnerId}:${ip}`);
    const rl = await checkRateLimit(privateClient, bucketKey);
    if (rl.unavailable) {
      return jsonResponse(
        { success: false, error: 'PIN change is temporarily unavailable. Please try again later.' },
        503,
        cors.headers
      );
    }
    if (rl.blocked) {
      return jsonResponse(
        {
          success: false,
          error: `Too many PIN change attempts. Try again in ${rl.retryAfterMinutes} minute(s).`,
        },
        429,
        cors.headers
      );
    }

    const { data: lrn } = await adminClient
      .from('learners')
      .select('id, student_id, school_id')
      .eq('id', verifiedToken.claims.learnerId)
      .eq('school_id', verifiedToken.claims.schoolId)
      .maybeSingle();

    if (!lrn) {
      return jsonResponse({ success: false, error: 'Learner record not found.' }, 404, cors.headers);
    }

    const changeResult = await changeLearnerPinWithTimeout(
      privateClient,
      lrn.id,
      lrn.school_id,
      oldPin,
      newPin
    );
    if (changeResult.unavailable) {
      return jsonResponse(
        { success: false, error: 'PIN change is temporarily unavailable. Please try again later.' },
        503,
        cors.headers
      );
    }
    if (!changeResult.ok) {
      await consumeRateLimit(privateClient, bucketKey, 'parent_change_pin', 5, 15);
      return jsonResponse({ success: false, error: 'Current PIN is incorrect.' }, 401, cors.headers);
    }

    await clearRateLimit(privateClient, bucketKey);

    const { error: changeAuditError } = await adminClient.from('audit_logs').insert({
      school_id: lrn.school_id,
      actor_staff_id: null,
      actor_name: lrn.student_id,
      actor_role: 'parent',
      action: 'PARENT_PIN_ROTATED',
      details: `Parent rotated portal PIN for ${lrn.student_id}.`,
      target_id: lrn.id,
    });
    if (changeAuditError) {
      return jsonResponse(
        { success: false, error: 'Unable to record PIN change audit event.' },
        503,
        cors.headers
      );
    }

    let refreshedParentToken: string;
    try {
      refreshedParentToken = await signParentSessionToken({
        learnerId: lrn.id,
        schoolId: lrn.school_id,
        studentId: lrn.student_id,
        pinSessionVersion: changeResult.pinSessionVersion,
      });
    } catch {
      return jsonResponse(
        { success: false, error: 'PIN changed, but the parent session could not be refreshed. Please sign in again.' },
        503,
        cors.headers
      );
    }

    return jsonResponse({ success: true, parentToken: refreshedParentToken }, 200, cors.headers);
  }

  if (action === 'get_published_report') {
    const token = extractParentSessionToken(req);
    if (!token) {
      return jsonResponse(
        { success: false, error: 'Authenticated parent session token is required.' },
        401,
        cors.headers
      );
    }

    const verifiedToken = await verifyParentSessionToken(token);
    if (!verifiedToken.valid) {
      return jsonResponse({ success: false, error: verifiedToken.error }, 401, cors.headers);
    }
    const currentSession = await validateParentSessionCurrent(adminClient, privateClient, verifiedToken.claims);
    if (!currentSession.valid) {
      return jsonResponse({ success: false, error: currentSession.error }, 401, cors.headers);
    }

    const requestedLearnerId = typeof body.learnerId === 'string' ? body.learnerId.trim() : '';
    if (requestedLearnerId && requestedLearnerId !== verifiedToken.claims.learnerId) {
      return jsonResponse(
        { success: false, error: 'Access denied for requested learner record.' },
        403,
        cors.headers
      );
    }

    const termId = typeof body.termId === 'string' && body.termId.trim() ? body.termId.trim() : null;

    let snapshotQuery = adminClient
      .from('report_card_snapshots')
      .select('*')
      .eq('school_id', verifiedToken.claims.schoolId)
      .eq('learner_id', verifiedToken.claims.learnerId)
      .eq('is_current', true)
      .eq('status', 'published')
      .order('published_at', { ascending: false });

    if (termId) {
      snapshotQuery = snapshotQuery.eq('academic_term_id', termId);
    }

    const { data: snapshots, error: snapErr } = await snapshotQuery;
    if (snapErr) {
      return jsonResponse(
        { success: false, error: 'Unable to retrieve published report card snapshots.' },
        500,
        cors.headers
      );
    }

    const { data: publishedTerms } = await adminClient
      .from('academic_terms')
      .select('id, name, academic_year_id, published_at')
      .eq('school_id', verifiedToken.claims.schoolId)
      .eq('results_published', true);

    return jsonResponse(
      {
        success: true,
        snapshots: snapshots || [],
        publishedTerms: publishedTerms || [],
      },
      200,
      cors.headers
    );
  }

  if (action === 'admin_reset_pin') {
    const authHeader = req.headers.get('authorization') || '';
    const bearerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (!bearerToken) {
      return jsonResponse({ success: false, error: 'Missing bearer token.' }, 401, cors.headers);
    }

    const { data: userLookup } = await anonClient.auth.getUser(bearerToken);
    if (!userLookup?.user) {
      return jsonResponse({ success: false, error: 'Invalid staff session.' }, 401, cors.headers);
    }

    const { data: actor } = await adminClient
      .from('staff_profiles')
      .select('id, school_id, full_name, role, status')
      .eq('auth_user_id', userLookup.user.id)
      .maybeSingle();

    if (!actor || actor.status !== 'active' || actor.role !== 'admin') {
      if (actor) {
        const { error: deniedAuditError } = await adminClient.from('audit_logs').insert({
          school_id: actor.school_id,
          actor_staff_id: actor.id,
          actor_name: actor.full_name,
          actor_role: actor.role,
          action: 'PARENT_PIN_RESET_DENIED',
          details: `Unauthorized parent PIN reset attempted by ${actor.role} (${actor.full_name}).`,
          target_id: typeof body.learnerId === 'string' ? body.learnerId : null,
        });
        if (deniedAuditError) {
          console.error('Failed to record unauthorized parent PIN reset attempt.');
        }
      }
      return jsonResponse(
        { success: false, error: 'Active System Administrator privileges required.' },
        403,
        cors.headers
      );
    }

    const learnerId = typeof body.learnerId === 'string' ? body.learnerId.trim() : '';
    const { data: lrn } = await adminClient
      .from('learners')
      .select('id, student_id, school_id')
      .eq('id', learnerId)
      .eq('school_id', actor.school_id)
      .maybeSingle();

    if (!lrn) {
      return jsonResponse({ success: false, error: 'Learner not found in school boundary.' }, 404, cors.headers);
    }

    const resetBucketKey = await sha256Hex(`parent_pin_reset:${actor.id}:${lrn.id}:${ip}`);
    const resetRateLimit = await checkRateLimit(privateClient, resetBucketKey);
    if (resetRateLimit.unavailable) {
      return jsonResponse(
        { success: false, error: 'PIN reset is temporarily unavailable. Please try again later.' },
        503,
        cors.headers
      );
    }
    if (resetRateLimit.blocked) {
      return jsonResponse(
        {
          success: false,
          error: `Too many PIN reset attempts. Try again in ${resetRateLimit.retryAfterMinutes} minute(s).`,
        },
        429,
        cors.headers
      );
    }

    // Rejection-sample a CSPRNG value so all 9000 valid PINs are selected uniformly.
    const limit = 0x100000000 - (0x100000000 % 9000);
    let temporaryValue = 0;
    do {
      const randArray = new Uint32Array(1);
      crypto.getRandomValues(randArray);
      temporaryValue = randArray[0];
    } while (temporaryValue >= limit);
    const temporaryPin = String(1000 + (temporaryValue % 9000));

    const { error: setErr } = await privateClient
      .rpc('set_learner_pin', {
        p_learner_id: lrn.id,
        p_plain_pin: temporaryPin,
        p_actor_staff_id: actor.id,
        p_must_change: true,
      });

    if (setErr) {
      await consumeRateLimit(privateClient, resetBucketKey, 'parent_pin_reset', 5, 15);
      return jsonResponse({ success: false, error: 'Failed to store salted PIN hash.' }, 500, cors.headers);
    }
    await clearRateLimit(privateClient, resetBucketKey);

    const { error: resetAuditError } = await adminClient.from('audit_logs').insert({
      school_id: actor.school_id,
      actor_staff_id: actor.id,
      actor_name: actor.full_name,
      actor_role: actor.role,
      action: 'PARENT_PIN_ISSUED',
      details: `Administrator issued new temporary salted PIN for ${lrn.student_id}.`,
      target_id: lrn.id,
    });
    if (resetAuditError) {
      return jsonResponse(
        { success: false, error: 'Unable to record PIN reset audit event.' },
        503,
        cors.headers
      );
    }

    return jsonResponse({ success: true, temporaryPin }, 200, cors.headers);
  }

  return jsonResponse({ success: false, error: 'Unsupported PIN action.' }, 400, cors.headers);
}

if (typeof Deno !== 'undefined' && typeof Deno.serve === 'function') {
  Deno.serve((req: Request) => handleRequest(req));
}
