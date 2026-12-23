import { createClient, type SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';
import {
  createPostgresPrivateSchemaClient,
  type PrivateSchemaClient,
} from './privateDb.ts';

export interface SupabaseClientDeps {
  adminClient?: SupabaseClient;
  anonClient?: SupabaseClient;
  privateClient?: PrivateSchemaClient;
}

export interface ParentSessionClaims {
  learnerId: string;
  schoolId: string;
  studentId: string;
  pinSessionVersion: number;
  iat: number;
  exp: number;
}

export const RATE_LIMIT_QUERY_TIMEOUT_MS = 5_000;

export interface RateLimitResult {
  blocked: boolean;
  attempts: number;
  retryAfterMinutes: number;
  unavailable?: boolean;
}

export interface LearnerPinVerificationResult {
  ok: boolean;
  reason: string | null;
  learnerId: string | null;
  schoolId: string | null;
  mustChangePin: boolean;
  pinSessionVersion: number;
  unavailable?: boolean;
}

export interface LearnerPinChangeResult {
  ok: boolean;
  reason: string | null;
  pinSessionVersion: number;
  unavailable?: boolean;
}

function logRateLimitStoreFailure(operation: string, error: unknown): void {
  const errorCode =
    error && typeof error === 'object' && 'code' in error && typeof error.code === 'string'
      ? error.code
      : '';
  const errorDiagnostic =
    error && typeof error === 'object' && 'diagnostic' in error && typeof error.diagnostic === 'string'
      ? error.diagnostic
      : '';
  let diagnostic = 'Unknown rate-limit store error';
  if (/^[0-9A-Z]{5}$/.test(errorCode)) {
    diagnostic = `Database error code ${errorCode}`;
  } else if (
    /^private database stage (driver-import|pool-initialization|connection|transaction-begin|service-role|statement-timeout|query|commit|rollback) failed$/.test(
      errorDiagnostic
    )
  ) {
    diagnostic = errorDiagnostic;
  } else if (
    error instanceof Error &&
    /^(lock read|attempt reservation|attempt reset) timed out$/.test(error.message)
  ) {
    diagnostic = error.message;
  }
  console.error(`Rate-limit ${operation} failed; denying the request. ${diagnostic}`);
}

async function awaitRateLimitQuery<T>(
  request: PromiseLike<T>,
  controller: AbortController,
  operation: string,
  timeoutMs: number
): Promise<T> {
  let timeout: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timeout = setTimeout(() => {
      controller.abort();
      reject(new Error(`${operation} timed out`));
    }, timeoutMs);
  });

  try {
    return await Promise.race([Promise.resolve(request), timeoutPromise]);
  } finally {
    if (timeout !== undefined) clearTimeout(timeout);
  }
}

function attachAbortSignal<T>(request: T, controller: AbortController): T {
  const candidate = request as T & { abortSignal?: (signal: AbortSignal) => T };
  return typeof candidate.abortSignal === 'function'
    ? candidate.abortSignal(controller.signal)
    : candidate;
}

export async function verifyLearnerPinWithTimeout(
  privateClient: PrivateSchemaClient,
  studentId: string,
  pin: string,
  timeoutMs = RATE_LIMIT_QUERY_TIMEOUT_MS
): Promise<LearnerPinVerificationResult> {
  if (!studentId || !/^\d{4}$/.test(pin) || !Number.isFinite(timeoutMs) || timeoutMs < 1) {
    return {
      ok: false,
      reason: 'Invalid Student ID or PIN.',
      learnerId: null,
      schoolId: null,
      mustChangePin: false,
      pinSessionVersion: 0,
    };
  }

  const controller = new AbortController();
  try {
    const request = attachAbortSignal(
      privateClient.rpc('verify_learner_pin', {
        p_student_id: studentId,
        p_plain_pin: pin,
      }),
      controller
    );
    const { data, error } = await awaitRateLimitQuery(
      request,
      controller,
      'learner PIN verification',
      timeoutMs
    );

    if (error) {
      console.error('Learner PIN verification failed; denying the request.', error);
      return {
        ok: false,
        reason: 'PIN verification is temporarily unavailable.',
        learnerId: null,
        schoolId: null,
        mustChangePin: false,
        pinSessionVersion: 0,
        unavailable: true,
      };
    }

    const row = Array.isArray(data) ? data[0] : data;
    if (!row || typeof row.ok !== 'boolean') {
      console.error('Learner PIN verification failed; malformed verifier response.');
      return {
        ok: false,
        reason: 'PIN verification is temporarily unavailable.',
        learnerId: null,
        schoolId: null,
        mustChangePin: false,
        pinSessionVersion: 0,
        unavailable: true,
      };
    }

    return {
      ok: row.ok,
      reason: typeof row.reason === 'string' ? row.reason : null,
      learnerId: typeof row.learner_id === 'string' ? row.learner_id : null,
      schoolId: typeof row.school_id === 'string' ? row.school_id : null,
      mustChangePin: Boolean(row.must_change_pin),
      pinSessionVersion: Number.isInteger(Number(row.pin_session_version))
        ? Number(row.pin_session_version)
        : 0,
    };
  } catch (error) {
    console.error(
      'Learner PIN verification failed; denying the request.',
      error instanceof Error ? error.message : 'Unknown verification error'
    );
    return {
      ok: false,
      reason: 'PIN verification is temporarily unavailable.',
      learnerId: null,
      schoolId: null,
      mustChangePin: false,
      pinSessionVersion: 0,
      unavailable: true,
    };
  }
}

