import { buildCorsHeaders, jsonResponse } from '../_shared/cors.ts';
import {
  checkRateLimit,
  clearRateLimit,
  consumeRateLimit,
  extractClientIp,
  getSupabaseClients,
  isValidUsername,
  normalizeUsername,
  sha256Hex,
  type SupabaseClientDeps,
} from '../_shared/supabaseAdmin.ts';

interface JoinedClassAssignment {
  class_id: string;
  is_class_teacher: boolean;
  school_classes: { id: string; name: string } | { id: string; name: string }[] | null;
}

interface SubjectAssignmentRow {
  class_id: string;
  subject_id: string;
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
    return jsonResponse({ success: false, error: 'Malformed request payload.' }, 400, cors.headers);
  }

  const username = normalizeUsername(body.username);
  const password = typeof body.password === 'string' ? body.password : '';

  if (!isValidUsername(username) || !password) {
    return jsonResponse({ success: false, error: 'Invalid username or password.' }, 401, cors.headers);
  }

  const ip = extractClientIp(req);
  const [ipBucketKey, userBucketKey] = await Promise.all([
    sha256Hex(`staff_login:${username}:${ip}`),
    sha256Hex(`staff_login_user:${username}`),
  ]);

  const [ipRl, userRl] = await Promise.all([
    checkRateLimit(privateClient, ipBucketKey),
    checkRateLimit(privateClient, userBucketKey),
  ]);

  if (ipRl.unavailable || userRl.unavailable) {
    return jsonResponse(
      { success: false, error: 'Sign-in is temporarily unavailable. Please try again later.' },
      503,
      cors.headers
    );
  }

  if (ipRl.blocked || userRl.blocked) {
    const waitMins = Math.max(ipRl.retryAfterMinutes || 0, userRl.retryAfterMinutes || 0, 1);
    return jsonResponse(
      {
        success: false,
        error: `Too many failed sign-in attempts. Wait ${waitMins} minute(s) before retrying.`,
      },
      429,
      cors.headers
    );
  }

  const { data: identity } = await privateClient
    .from('staff_auth_identities')
    .select('staff_id, school_id, auth_user_id, internal_auth_email')
    .eq('username', username)
    .maybeSingle();

  if (!identity) {
    await Promise.all([
      consumeRateLimit(privateClient, ipBucketKey, 'staff_login_ip', 5, 15),
      consumeRateLimit(privateClient, userBucketKey, 'staff_login_user', 12, 15),
    ]);
    return jsonResponse({ success: false, error: 'Invalid username or password.' }, 401, cors.headers);
  }

  const { data: staffProfile } = await adminClient
    .from('staff_profiles')
    .select('id, school_id, staff_code, username, full_name, contact_email, phone, role, status, must_change_password')
    .eq('id', identity.staff_id)
    .maybeSingle();

  if (!staffProfile || staffProfile.status !== 'active') {
    await Promise.all([
      consumeRateLimit(privateClient, ipBucketKey, 'staff_login_ip', 5, 15),
      consumeRateLimit(privateClient, userBucketKey, 'staff_login_user', 12, 15),
    ]);
    if (staffProfile) {
      await adminClient.from('audit_logs').insert({
        school_id: staffProfile.school_id,
        actor_staff_id: staffProfile.id,
        actor_name: staffProfile.full_name,
        actor_role: staffProfile.role,
        action: 'STAFF_LOGIN_BLOCKED_INACTIVE',
        details: `Blocked login attempt for inactive account "${username}".`,
        target_id: staffProfile.id,
      });
    }
    return jsonResponse({ success: false, error: 'Invalid username or password.' }, 401, cors.headers);
  }

  const { data: authResult, error: signInErr } = await anonClient.auth.signInWithPassword({
    email: identity.internal_auth_email,
    password,
  });

  if (signInErr || !authResult.session) {
    await Promise.all([
      consumeRateLimit(privateClient, ipBucketKey, 'staff_login_ip', 5, 15),
      consumeRateLimit(privateClient, userBucketKey, 'staff_login_user', 12, 15),
    ]);
    await adminClient.from('audit_logs').insert({
      school_id: staffProfile.school_id,
      actor_staff_id: staffProfile.id,
      actor_name: staffProfile.full_name,
      actor_role: staffProfile.role,
      action: 'STAFF_LOGIN_FAILED',
      details: `Failed credential check for username "${username}".`,
      target_id: staffProfile.id,
    });
    return jsonResponse({ success: false, error: 'Invalid username or password.' }, 401, cors.headers);
  }

  await Promise.all([
    clearRateLimit(privateClient, ipBucketKey),
    clearRateLimit(privateClient, userBucketKey),
  ]);

  const { error: loginTsErr } = await adminClient
    .from('staff_profiles')
    .update({ last_login_at: new Date().toISOString(), updated_at: new Date().toISOString() })
    .eq('id', staffProfile.id);

  if (loginTsErr) {
    console.error('Failed to update last_login_at:', loginTsErr.message);
  }

  // Hydrate real class & subject assignments from PostgreSQL
  const [{ data: classAssignRows }, { data: subjectAssignRows }] = await Promise.all([
    adminClient
      .from('staff_class_assignments')
      .select('class_id, is_class_teacher, school_classes(id, name)')
      .eq('school_id', staffProfile.school_id)
      .eq('staff_id', staffProfile.id),
    adminClient
      .from('staff_subject_assignments')
      .select('class_id, subject_id')
      .eq('school_id', staffProfile.school_id)
      .eq('staff_id', staffProfile.id),
  ]);

  const subjectMap = new Map<string, string[]>();
  for (const row of (subjectAssignRows || []) as SubjectAssignmentRow[]) {
    const existing = subjectMap.get(row.class_id) || [];
    if (!existing.includes(row.subject_id)) {
      existing.push(row.subject_id);
      subjectMap.set(row.class_id, existing);
    }
  }

  const assignedClassMap = new Map<
    string,
    { classId: string; className: string; subjectIds: string[]; isClassTeacher: boolean }
  >();

  for (const row of (classAssignRows || []) as JoinedClassAssignment[]) {
    const clsObj = Array.isArray(row.school_classes) ? row.school_classes[0] : row.school_classes;
    assignedClassMap.set(row.class_id, {
      classId: row.class_id,
      className: clsObj?.name || '',
      subjectIds: subjectMap.get(row.class_id) || [],
      isClassTeacher: Boolean(row.is_class_teacher),
    });
  }

  for (const [classId, subjectIds] of subjectMap.entries()) {
    if (!assignedClassMap.has(classId)) {
      assignedClassMap.set(classId, {
        classId,
        className: '',
        subjectIds,
        isClassTeacher: false,
      });
    }
  }

  const assignedClasses = Array.from(assignedClassMap.values());

  await adminClient.from('audit_logs').insert({
    school_id: staffProfile.school_id,
    actor_staff_id: staffProfile.id,
    actor_name: staffProfile.full_name,
    actor_role: staffProfile.role,
    action: 'STAFF_LOGIN',
    details: `Staff user "${username}" authenticated successfully.`,
    target_id: staffProfile.id,
  });

  return jsonResponse(
    {
      success: true,
      session: {
        access_token: authResult.session.access_token,
        refresh_token: authResult.session.refresh_token,
        expires_at: authResult.session.expires_at,
        user: { id: authResult.user.id },
      },
      staff: {
        id: staffProfile.id,
        staffId: staffProfile.staff_code,
        username: staffProfile.username,
        fullName: staffProfile.full_name,
        email: staffProfile.contact_email || '',
        phone: staffProfile.phone || '',
        role: staffProfile.role,
        status: staffProfile.status,
        mustChangePassword: staffProfile.must_change_password,
        assignedClasses,
      },
    },
    200,
    cors.headers
  );
}

if (typeof Deno !== 'undefined' && typeof Deno.serve === 'function') {
  Deno.serve((req: Request) => handleRequest(req));
}
