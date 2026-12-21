import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';
import { buildCorsHeaders, jsonResponse } from '../_shared/cors.ts';
import {
  buildInternalAuthEmail,
  getSupabaseClients,
  isValidUsername,
  normalizeUsername,
  type SupabaseClientDeps,
} from '../_shared/supabaseAdmin.ts';

const VALID_ROLES = new Set(['admin', 'headteacher', 'teacher']);

interface IncomingAssignedClass {
  classId: string;
  className?: string;
  subjectIds?: string[];
  isClassTeacher?: boolean;
}

interface ValidatedAssignedClass {
  classId: string;
  className: string;
  subjectIds: string[];
  isClassTeacher: boolean;
}

function parseAssignedClassesInput(raw: unknown): IncomingAssignedClass[] | null {
  if (raw === undefined) return null;
  if (!Array.isArray(raw)) {
    throw new Error('assignedClasses must be an array.');
  }

  const result: IncomingAssignedClass[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (!item || typeof item !== 'object') {
      throw new Error('Invalid class allocation object.');
    }
    const obj = item as Record<string, unknown>;
    const classId = typeof obj.classId === 'string' ? obj.classId.trim() : '';
    if (!classId || seen.has(classId)) {
      continue;
    }
    seen.add(classId);

    const subjectIds = Array.isArray(obj.subjectIds)
      ? Array.from(
          new Set(
            obj.subjectIds
              .filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
              .map(id => id.trim())
          )
        )
      : [];

    result.push({
      classId,
      className: typeof obj.className === 'string' ? obj.className : '',
      subjectIds,
      isClassTeacher: Boolean(obj.isClassTeacher),
    });
  }
  return result;
}

