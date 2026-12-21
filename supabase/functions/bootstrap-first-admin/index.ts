import { buildCorsHeaders, jsonResponse } from '../_shared/cors.ts';
import {
  buildInternalAuthEmail,
  checkRateLimit,
  clearRateLimit,
  consumeRateLimit,
  extractClientIp,
  getSupabaseClients,
  isValidUsername,
  normalizeUsername,
  sha256Hex,
  timingSafeEqualStrings,
  type SupabaseClientDeps,
} from '../_shared/supabaseAdmin.ts';

export async function handleRequest(req: Request, deps?: SupabaseClientDeps): Promise<Response> {
  const cors = buildCorsHeaders(req);
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: cors.allowed ? 204 : 403, headers: cors.headers });
  }
  if (!cors.allowed) {
    return jsonResponse({ success: false, error: 'Origin not permitted.' }, 403, cors.headers);
  }

  let adminClient;
  try {
    ({ adminClient } = getSupabaseClients(deps));
  } catch {
    return jsonResponse(
      { success: false, error: 'Server authentication environment incomplete.' },
      500,
      cors.headers
    );
  }

  // GET -> Safe status check ONLY: verify BOTH bootstrap lock row and existing admins
  if (req.method === 'GET') {
    const { data, error } = await adminClient
      .schema('gma_private')
      .from('system_bootstrap_state')
      .select('is_locked')
      .eq('singleton_key', true)
      .maybeSingle();

    const { count: existingAdmins, error: adminCheckErr } = await adminClient
      .from('staff_profiles')
      .select('id', { count: 'exact', head: true })
      .eq('role', 'admin');

    if (error || adminCheckErr) {
      return jsonResponse({ bootstrapped: true }, 200, cors.headers);
    }

    return jsonResponse(
      { bootstrapped: Boolean(data?.is_locked) || Boolean(existingAdmins && existingAdmins > 0) },
      200,
      cors.headers
    );
  }

  if (req.method !== 'POST') {
    return jsonResponse({ success: false, error: 'Method not allowed.' }, 405, cors.headers);
  }

  const bootstrapSecret = (Deno.env.get('GMA_BOOTSTRAP_SECRET') || '').trim();
  if (bootstrapSecret.length < 24) {
    return jsonResponse(
      { success: false, error: 'Server bootstrap secret is not configured.' },
      503,
      cors.headers
    );
  }

  const clientIp = extractClientIp(req);
  if (clientIp === 'unknown') {
    return jsonResponse(
      { success: false, error: 'Trusted client IP is unavailable; administrator bootstrap cannot proceed.' },
      503,
      cors.headers
    );
  }

  const ipHash = await sha256Hex(`bootstrap:${clientIp}`);
  const rl = await checkRateLimit(adminClient, ipHash);
  if (rl.unavailable) {
    return jsonResponse(
      { success: false, error: 'Administrator setup is temporarily unavailable. Please try again later.' },
      503,
      cors.headers
    );
  }
  if (rl.blocked) {
    return jsonResponse(
      {
        success: false,
        error: `Too many failed bootstrap attempts. Retry in ${rl.retryAfterMinutes} minute(s).`,
      },
      429,
      cors.headers
    );
  }

  const suppliedToken = (req.headers.get('x-gma-bootstrap-token') || '').trim();
  if (!(await timingSafeEqualStrings(suppliedToken, bootstrapSecret))) {
    await consumeRateLimit(adminClient, ipHash, 'bootstrap', 5, 30);
    return jsonResponse(
      { success: false, error: 'Invalid one-time bootstrap authorization secret.' },
      403,
      cors.headers
    );
  }

  await clearRateLimit(adminClient, ipHash);

  // Verify system has NOT already been bootstrapped
  const { data: existingLock } = await adminClient
    .schema('gma_private')
    .from('system_bootstrap_state')
    .select('singleton_key, is_locked')
    .eq('singleton_key', true)
    .maybeSingle();

  const { count: existingAdmins } = await adminClient
    .from('staff_profiles')
    .select('id', { count: 'exact', head: true })
    .eq('role', 'admin');

  if (existingLock?.is_locked || (existingAdmins && existingAdmins > 0)) {
    return jsonResponse(
      {
        success: false,
        error: 'Initial System Administrator bootstrap is permanently locked.',
      },
      409,
      cors.headers
    );
  }

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return jsonResponse({ success: false, error: 'Malformed JSON request.' }, 400, cors.headers);
  }

  const fullName = typeof body.fullName === 'string' ? body.fullName.trim() : '';
  const username = normalizeUsername(body.username);
  const password = typeof body.password === 'string' ? body.password : '';
  const contactEmail =
    typeof body.contactEmail === 'string' && body.contactEmail.trim()
      ? body.contactEmail.trim().toLowerCase()
      : null;
  const phone = typeof body.phone === 'string' ? body.phone.trim() : '';

  if (fullName.length < 3) {
    return jsonResponse(
      { success: false, error: 'Full name must be at least 3 characters.' },
      400,
      cors.headers
    );
  }
  if (!isValidUsername(username)) {
    return jsonResponse(
      { success: false, error: 'Username must be 3–32 lowercase alphanumeric/._- characters.' },
      400,
      cors.headers
    );
  }
  if (password.length < 12) {
    return jsonResponse(
      { success: false, error: 'Initial Administrator password must be at least 12 characters.' },
      400,
      cors.headers
    );
  }

  // Ensure GMA school record exists (no demo records, structural school root only)
  const defaultSchoolName = (Deno.env.get('GMA_DEFAULT_SCHOOL_NAME') || 'Growing Minds Academy').trim();
  const schoolCode = 'GMA';

  let { data: school } = await adminClient
    .from('schools')
    .select('id, code')
    .eq('code', schoolCode)
    .maybeSingle();

  if (!school) {
    const { data: createdSchool, error: schoolErr } = await adminClient
      .from('schools')
      .insert({ name: defaultSchoolName, code: schoolCode })
      .select('id, code')
      .single();

    if (schoolErr) {
      if ((schoolErr as { code?: string }).code === '23505') {
        const { data: racedSchool } = await adminClient
          .from('schools')
          .select('id, code')
          .eq('code', schoolCode)
          .maybeSingle();
        if (racedSchool) {
          school = racedSchool;
        } else {
          return jsonResponse(
            { success: false, error: 'Concurrent school initialization detected.' },
            409,
            cors.headers
          );
        }
      } else {
        return jsonResponse(
          { success: false, error: 'Unable to initialize school record.' },
          500,
          cors.headers
        );
      }
    } else if (!createdSchool) {
      return jsonResponse(
        { success: false, error: 'Unable to initialize school record.' },
        500,
        cors.headers
      );
    } else {
      school = createdSchool;
    }

    const { error: settingsErr } = await adminClient.from('school_settings').upsert({
      school_id: school.id,
      school_name: defaultSchoolName,
    });
    if (settingsErr) {
      return jsonResponse(
        { success: false, error: 'Failed to initialize school settings.' },
        500,
        cors.headers
      );
    }

    const { error: configErr } = await adminClient.from('assessment_configs').upsert({
      school_id: school.id,
      ca_weight: 30,
      exam_weight: 70,
      max_ca_mark: 100,
      max_exam_mark: 100,
      pass_mark: 50,
    });
    if (configErr) {
      return jsonResponse(
        { success: false, error: 'Failed to initialize default assessment configuration.' },
        500,
        cors.headers
      );
    }
  }

  const rollbackAuthUser = async (authUserId: string) => {
    const { error: delErr } = await adminClient.auth.admin.deleteUser(authUserId);
    if (delErr) {
      console.error('Bootstrap rollback failed to delete Auth user:', delErr.message);
    }
  };

  const staffUuid = crypto.randomUUID();
  const internalAuthEmail = buildInternalAuthEmail(school.code, staffUuid);

  const { data: authData, error: authErr } = await adminClient.auth.admin.createUser({
    email: internalAuthEmail,
    password,
    email_confirm: true,
    app_metadata: {
      role: 'admin',
      school_id: school.id,
    },
    user_metadata: {
      full_name: fullName,
      username,
    },
  });

  if (authErr || !authData.user) {
    return jsonResponse(
      { success: false, error: 'Unable to create initial System Administrator authentication account.' },
      500,
      cors.headers
    );
  }

  const authUserId = authData.user.id;

  const { data: staffRow, error: staffErr } = await adminClient
    .from('staff_profiles')
    .insert({
      id: staffUuid,
      school_id: school.id,
      auth_user_id: authUserId,
      staff_code: 'STAFF-GMA-001',
      username,
      full_name: fullName,
      contact_email: contactEmail,
      phone,
      role: 'admin',
      status: 'active',
      must_change_password: false,
    })
    .select('id, full_name, username, role, status')
    .single();

  if (staffErr || !staffRow) {
    await rollbackAuthUser(authUserId);
    return jsonResponse(
      { success: false, error: 'Failed to create staff profile for administrator.' },
      500,
      cors.headers
    );
  }

  const { error: idErr } = await adminClient
    .schema('gma_private')
    .from('staff_auth_identities')
    .insert({
      staff_id: staffRow.id,
      school_id: school.id,
      auth_user_id: authUserId,
      username,
      internal_auth_email: internalAuthEmail,
    });

  if (idErr) {
    await adminClient.from('staff_profiles').delete().eq('id', staffRow.id);
    await rollbackAuthUser(authUserId);
    return jsonResponse(
      { success: false, error: 'Failed to bind staff auth identity.' },
      500,
      cors.headers
    );
  }

  // Atomic singleton lock — prevents concurrent bootstrap races
  const { error: lockErr } = await adminClient
    .schema('gma_private')
    .from('system_bootstrap_state')
    .insert({
      singleton_key: true,
      school_id: school.id,
      first_admin_staff_id: staffRow.id,
      locked_by_auth_user_id: authUserId,
      is_locked: true,
    });

  if (lockErr) {
    await adminClient.schema('gma_private').from('staff_auth_identities').delete().eq('staff_id', staffRow.id);
    await adminClient.from('staff_profiles').delete().eq('id', staffRow.id);
    await rollbackAuthUser(authUserId);
    return jsonResponse(
      { success: false, error: 'System bootstrap was locked concurrently by another request.' },
      409,
      cors.headers
    );
  }

  const { error: auditErr } = await adminClient.from('audit_logs').insert({
    school_id: school.id,
    actor_staff_id: staffRow.id,
    actor_name: fullName,
    actor_role: 'admin',
    action: 'FIRST_ADMIN_BOOTSTRAPPED',
    details: `One-time initialization of first System Administrator (${username}); bootstrap permanently locked.`,
    target_id: staffRow.id,
  });

  if (auditErr) {
    console.error('Failed to write bootstrap audit log:', auditErr.message);
  }

  return jsonResponse(
    {
      success: true,
      bootstrapped: true,
      admin: {
        id: staffRow.id,
        fullName: staffRow.full_name,
        username: staffRow.username,
        role: staffRow.role,
      },
    },
    201,
    cors.headers
  );
}

if (typeof Deno !== 'undefined' && typeof Deno.serve === 'function') {
  Deno.serve((req: Request) => handleRequest(req));
}