/**
 * Reads an existing lock before credential verification. Any read error,
 * malformed response, or timeout fails closed; authentication must not proceed.
 */
export async function checkRateLimit(
  privateClient: PrivateSchemaClient,
  bucketKey: string,
  timeoutMs = RATE_LIMIT_QUERY_TIMEOUT_MS
): Promise<RateLimitResult> {
  const failClosed = (error: unknown): RateLimitResult => {
    logRateLimitStoreFailure('lock read', error);
    return {
      blocked: true,
      attempts: 0,
      retryAfterMinutes: 1,
      unavailable: true,
    };
  };

  if (!bucketKey || !Number.isFinite(timeoutMs) || timeoutMs < 1) {
    return failClosed(new Error('Invalid rate-limit configuration'));
  }

  const controller = new AbortController();
  try {
    const request = attachAbortSignal(privateClient
      .from('auth_rate_limits')
      .select('attempts, window_started_at, locked_until')
      .eq('bucket_key', bucketKey)
      .maybeSingle(), controller);
    const { data, error } = await awaitRateLimitQuery(request, controller, 'lock read', timeoutMs);

    if (error) return failClosed(error);
    if (data !== null && (typeof data !== 'object' || Array.isArray(data))) {
      return failClosed(new Error('Malformed rate-limit response'));
    }

    if (!data?.locked_until) return { blocked: false, attempts: 0, retryAfterMinutes: 0 };

    const lockTs = new Date(data.locked_until).getTime();
    if (!Number.isFinite(lockTs)) return failClosed(new Error('Malformed rate-limit lock timestamp'));
    if (lockTs <= Date.now()) return { blocked: false, attempts: 0, retryAfterMinutes: 0 };

    return {
      blocked: true,
      attempts: Number(data.attempts || 0),
      retryAfterMinutes: Math.max(1, Math.ceil((lockTs - Date.now()) / 60000)),
    };
  } catch (error) {
    return failClosed(error);
  }
}

