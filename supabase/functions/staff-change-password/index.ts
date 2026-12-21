import { buildCorsHeaders, jsonResponse } from '../_shared/cors.ts';
import {
  checkRateLimit,
  clearRateLimit,
  consumeRateLimit,
  extractClientIp,
  getSupabaseClients,
  sha256Hex,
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
  if (req.method !== 'POST') {
    return jsonResponse({ success: false, error: 'Method not allowed.' }, 405, cors.headers);
  }

  let adminClient;
  let anonClient;
  try {
    ({ adminClient, anonClient } = getSupabaseClients(deps));
  } catch {
    return jsonResponse({ success: false, error: 'Server configuration error.' }, 500, cors.headers);
  }

  const authHeader = req.headers.get('authorization') || '';
  const bearerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!bearerToken) {
    return jsonResponse({ success: false, error: 'Missing bearer authorization.' }, 401, cors.headers);
  }

  const { data: userLookup, error: userErr } = await anonClient.auth.getUser(bearerToken);
  if (userErr || !userLookup?.user) {
    return jsonResponse({ success: false, error: 'Invalid or expired staff session.' }, 401, cors.headers);
  }

  const { data: actor } = await adminClient
    .from('staff_profiles')
    .select('id, school_id, auth_user_id, full_name, username, role, status')
    .eq('auth_user_id', userLookup.user.id)
    .maybeSingle();

  if (!actor || actor.status !== 'active') {
    return jsonResponse(
      { success: false, error: 'Active staff profile required to change password.' },
      403,
      cors.headers
    );
  }

  const ip = extractClientIp(req);
  const bucketKey = await sha256Hex(`staff_pw_change:${actor.id}:${ip}`);
  const rl = await checkRateLimit(adminClient, bucketKey);
  if (rl.unavailable) {
    return jsonResponse(
      { success: false, error: 'Password change is temporarily unavailable. Please try again later.' },
      503,
      cors.headers
    );
  }
  if (rl.blocked) {
    return jsonResponse(
      {
        success: false,
        error: `Too many password change attempts. Retry in ${rl.retryAfterMinutes} minute(s).`,
      },
      429,
      cors.headers
    );
  }

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return jsonResponse({ success: false, error: 'Malformed JSON body.' }, 400, cors.headers);
  }

  const currentPassword = typeof body.currentPassword === 'string' ? body.currentPassword : '';
  const newPassword = typeof body.newPassword === 'string' ? body.newPassword : '';
  const minLength = actor.role === 'admin' ? 12 : 10;

  if (!currentPassword || !newPassword) {
    return jsonResponse(
      { success: false, error: 'Current password and new password are required.' },
      400,
      cors.headers
    );
  }
  if (newPassword.length < minLength) {
    return jsonResponse(
      { success: false, error: `New password must be at least ${minLength} characters.` },
      400,
      cors.headers
    );
  }
  if (newPassword === currentPassword) {
    return jsonResponse(
      { success: false, error: 'New password must be different from your current password.' },
      400,
      cors.headers
    );
  }

  const { data: identity } = await adminClient
    .schema('gma_private')
    .from('staff_auth_identities')
    .select('internal_auth_email')
    .eq('staff_id', actor.id)
    .maybeSingle();

  if (!identity?.internal_auth_email) {
    return jsonResponse(
      { success: false, error: 'Staff authentication identity record not found.' },
      404,
      cors.headers
    );
  }

  // Re-verify caller's current password before permitting password rotation
  const { error: verifyErr } = await anonClient.auth.signInWithPassword({
    email: identity.internal_auth_email,
    password: currentPassword,
  });

  if (verifyErr) {
    await consumeRateLimit(adminClient, bucketKey, 'staff_password_change', 5, 15);
    await adminClient.from('audit_logs').insert({
      school_id: actor.school_id,
      actor_staff_id: actor.id,
      actor_name: actor.full_name,
      actor_role: actor.role,
      action: 'STAFF_PASSWORD_CHANGE_FAILED',
      details: `Failed current password verification during password rotation for "${actor.username}".`,
      target_id: actor.id,
    });
    return jsonResponse(
      { success: false, error: 'Current password verification failed.' },
      401,
      cors.headers
    );
  }

  const { error: updateAuthErr } = await adminClient.auth.admin.updateUserById(userLookup.user.id, {
    password: newPassword,
  });
  if (updateAuthErr) {
    return jsonResponse(
      { success: false, error: 'Unable to update staff password in Supabase Auth.' },
      500,
      cors.headers
    );
  }

  const { error: flagErr } = await adminClient
    .from('staff_profiles')
    .update({ must_change_password: false, updated_at: new Date().toISOString() })
    .eq('id', actor.id);

  if (flagErr) {
    return jsonResponse(
      { success: false, error: 'Password updated, but failed to clear must_change_password state.' },
      500,
      cors.headers
    );
  }

  await clearRateLimit(adminClient, bucketKey);

  // Revoke older sessions, then issue fresh session tokens for the caller
  await adminClient
    .schema('gma_private')
    .rpc('revoke_auth_user_sessions', { p_auth_user_id: userLookup.user.id });

  const { data: refreshedAuth } = await anonClient.auth.signInWithPassword({
    email: identity.internal_auth_email,
    password: newPassword,
  });

  await adminClient.from('audit_logs').insert({
    school_id: actor.school_id,
    actor_staff_id: actor.id,
    actor_name: actor.full_name,
    actor_role: actor.role,
    action: 'STAFF_PASSWORD_CHANGED',
    details: `Staff user "${actor.username}" completed password rotation and cleared temporary credential gate.`,
    target_id: actor.id,
  });

  return jsonResponse(
    {
      success: true,
      mustChangePassword: false,
      session: refreshedAuth?.session
        ? {
            access_token: refreshedAuth.session.access_token,
            refresh_token: refreshedAuth.session.refresh_token,
            expires_at: refreshedAuth.session.expires_at,
          }
        : undefined,
    },
    200,
    cors.headers
  );
}

if (typeof Deno !== 'undefined' && typeof Deno.serve === 'function') {
  Deno.serve((req: Request) => handleRequest(req));
}
