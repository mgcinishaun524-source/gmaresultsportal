import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const appUrl = 'http://127.0.0.1:3000';
const envText = readFileSync(new URL('../.env.local', import.meta.url), 'utf8');
const env = Object.fromEntries(
  envText
    .split(/\r?\n/)
    .filter(Boolean)
    .map(line => {
      const separator = line.indexOf('=');
      return [line.slice(0, separator), line.slice(separator + 1)];
    })
);
const supabaseUrl = new URL(env.VITE_SUPABASE_URL);
const anonKey = env.VITE_SUPABASE_ANON_KEY;

test('login route serves the application shell', async () => {
  const response = await fetch(`${appUrl}/login`);
  assert.equal(response.status, 200);
  assert.match(await response.text(), /id="root"/);
});

test('Vite serves the existing parent and staff login component', async () => {
  const response = await fetch(`${appUrl}/src/pages/public/LandingPage.tsx`);
  assert.equal(response.status, 200);
  const source = await response.text();
  assert.match(source, /Student ID/);
  assert.match(source, /Staff Sign In/);
});

test('frontend Supabase configuration targets only the isolated local API', async () => {
  assert.equal(supabaseUrl.hostname, '127.0.0.1');
  assert.equal(supabaseUrl.port, '54321');
  assert.ok(anonKey);

  const response = await fetch(`${supabaseUrl.origin}/auth/v1/health`);
  assert.equal(response.status, 200);
});

test('bootstrap Edge Function responds through the local Supabase gateway', async () => {
  const response = await fetch(`${supabaseUrl.origin}/functions/v1/bootstrap-first-admin`, {
    headers: {
      apikey: anonKey,
      Authorization: `Bearer ${anonKey}`,
      Origin: 'http://localhost:3000',
    },
  });
  assert.equal(response.status, 200);
});