export async function checkRateLimits(
  privateClient: PrivateSchemaClient,
  bucketKeys: readonly string[],
  timeoutMs = RATE_LIMIT_QUERY_TIMEOUT_MS
): Promise<RateLimitResult[]> {
  const unavailable = (): RateLimitResult[] =>
    bucketKeys.map(() => ({
      blocked: true,
      attempts: 0,
      retryAfterMinutes: 1,
      unavailable: true,
    }));
  const failClosed = (error: unknown): RateLimitResult[] => {
    logRateLimitStoreFailure('lock read', error);
    return unavailable();
  };

  if (
    bucketKeys.length === 0 ||
    bucketKeys.some(bucketKey => !bucketKey) ||
    !Number.isFinite(timeoutMs) ||
    timeoutMs < 1
  ) {
    return failClosed(new Error('Invalid rate-limit configuration'));
  }

  const requestedKeys = new Set(bucketKeys);
  const controller = new AbortController();
  try {
    const request = attachAbortSignal(
      privateClient
        .from('auth_rate_limits')
        .select('bucket_key, attempts, window_started_at, locked_until')
        .in('bucket_key', Array.from(requestedKeys)),
      controller
    );
    const { data, error } = await awaitRateLimitQuery(
      request,
      controller,
      'lock read',
      timeoutMs
    );

    if (error) return failClosed(error);
    if (!Array.isArray(data)) {
      return failClosed(new Error('Malformed rate-limit response'));
    }

    const rowsByKey = new Map<string, Record<string, unknown>>();
    for (const row of data) {
      if (
        !row ||
        typeof row !== 'object' ||
        Array.isArray(row) ||
        typeof row.bucket_key !== 'string' ||
        !requestedKeys.has(row.bucket_key) ||
        rowsByKey.has(row.bucket_key)
      ) {
        return failClosed(new Error('Malformed rate-limit response'));
      }
      rowsByKey.set(row.bucket_key, row);
    }

    const results: RateLimitResult[] = [];
    for (const bucketKey of bucketKeys) {
      const row = rowsByKey.get(bucketKey);
      if (!row?.locked_until) {
        results.push({ blocked: false, attempts: 0, retryAfterMinutes: 0 });
        continue;
      }

      const lockTs =
        row.locked_until instanceof Date
          ? row.locked_until.getTime()
          : new Date(String(row.locked_until)).getTime();
      if (!Number.isFinite(lockTs)) {
        return failClosed(new Error('Malformed rate-limit lock timestamp'));
      }
      if (lockTs <= Date.now()) {
        results.push({ blocked: false, attempts: 0, retryAfterMinutes: 0 });
        continue;
      }

      results.push({
        blocked: true,
        attempts: Number(row.attempts || 0),
        retryAfterMinutes: Math.max(1, Math.ceil((lockTs - Date.now()) / 60000)),
      });
    }
    return results;
  } catch (error) {
    return failClosed(error);
  }
}

export function getSupabaseClients(deps?: SupabaseClientDeps): {
  adminClient: SupabaseClient;
  anonClient: SupabaseClient;
  privateClient: PrivateSchemaClient;
} {
  if (deps?.adminClient && deps?.anonClient && deps?.privateClient) {
    return {
      adminClient: deps.adminClient,
      anonClient: deps.anonClient,
      privateClient: deps.privateClient,
    };
  }

  const url = Deno.env.get('SUPABASE_URL') || '';
  const serviceKey =
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || readDefaultApiKey('SUPABASE_SECRET_KEYS');
  const anonKey =
    Deno.env.get('SUPABASE_ANON_KEY') || readDefaultApiKey('SUPABASE_PUBLISHABLE_KEYS');
  const gmaPrivateDatabaseUrl = Deno.env.get('GMA_PRIVATE_DB_URL') || '';
  const databaseUrl = gmaPrivateDatabaseUrl || Deno.env.get('SUPABASE_DB_URL') || '';
  const databaseUrlSource = gmaPrivateDatabaseUrl ? 'GMA_PRIVATE_DB_URL' : 'SUPABASE_DB_URL';

  if (!url || !serviceKey || !anonKey || !databaseUrl) {
    throw new Error('Missing required Supabase server environment variables.');
  }

  const clientOpts = {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
      detectSessionInUrl: false,
    },
  };

  return {
    adminClient: deps?.adminClient || createClient(url, serviceKey, clientOpts),
    anonClient: deps?.anonClient || createClient(url, anonKey, clientOpts),
    privateClient:
      deps?.privateClient ||
      createPostgresPrivateSchemaClient(databaseUrl, {
        source: databaseUrlSource,
        projectRef: new URL(url).hostname.split('.')[0],
      }),
  };
}

function readDefaultApiKey(name: 'SUPABASE_SECRET_KEYS' | 'SUPABASE_PUBLISHABLE_KEYS'): string {
  const raw = Deno.env.get(name);
  if (!raw) return '';

  try {
    const keys = JSON.parse(raw) as Record<string, unknown>;
    return typeof keys.default === 'string' ? keys.default : '';
  } catch {
    return '';
  }
}

export async function sha256Bytes(input: string): Promise<Uint8Array> {
  const data = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return new Uint8Array(digest);
}

export async function sha256Hex(input: string): Promise<string> {
  const bytes = await sha256Bytes(input);
  return Array.from(bytes)
    .map(b => b.toString(16).padStart(2, '0'))
    .join('');
}

/**
 * Constant-time string comparison using fixed-length SHA-256 digests so
 * secret length differences never short-circuit or create timing oracles.
 */