async function syncStaffAllocations(
  adminClient: SupabaseClient,
  schoolId: string,
  staffId: string,
  role: string,
  incoming: IncomingAssignedClass[] | null
): Promise<ValidatedAssignedClass[]> {
  // If caller did not include assignedClasses during a governance update, read current DB allocations
  if (incoming === null) {
    const [{ data: clsRows }, { data: subRows }] = await Promise.all([
      adminClient
        .from('staff_class_assignments')
        .select('class_id, is_class_teacher, school_classes(id, name)')
        .eq('school_id', schoolId)
        .eq('staff_id', staffId),
      adminClient
        .from('staff_subject_assignments')
        .select('class_id, subject_id')
        .eq('school_id', schoolId)
        .eq('staff_id', staffId),
    ]);

    const subByClass = new Map<string, string[]>();
    for (const sr of (subRows || []) as { class_id: string; subject_id: string }[]) {
      const arr = subByClass.get(sr.class_id) || [];
      arr.push(sr.subject_id);
      subByClass.set(sr.class_id, arr);
    }

    return ((clsRows || []) as {
      class_id: string;
      is_class_teacher: boolean;
      school_classes: { id: string; name: string } | { id: string; name: string }[] | null;
    }[]).map(cr => {
      const clsMeta = Array.isArray(cr.school_classes) ? cr.school_classes[0] : cr.school_classes;
      return {
        classId: cr.class_id,
        className: clsMeta?.name || '',
        subjectIds: subByClass.get(cr.class_id) || [],
        isClassTeacher: Boolean(cr.is_class_teacher),
      };
    });
  }

  // Non-teachers do not hold teaching class/subject allocations
  const effectiveAllocations = role === 'teacher' ? incoming : [];

  const classIds = effectiveAllocations.map(a => a.classId);
  const allSubjectIds = Array.from(
    new Set(effectiveAllocations.flatMap(a => a.subjectIds || []))
  );

  const classNameMap = new Map<string, string>();
  if (classIds.length > 0) {
    const { data: validClasses, error: clsErr } = await adminClient
      .from('school_classes')
      .select('id, name')
      .eq('school_id', schoolId)
      .in('id', classIds);

    if (clsErr) {
      throw new Error('Unable to verify class ownership for staff allocations.');
    }

    for (const c of (validClasses || []) as { id: string; name: string }[]) {
      classNameMap.set(c.id, c.name);
    }
    for (const reqClassId of classIds) {
      if (!classNameMap.has(reqClassId)) {
        throw new Error(`Referenced class (${reqClassId}) does not exist within this school.`);
      }
    }
  }

  const validSubjectSet = new Set<string>();
  if (allSubjectIds.length > 0) {
    const { data: validSubjects, error: subErr } = await adminClient
      .from('subjects')
      .select('id')
      .eq('school_id', schoolId)
      .in('id', allSubjectIds);

    if (subErr) {
      throw new Error('Unable to verify subject ownership for staff allocations.');
    }
    for (const s of (validSubjects || []) as { id: string }[]) {
      validSubjectSet.add(s.id);
    }
    for (const reqSubId of allSubjectIds) {
      if (!validSubjectSet.has(reqSubId)) {
        throw new Error(`Referenced subject (${reqSubId}) does not exist within this school.`);
      }
    }
  }

  // Replace existing staff assignments cleanly
  const { error: delSubErr } = await adminClient
    .from('staff_subject_assignments')
    .delete()
    .eq('school_id', schoolId)
    .eq('staff_id', staffId);
  if (delSubErr) {
    throw new Error('Failed to update existing subject teaching assignments.');
  }

  const { error: delClsErr } = await adminClient
    .from('staff_class_assignments')
    .delete()
    .eq('school_id', schoolId)
    .eq('staff_id', staffId);
  if (delClsErr) {
    throw new Error('Failed to update existing class assignments.');
  }

  if (effectiveAllocations.length > 0) {
    // Ensure a class only has one designated form teacher by clearing conflicting flags first
    const formTeacherClassIds = effectiveAllocations
      .filter(a => a.isClassTeacher)
      .map(a => a.classId);

    if (formTeacherClassIds.length > 0) {
      await adminClient
        .from('staff_class_assignments')
        .update({ is_class_teacher: false })
        .eq('school_id', schoolId)
        .in('class_id', formTeacherClassIds)
        .neq('staff_id', staffId);
    }

    const classInserts = effectiveAllocations.map(a => ({
      school_id: schoolId,
      staff_id: staffId,
      class_id: a.classId,
      is_class_teacher: Boolean(a.isClassTeacher),
    }));

    const { error: insClsErr } = await adminClient
      .from('staff_class_assignments')
      .insert(classInserts);
    if (insClsErr) {
      throw new Error('Failed to save class assignments.');
    }

    const subjectInserts = effectiveAllocations.flatMap(a =>
      (a.subjectIds || []).map(subjectId => ({
        school_id: schoolId,
        staff_id: staffId,
        class_id: a.classId,
        subject_id: subjectId,
      }))
    );

    if (subjectInserts.length > 0) {
      const { error: insSubErr } = await adminClient
        .from('staff_subject_assignments')
        .insert(subjectInserts);
      if (insSubErr) {
        throw new Error('Failed to save subject teaching assignments.');
      }
    }
  }

  return effectiveAllocations.map(a => ({
    classId: a.classId,
    className: classNameMap.get(a.classId) || a.className || '',
    subjectIds: a.subjectIds || [],
    isClassTeacher: Boolean(a.isClassTeacher),
  }));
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
    .select('id, school_id, full_name, username, role, status')
    .eq('auth_user_id', userLookup.user.id)
    .maybeSingle();

  if (!actor || actor.status !== 'active' || actor.role !== 'admin') {
    return jsonResponse(
      { success: false, error: 'Forbidden: active System Administrator privileges required.' },
      403,
      cors.headers
    );
  }

  const { data: school, error: schoolErr } = await adminClient
    .from('schools')
    .select('id, code')
    .eq('id', actor.school_id)
    .single();

  if (schoolErr || !school) {
    return jsonResponse(
      { success: false, error: 'School tenant context could not be resolved.' },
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

  if (action === 'create_staff') {
    const fullName = typeof body.fullName === 'string' ? body.fullName.trim() : '';
    const staffCode = typeof body.staffId === 'string' ? body.staffId.trim().toUpperCase() : '';
    const username = normalizeUsername(body.username);
    const password = typeof body.password === 'string' ? body.password : '';
    const role = typeof body.role === 'string' ? body.role : '';
    const phone = typeof body.phone === 'string' ? body.phone.trim() : '';
    const contactEmail =
      typeof body.contactEmail === 'string' && body.contactEmail.trim()
        ? body.contactEmail.trim().toLowerCase()
        : null;
    const status = body.status === 'inactive' ? 'inactive' : 'active';
    const mustChangePassword = body.mustChangePassword !== false;

    if (fullName.length < 3 || !staffCode || !isValidUsername(username) || !VALID_ROLES.has(role)) {
      return jsonResponse({ success: false, error: 'Invalid staff account fields provided.' }, 400, cors.headers);
    }
    if (password.length < 10) {
      return jsonResponse(
        { success: false, error: 'Temporary password must be at least 10 characters.' },
        400,
        cors.headers
      );
    }

    let parsedAllocations: IncomingAssignedClass[] | null = null;
    try {
      parsedAllocations = parseAssignedClassesInput(body.assignedClasses);
    } catch (err: unknown) {
      return jsonResponse(
        { success: false, error: err instanceof Error ? err.message : 'Invalid class assignments.' },
        400,
        cors.headers
      );
    }

    const { data: dupUser } = await adminClient
      .schema('gma_private')
      .from('staff_auth_identities')
      .select('staff_id')
      .eq('username', username)
      .maybeSingle();

    if (dupUser) {
      return jsonResponse(
        { success: false, error: `Username "${username}" is already assigned.` },
        409,
        cors.headers
      );
    }

    const staffUuid = crypto.randomUUID();
    const internalAuthEmail = buildInternalAuthEmail(school.code, staffUuid);

    const { data: createdAuth, error: authErr } = await adminClient.auth.admin.createUser({
      email: internalAuthEmail,
      password,
      email_confirm: true,
      ban_duration: status === 'inactive' ? '876000h' : undefined,
      app_metadata: { role, school_id: actor.school_id },
      user_metadata: { full_name: fullName, username },
    });

    if (authErr || !createdAuth.user) {
      return jsonResponse({ success: false, error: 'Failed to create Auth account.' }, 500, cors.headers);
    }

    const { data: createdProfile, error: profErr } = await adminClient
      .from('staff_profiles')
      .insert({
        id: staffUuid,
        school_id: actor.school_id,
        auth_user_id: createdAuth.user.id,
        staff_code: staffCode,
        username,
        full_name: fullName,
        contact_email: contactEmail,
        phone,
        role,
        status,
        must_change_password: mustChangePassword,
      })
      .select('*')
      .single();

    if (profErr || !createdProfile) {
      await adminClient.auth.admin.deleteUser(createdAuth.user.id);
      const isConflict = (profErr as { code?: string } | null)?.code === '23505';
      return jsonResponse(
        {
          success: false,
          error: isConflict
            ? 'Username or Staff ID is already assigned in this school.'
            : 'Failed to persist staff profile.',
        },
        isConflict ? 409 : 500,
        cors.headers
      );
    }

    const { error: identErr } = await adminClient
      .schema('gma_private')
      .from('staff_auth_identities')
      .insert({
        staff_id: createdProfile.id,
        school_id: actor.school_id,
        auth_user_id: createdAuth.user.id,
        username,
        internal_auth_email: internalAuthEmail,
      });

    if (identErr) {
      await adminClient.from('staff_profiles').delete().eq('id', createdProfile.id);
      await adminClient.auth.admin.deleteUser(createdAuth.user.id);
      return jsonResponse({ success: false, error: 'Failed to bind staff username identity.' }, 500, cors.headers);
    }

    let syncedAllocations: ValidatedAssignedClass[] = [];
    try {
      syncedAllocations = await syncStaffAllocations(
        adminClient,
        actor.school_id,
        createdProfile.id,
        role,
        parsedAllocations
      );
    } catch (allocErr: unknown) {
      await adminClient.schema('gma_private').from('staff_auth_identities').delete().eq('staff_id', createdProfile.id);
      await adminClient.from('staff_profiles').delete().eq('id', createdProfile.id);
      await adminClient.auth.admin.deleteUser(createdAuth.user.id);
      return jsonResponse(
        {
          success: false,
          error:
            allocErr instanceof Error
              ? allocErr.message
              : 'Failed to persist staff class/subject assignments.',
        },
        400,
        cors.headers
      );
    }

    await adminClient.from('audit_logs').insert({
      school_id: actor.school_id,
      actor_staff_id: actor.id,
      actor_name: actor.full_name,
      actor_role: actor.role,
      action: 'STAFF_ACCOUNT_PROVISIONED',
      details: `Provisioned ${role} account "${username}" for ${fullName} (${staffCode}).`,
      target_id: createdProfile.id,
    });

    return jsonResponse(
      {
        success: true,
        staff: {
          id: createdProfile.id,
          staffId: createdProfile.staff_code,
          username: createdProfile.username,
          fullName: createdProfile.full_name,
          email: createdProfile.contact_email || '',
          phone: createdProfile.phone || '',
          role: createdProfile.role,
          status: createdProfile.status,
          mustChangePassword: createdProfile.must_change_password,
          assignedClasses: syncedAllocations,
        },
      },
      201,
      cors.headers
    );
  }

  if (action === 'update_account') {
    const targetId = typeof body.staffId === 'string' ? body.staffId : '';
    const { data: target } = await adminClient
      .from('staff_profiles')
      .select('*')
      .eq('id', targetId)
      .eq('school_id', actor.school_id)
      .maybeSingle();

    if (!target) {
      return jsonResponse({ success: false, error: 'Target staff profile not found.' }, 404, cors.headers);
    }

    const nextRole =
      typeof body.role === 'string' && VALID_ROLES.has(body.role) ? body.role : target.role;
    const nextStatus =
      body.status === 'active' || body.status === 'inactive' ? body.status : target.status;
    const nextUsername =
      typeof body.username === 'string' && body.username.trim()
        ? normalizeUsername(body.username)
        : target.username;
    const nextStaffCode =
      typeof body.staffCode === 'string' && body.staffCode.trim()
        ? body.staffCode.trim().toUpperCase()
        : target.staff_code;

    if (!isValidUsername(nextUsername)) {
      return jsonResponse({ success: false, error: 'Invalid username format.' }, 400, cors.headers);
    }

    let parsedAllocations: IncomingAssignedClass[] | null = null;
    try {
      parsedAllocations = parseAssignedClassesInput(body.assignedClasses);
    } catch (err: unknown) {
      return jsonResponse(
        { success: false, error: err instanceof Error ? err.message : 'Invalid class assignments.' },
        400,
        cors.headers
      );
    }

    if (
      target.role === 'admin' &&
      target.status === 'active' &&
      (nextRole !== 'admin' || nextStatus !== 'active')
    ) {
      const { count } = await adminClient
        .from('staff_profiles')
        .select('id', { count: 'exact', head: true })
        .eq('school_id', actor.school_id)
        .eq('role', 'admin')
        .eq('status', 'active')
        .neq('id', target.id);

      if (!count || count < 1) {
        return jsonResponse(
          { success: false, error: 'Cannot deactivate or demote the last active System Administrator.' },
          409,
          cors.headers
        );
      }
    }

    if (nextUsername !== target.username) {
      const { data: dupUser } = await adminClient
        .schema('gma_private')
        .from('staff_auth_identities')
        .select('staff_id')
        .eq('username', nextUsername)
        .neq('staff_id', target.id)
        .maybeSingle();

      if (dupUser) {
        return jsonResponse(
          { success: false, error: `Username "${nextUsername}" is already assigned.` },
          409,
          cors.headers
        );
      }
    }

    const updateFields = {
      full_name:
        typeof body.fullName === 'string' && body.fullName.trim()
          ? body.fullName.trim()
          : target.full_name,
      staff_code: nextStaffCode,
      username: nextUsername,
      contact_email:
        typeof body.contactEmail === 'string'
          ? body.contactEmail.trim().toLowerCase() || null
          : target.contact_email,
      phone: typeof body.phone === 'string' ? body.phone.trim() : target.phone,
      role: nextRole,
      status: nextStatus,
      updated_at: new Date().toISOString(),
    };

    const { data: updated, error: updErr } = await adminClient
      .from('staff_profiles')
      .update(updateFields)
      .eq('id', target.id)
      .select('*')
      .single();

    if (updErr || !updated) {
      const errCode = (updErr as { code?: string } | null)?.code;
      const errMsg = (updErr as { message?: string } | null)?.message || '';
      const isConflict = errCode === '23505' || errCode === 'P0001' || /last active System Administrator/i.test(errMsg);
      return jsonResponse(
        {
          success: false,
          error: isConflict
            ? errMsg || 'Username, Staff ID, or administrator invariant conflict.'
            : 'Unable to update staff governance record.',
        },
        isConflict ? 409 : 400,
        cors.headers
      );
    }

    if (nextUsername !== target.username) {
      const { error: identUpdErr } = await adminClient
        .schema('gma_private')
        .from('staff_auth_identities')
        .update({ username: nextUsername, updated_at: new Date().toISOString() })
        .eq('staff_id', target.id);

      if (identUpdErr) {
        return jsonResponse(
          { success: false, error: 'Failed to synchronize staff login username.' },
          500,
          cors.headers
        );
      }
    }

    let syncedAllocations: ValidatedAssignedClass[] = [];
    try {
      syncedAllocations = await syncStaffAllocations(
        adminClient,
        actor.school_id,
        updated.id,
        updated.role,
        parsedAllocations
      );
    } catch (allocErr: unknown) {
      return jsonResponse(
        {
          success: false,
          error:
            allocErr instanceof Error
              ? allocErr.message
              : 'Staff profile updated, but failed to persist class/subject allocations.',
        },
        400,
        cors.headers
      );
    }

    if (target.auth_user_id) {
      await adminClient.auth.admin.updateUserById(target.auth_user_id, {
        ban_duration: nextStatus === 'inactive' ? '876000h' : 'none',
        app_metadata: { role: nextRole, school_id: actor.school_id },
      });

      if (nextStatus === 'inactive' || nextRole !== target.role) {
        await adminClient
          .schema('gma_private')
          .rpc('revoke_auth_user_sessions', { p_auth_user_id: target.auth_user_id });
      }
    }

    await adminClient.from('audit_logs').insert({
      school_id: actor.school_id,
      actor_staff_id: actor.id,
      actor_name: actor.full_name,
      actor_role: actor.role,
      action: 'STAFF_GOVERNANCE_UPDATED',
      details: `Updated governance for ${updated.full_name} (${updated.username}): role=${updated.role}, status=${updated.status}.`,
      target_id: updated.id,
    });

    return jsonResponse(
      {
        success: true,
        staff: {
          id: updated.id,
          staffId: updated.staff_code,
          username: updated.username,
          fullName: updated.full_name,
          email: updated.contact_email || '',
          phone: updated.phone || '',
          role: updated.role,
          status: updated.status,
          mustChangePassword: updated.must_change_password,
          assignedClasses: syncedAllocations,
        },
      },
      200,
      cors.headers
    );
  }

  if (action === 'reset_password') {
    const targetId = typeof body.staffId === 'string' ? body.staffId : '';
    const newPassword = typeof body.newPassword === 'string' ? body.newPassword : '';
    const mustChangePassword = body.mustChangePassword !== false;

    if (newPassword.length < 10) {
      return jsonResponse(
        { success: false, error: 'Temporary password must be at least 10 characters.' },
        400,
        cors.headers
      );
    }

    const { data: target } = await adminClient
      .from('staff_profiles')
      .select('id, auth_user_id, full_name, username')
      .eq('id', targetId)
      .eq('school_id', actor.school_id)
      .maybeSingle();

    if (!target || !target.auth_user_id) {
      return jsonResponse({ success: false, error: 'Target staff account not found.' }, 404, cors.headers);
    }

    const { error: resetErr } = await adminClient.auth.admin.updateUserById(target.auth_user_id, {
      password: newPassword,
    });

    if (resetErr) {
      return jsonResponse({ success: false, error: 'Failed to update staff password in Auth.' }, 500, cors.headers);
    }

    const { error: flagErr } = await adminClient
      .from('staff_profiles')
      .update({ must_change_password: mustChangePassword, updated_at: new Date().toISOString() })
      .eq('id', target.id);

    if (flagErr) {
      return jsonResponse(
        { success: false, error: 'Password reset, but failed to update password-change gate.' },
        500,
        cors.headers
      );
    }

    // Revoke existing sessions immediately after administrative password reset
    await adminClient
      .schema('gma_private')
      .rpc('revoke_auth_user_sessions', { p_auth_user_id: target.auth_user_id });

    await adminClient.from('audit_logs').insert({
      school_id: actor.school_id,
      actor_staff_id: actor.id,
      actor_name: actor.full_name,
      actor_role: actor.role,
      action: 'STAFF_PASSWORD_RESET',
      details: `Administrator reset password and revoked active sessions for ${target.full_name} (${target.username}).`,
      target_id: target.id,
    });

    return jsonResponse({ success: true }, 200, cors.headers);
  }

  return jsonResponse({ success: false, error: 'Unsupported staff governance action.' }, 400, cors.headers);
}

if (typeof Deno !== 'undefined' && typeof Deno.serve === 'function') {
  Deno.serve((req: Request) => handleRequest(req));
}
