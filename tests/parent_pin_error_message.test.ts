import { describe, expect, it } from 'bun:test';
import { getSupabaseFunctionErrorMessage } from '../src/services/api/portalDataBoundary';

describe('Supabase Edge Function error messages', () => {
  it('extracts the safe message returned by a failed Edge Function', async () => {
    const error = {
      message: 'Edge Function returned a non-2xx status code',
      context: new Response(JSON.stringify({ error: 'Current PIN is incorrect.' }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      }),
    };

    await expect(getSupabaseFunctionErrorMessage(error)).resolves.toBe(
      'Current PIN is incorrect.'
    );
  });

  it('returns undefined when the error has no JSON response body', async () => {
    await expect(
      getSupabaseFunctionErrorMessage(new Error('Network request failed'))
    ).resolves.toBeUndefined();
  });
});