export async function timingSafeEqualStrings(a: string, b: string): Promise<boolean> {
  if (!a || !b) {
    // Still hash dummy buffers to minimize branch timing skew
    await sha256Bytes(a || '');
    await sha256Bytes(b || '');
    return false;
  }

  const [digestA, digestB] = await Promise.all([sha256Bytes(a), sha256Bytes(b)]);
  let diff = 0;
  for (let i = 0; i < digestA.length; i++) {
    diff |= digestA[i] ^ digestB[i];
  }
  return diff === 0;
}

/**
 * Extracts client IP only from one server-configured trusted proxy header.
 * The hosting ingress must overwrite that header before this function is exposed.
 * Until verified and configured, callers receive the shared "unknown" bucket.
 */
export function extractClientIp(req: Request): string {
  const trustedHeaderSetting =
    (typeof Deno !== 'undefined'
      ? Deno.env.get('GMA_TRUSTED_PROXY_IP_HEADER')
      : undefined)?.trim().toLowerCase() || '';
  if (!trustedHeaderSetting || trustedHeaderSetting.includes(',')) return 'unknown';

  const allowedHeaders = new Set([
    'cf-connecting-ip',
    'x-real-ip',
    'x-forwarded-for',
  ]);
  if (!allowedHeaders.has(trustedHeaderSetting)) return 'unknown';

  const headerValue = req.headers.get(trustedHeaderSetting)?.trim();
  if (!headerValue) return 'unknown';

  if (trustedHeaderSetting === 'x-forwarded-for') {
    const hops = headerValue.split(',').map(value => value.trim()).filter(Boolean);
    const rightmost = hops[hops.length - 1];
    return isValidClientIp(rightmost) ? rightmost : 'unknown';
  }

  return !headerValue.includes(',') && isValidClientIp(headerValue) ? headerValue : 'unknown';
}

function isValidClientIp(value: string | undefined): value is string {
  if (!value) return false;
  if (/\s/.test(value) || value.length > 45) return false;

  const ipv4 = value.split('.');
  if (ipv4.length === 4) {
    return ipv4.every(part => /^\d{1,3}$/.test(part) && Number(part) >= 0 && Number(part) <= 255);
  }

  return /^[0-9a-fA-F:.]+:[0-9a-fA-F:.]+$/.test(value) ||
    /^[0-9a-fA-F]+:[0-9a-fA-F:.]*$/.test(value);
}

/**
 * Atomically reserves an authentication attempt in PostgreSQL. `maxAttempts`
 * is the number of attempts allowed; the following request is blocked.
 * Store errors, malformed responses, and timeouts all deny authentication.
 */
export async function consumeRateLimit(
  privateClient: PrivateSchemaClient,
  bucketKey: string,
  scope: string,
  maxAttempts = 5,
  lockMinutes = 15,
  timeoutMs = RATE_LIMIT_QUERY_TIMEOUT_MS
): Promise<RateLimitResult> {
  const failClosed = (error: unknown): RateLimitResult => {
    logRateLimitStoreFailure('attempt reservation', error);
    return {
      blocked: true,
      attempts: Math.max(1, maxAttempts),
      retryAfterMinutes: Math.max(1, lockMinutes),
      unavailable: true,
    };
  };

  if (
    !Number.isInteger(maxAttempts) ||
    maxAttempts < 1 ||
    !Number.isInteger(lockMinutes) ||
    lockMinutes < 1 ||
    !Number.isFinite(timeoutMs) ||
    timeoutMs < 1
  ) {
    return failClosed(new Error('Invalid rate-limit configuration'));
  }

  const controller = new AbortController();
  try {
    const request = attachAbortSignal(privateClient
      .rpc('consume_rate_limit', {
        p_bucket_key: bucketKey,
        p_scope: scope,
        p_max_attempts: maxAttempts,
        p_lock_minutes: lockMinutes,
      }), controller);
    const { data, error } = await awaitRateLimitQuery(request, controller, 'attempt reservation', timeoutMs);

    if (error) return failClosed(error);

    const row = Array.isArray(data) ? data[0] : data;
    const attempts = Number(row?.attempts);
    const retryAfterMinutes = Number(row?.retry_after_minutes);
    if (
      typeof row?.blocked !== 'boolean' ||
      !Number.isInteger(attempts) ||
      attempts < 0 ||
      !Number.isFinite(retryAfterMinutes) ||
      retryAfterMinutes < 0
    ) {
      return failClosed(new Error('Malformed rate-limit response'));
    }

    return {
      blocked: row.blocked,
      attempts,
      retryAfterMinutes,
    };
  } catch (error) {
    return failClosed(error);
  }
}

