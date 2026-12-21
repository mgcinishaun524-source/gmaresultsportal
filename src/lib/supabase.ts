/**
 * Central Supabase Client Module — Growing Minds Academy Results Portal
 *
 * Security & Configuration Rules:
 * - Reads ONLY public/client-safe environment variables (`VITE_SUPABASE_URL` and
 *   `VITE_SUPABASE_ANON_KEY`, with optional `VITE_SUPABASE_PUBLISHABLE_KEY` fallback).
 * - NEVER read, embed, or expose a Supabase `service_role` or secret key in frontend code.
 * - Handles missing or placeholder configuration gracefully without crashing the portal.
 */

import { createClient, type SupabaseClient } from '@supabase/supabase-js';

export interface SupabaseConfigurationStatus {
  configured: boolean;
  hasUrl: boolean;
  hasAnonKey: boolean;
  reason?: string;
}

const rawUrl = (import.meta.env.VITE_SUPABASE_URL ?? '').trim();
const rawAnonKey = (
  import.meta.env.VITE_SUPABASE_ANON_KEY ??
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ??
  ''
).trim();

function isValidHttpUrl(value: string): boolean {
  if (!value) return false;
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function isPlaceholderValue(value: string): boolean {
  const upper = value.toUpperCase();
  return (
    !value ||
    upper.includes('YOUR_SUPABASE') ||
    upper.includes('YOUR-PROJECT') ||
    upper === 'MY_SUPABASE_URL' ||
    upper === 'MY_SUPABASE_ANON_KEY'
  );
}

const hasValidUrl = isValidHttpUrl(rawUrl) && !isPlaceholderValue(rawUrl);
const hasValidKey = rawAnonKey.length > 0 && !isPlaceholderValue(rawAnonKey);

export const isSupabaseConfigured: boolean = hasValidUrl && hasValidKey;

export const supabase: SupabaseClient | null = isSupabaseConfigured
  ? createClient(rawUrl, rawAnonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
        storageKey: 'gma_supabase_auth_token',
      },
    })
  : null;

export function getSupabaseStatus(): SupabaseConfigurationStatus {
  if (isSupabaseConfigured) {
    return {
      configured: true,
      hasUrl: true,
      hasAnonKey: true,
    };
  }

  let reason = 'Supabase environment variables are not configured; running in local browser persistence mode.';
  if (rawUrl && !hasValidUrl) {
    reason = 'VITE_SUPABASE_URL is missing a valid http(s) URL or still holds a placeholder value.';
  } else if (rawAnonKey && !hasValidKey) {
    reason = 'VITE_SUPABASE_ANON_KEY still holds a placeholder value.';
  }

  return {
    configured: false,
    hasUrl: hasValidUrl,
    hasAnonKey: hasValidKey,
    reason,
  };
}

export function getSupabaseClient(): SupabaseClient {
  if (!supabase) {
    const status = getSupabaseStatus();
    throw new Error(status.reason || 'Supabase client is not configured.');
  }
  return supabase;
}