export async function changeLearnerPinWithTimeout(
  privateClient: PrivateSchemaClient,
  learnerId: string,
  schoolId: string,
  oldPin: string,
  newPin: string,
  timeoutMs = RATE_LIMIT_QUERY_TIMEOUT_MS
): Promise<LearnerPinChangeResult> {
  if (
    !learnerId ||
    !schoolId ||
    !/^\d{4}$/.test(oldPin) ||
    !/^\d{4}$/.test(newPin) ||
    oldPin === newPin
  ) {
    return {
      ok: false,
      reason: 'Invalid PIN change request.',
      pinSessionVersion: 0,
    };
  }

  const controller = new AbortController();
  try {
    const request = attachAbortSignal(
      privateClient.rpc('change_learner_pin', {
        p_learner_id: learnerId,
        p_school_id: schoolId,
        p_old_pin: oldPin,
        p_new_pin: newPin,
      }),
      controller
    );
    const { data, error } = await awaitRateLimitQuery(
      request,
      controller,
      'learner PIN change',
      timeoutMs
    );

    if (error) {
      console.error('Learner PIN change failed; denying the operation.', error);
      return {
        ok: false,
        reason: 'PIN change is temporarily unavailable.',
        pinSessionVersion: 0,
        unavailable: true,
      };
    }

    const row = Array.isArray(data) ? data[0] : data;
    if (!row || typeof row.ok !== 'boolean') {
      console.error('Learner PIN change failed; malformed verifier response.');
      return {
        ok: false,
        reason: 'PIN change is temporarily unavailable.',
        pinSessionVersion: 0,
        unavailable: true,
      };
    }

    return {
      ok: row.ok,
      reason: typeof row.reason === 'string' ? row.reason : null,
      pinSessionVersion: Number.isInteger(Number(row.pin_session_version))
        ? Number(row.pin_session_version)
        : 0,
    };
  } catch (error) {
    console.error(
      'Learner PIN change failed; denying the operation.',
      error instanceof Error ? error.message : 'Unknown PIN change error'
    );
    return {
      ok: false,
      reason: 'PIN change is temporarily unavailable.',
      pinSessionVersion: 0,
      unavailable: true,
    };
  }
}

export async function clearRateLimit(
  privateClient: PrivateSchemaClient,
  bucketKey: string,
  timeoutMs = RATE_LIMIT_QUERY_TIMEOUT_MS
): Promise<boolean> {
  const controller = new AbortController();
  try {
    const request = attachAbortSignal(privateClient
      .from('auth_rate_limits')
      .delete()
      .eq('bucket_key', bucketKey), controller);
    const { error } = await awaitRateLimitQuery(request, controller, 'attempt reset', timeoutMs);
    if (error) {
      logRateLimitStoreFailure('attempt reset', error);
      return false;
    }
    return true;
  } catch (error) {
    logRateLimitStoreFailure('attempt reset', error);
    return false;
  }
}

export function normalizeUsername(raw: unknown): string {
  return typeof raw === 'string' ? raw.trim().toLowerCase() : '';
}

export function isValidUsername(username: string): boolean {
  return /^[a-z0-9._-]{3,32}$/.test(username);
}

export function buildInternalAuthEmail(schoolCode: string, staffUuid: string): string {
  const domain = (Deno.env.get('GMA_INTERNAL_AUTH_DOMAIN') || 'auth.gma.internal').trim().toLowerCase();
  const cleanCode = schoolCode.toLowerCase().replace(/[^a-z0-9-]/g, '');
  return `staff.${cleanCode}.${staffUuid}@${domain}`;
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(encoded: string): Uint8Array {
  const padded = encoded.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((encoded.length + 3) % 4);
  const binary = atob(padded);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function getParentSessionSecret(): string {
  const secret = (Deno.env.get('GMA_PARENT_SESSION_SECRET') || '').trim();
  if (secret.length < 24) {
    throw new Error('GMA_PARENT_SESSION_SECRET must be configured with at least 24 characters.');
  }
  return secret;
}

async function hmacSha256Sign(payloadB64: string, secret: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const signature = await crypto.subtle.sign('HMAC', key, enc.encode(payloadB64));
  return toBase64Url(new Uint8Array(signature));
}

export async function signParentSessionToken(
  claims: Omit<ParentSessionClaims, 'iat' | 'exp'>,
  ttlSeconds = 1800
): Promise<string> {
  const secret = getParentSessionSecret();
  const nowSec = Math.floor(Date.now() / 1000);
  const payload: ParentSessionClaims = {
    learnerId: claims.learnerId,
    schoolId: claims.schoolId,
    studentId: claims.studentId,
    pinSessionVersion: claims.pinSessionVersion,
    iat: nowSec,
    exp: nowSec + ttlSeconds,
  };
  const payloadB64 = toBase64Url(new TextEncoder().encode(JSON.stringify(payload)));
  const sigB64 = await hmacSha256Sign(payloadB64, secret);
  return `${payloadB64}.${sigB64}`;
}

export async function verifyParentSessionToken(
  token: string
): Promise<{ valid: true; claims: ParentSessionClaims } | { valid: false; error: string }> {
  let secret: string;
  try {
    secret = getParentSessionSecret();
  } catch {
    return { valid: false, error: 'Parent session verification is not configured on server.' };
  }

  const trimmed = token.trim();
  const dotIdx = trimmed.indexOf('.');
  if (dotIdx <= 0 || dotIdx === trimmed.length - 1 || trimmed.indexOf('.', dotIdx + 1) !== -1) {
    return { valid: false, error: 'Invalid parent session token format.' };
  }

  const payloadB64 = trimmed.slice(0, dotIdx);
  const suppliedSigB64 = trimmed.slice(dotIdx + 1);
  const expectedSigB64 = await hmacSha256Sign(payloadB64, secret);

  if (!(await timingSafeEqualStrings(suppliedSigB64, expectedSigB64))) {
    return { valid: false, error: 'Invalid or tampered parent session token.' };
  }

  try {
    const parsed = JSON.parse(new TextDecoder().decode(fromBase64Url(payloadB64))) as Partial<ParentSessionClaims>;
    const nowSec = Math.floor(Date.now() / 1000);
    if (
      typeof parsed.learnerId !== 'string' ||
      typeof parsed.schoolId !== 'string' ||
      typeof parsed.studentId !== 'string' ||
      !Number.isInteger(parsed.pinSessionVersion) ||
      typeof parsed.exp !== 'number' ||
      parsed.exp <= nowSec
    ) {
      return { valid: false, error: 'Parent session token has expired or is malformed.' };
    }
    return {
      valid: true,
      claims: {
        learnerId: parsed.learnerId,
        schoolId: parsed.schoolId,
        studentId: parsed.studentId,
        pinSessionVersion: parsed.pinSessionVersion as number,
        iat: Number(parsed.iat || 0),
        exp: parsed.exp,
      },
    };
  } catch {
    return { valid: false, error: 'Unable to parse parent session token.' };
  }
}

export async function validateParentSessionCurrent(
  adminClient: SupabaseClient,
  privateClient: PrivateSchemaClient,
  claims: ParentSessionClaims
): Promise<{ valid: true } | { valid: false; error: string }> {
  const { data: learner, error: learnerError } = await adminClient
    .from('learners')
    .select('id, student_id, school_id, status')
    .eq('id', claims.learnerId)
    .eq('school_id', claims.schoolId)
    .maybeSingle();

  if (learnerError) {
    return { valid: false, error: 'Unable to validate parent session.' };
  }
  if (!learner || learner.status !== 'active' || learner.student_id !== claims.studentId) {
    return { valid: false, error: 'Parent session is no longer valid.' };
  }

  const { data: credential, error: credentialError } = await privateClient
    .from('learner_pin_credentials')
    .select('pin_session_version')
    .eq('learner_id', claims.learnerId)
    .eq('school_id', claims.schoolId)
    .maybeSingle();

  if (credentialError) {
    return { valid: false, error: 'Unable to validate parent session.' };
  }
  if (!credential) {
    return { valid: false, error: 'Parent session is no longer valid.' };
  }

  const currentVersion = Number(credential.pin_session_version);
  if (!Number.isInteger(currentVersion) || currentVersion !== claims.pinSessionVersion) {
    return { valid: false, error: 'Parent session was revoked. Please sign in again.' };
  }

  return { valid: true };
}
