import { describe, it, expect } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';

const migrationDir = path.resolve(process.cwd(), 'supabase/migrations');

function readMigration(filename: string): string {
  return fs.readFileSync(path.join(migrationDir, filename), 'utf8');
}

// Extract a function body by finding the CREATE OR REPLACE FUNCTION line
// (not a comment reference) and slicing to the end of the dollar-quoted body.
function extractFunctionBody(sql: string, functionName: string): string {
  const marker = `CREATE OR REPLACE FUNCTION ${functionName}`;
  let searchFrom = 0;
  let start = -1;
  while (true) {
    const idx = sql.indexOf(marker, searchFrom);
    if (idx === -1) break;
    const lineStart = sql.lastIndexOf('\n', idx);
    const charBefore = lineStart === -1 ? '' : sql[lineStart];
    if (charBefore === '\n' || lineStart === -1) {
      start = idx;
      break;
    }
    searchFrom = idx + 1;
  }
  if (start === -1) return '';
  const dollarIdx = sql.indexOf('$$', start);
  const endDollar = sql.indexOf('$$;', dollarIdx) + 3;
  return sql.slice(start, endDollar);
}

// Strip SQL comment lines (lines starting with --) for destructive-statement checks
function stripSqlComments(sql: string): string {
  return sql
    .split('\n')
    .filter(line => !line.trimStart().startsWith('--'))
    .join('\n');
}

describe('Phase 3.13 — Forward Migration Remediation', () => {
  const forwardSql = readMigration(
    '202612210001_forward_migration_remediation.sql'
  );
  const baselineSql = readMigration(
    '202611230001_gma_production_core_v2.sql'
  );

  it('exists as a forward migration file', () => {
    expect(fs.existsSync(path.join(migrationDir, '202612210001_forward_migration_remediation.sql'))).toBe(true);
  });

  it('does not modify the original baseline migration', () => {
    // Baseline should still contain the original pg_catalog.current_user references
    expect(baselineSql).toContain('pg_catalog.current_user');
  });

  it('removes pg_catalog.current_user from gma_guard_published_results', () => {
    const fnBody = extractFunctionBody(forwardSql, 'public.gma_guard_published_results()');
    expect(fnBody).not.toContain('pg_catalog.current_user');
    expect(fnBody).toContain("current_setting('gma.authorized_workflow_rpc', true)");
  });

  it('removes pg_catalog.current_user from gma_guard_academic_term_publish', () => {
    const fnBody = extractFunctionBody(forwardSql, 'public.gma_guard_academic_term_publish()');
    expect(fnBody).not.toContain('pg_catalog.current_user');
    expect(fnBody).toContain("current_setting('gma.authorized_workflow_rpc', true)");
  });

  it('preserves current_setting authorized_workflow_rpc checks in both trigger functions', () => {
    const fn1 = extractFunctionBody(forwardSql, 'public.gma_guard_published_results()');
    const fn2 = extractFunctionBody(forwardSql, 'public.gma_guard_academic_term_publish()');
    expect(fn1).toContain("current_setting('gma.authorized_workflow_rpc', true)");
    expect(fn2).toContain("current_setting('gma.authorized_workflow_rpc', true)");
  });

  it('qualifies learner_id with table alias in verify_learner_pin', () => {
    const fnBody = extractFunctionBody(forwardSql, 'gma_private.verify_learner_pin(');
    expect(fnBody).toContain('FROM gma_private.learner_pin_credentials lpc');
    expect(fnBody).toContain('WHERE lpc.learner_id = v_lrn.id');
    expect(fnBody).toContain('FOR UPDATE');
  });

  it('preserves generic authentication errors in verify_learner_pin', () => {
    const fnBody = extractFunctionBody(forwardSql, 'gma_private.verify_learner_pin(');
    expect(fnBody).toContain("'Invalid Student ID or PIN.'");
    expect(fnBody).toContain("'Too many incorrect PIN attempts. Try again later.'");
  });

  it('preserves lockout protections in verify_learner_pin', () => {
    const fnBody = extractFunctionBody(forwardSql, 'gma_private.verify_learner_pin(');
    expect(fnBody).toContain("WHEN failed_attempts + 1 >= 5 THEN now() + interval '15 minutes'");
    expect(fnBody).toContain('locked_until');
  });

  it('preserves row locking (FOR UPDATE) in verify_learner_pin', () => {
    const fnBody = extractFunctionBody(forwardSql, 'gma_private.verify_learner_pin(');
    expect(fnBody).toContain('FOR UPDATE');
  });

  it('preserves NEW.updated_at := now() in both trigger functions', () => {
    const fn1 = extractFunctionBody(forwardSql, 'public.gma_guard_published_results()');
    const fn2 = extractFunctionBody(forwardSql, 'public.gma_guard_academic_term_publish()');
    expect(fn1).toContain('NEW.updated_at := now();');
    expect(fn2).toContain('NEW.updated_at := now();');
  });

  it('preserves SECURITY DEFINER and search_path on all functions', () => {
    expect(forwardSql).toContain('SECURITY DEFINER');
    expect(forwardSql).toContain("SET search_path = pg_catalog, public");
    expect(forwardSql).toContain("SET search_path = pg_catalog, public, gma_private, extensions");
  });

  it('re-applies service_role-only grants on verify_learner_pin', () => {
    expect(forwardSql).toContain('REVOKE ALL ON FUNCTION gma_private.verify_learner_pin(text, text)');
    expect(forwardSql).toContain('GRANT EXECUTE ON FUNCTION gma_private.verify_learner_pin(text, text)');
    expect(forwardSql).toContain('TO service_role');
  });

  it('contains no destructive statements (DROP, DELETE, TRUNCATE, ALTER TABLE DROP)', () => {
    const cleanSql = stripSqlComments(forwardSql);
    const destructivePattern = /\b(DROP\s+(TABLE|FUNCTION|TRIGGER|SCHEMA|INDEX)|DELETE\s+FROM|TRUNCATE|ALTER\s+TABLE\s+\w+\s+DROP)\b/i;
    expect(destructivePattern.test(cleanSql)).toBe(false);
  });

  it('does not reference pg_catalog.current_user anywhere in the forward migration', () => {
    const cleanSql = stripSqlComments(forwardSql);
    expect(cleanSql).not.toContain('pg_catalog.current_user');
  });

  it('does not drop or alter any existing tables', () => {
    const cleanSql = stripSqlComments(forwardSql);
    expect(cleanSql).not.toContain('ALTER TABLE');
    expect(cleanSql).not.toContain('DROP TABLE');
    expect(cleanSql).not.toContain('DROP FUNCTION');
    expect(cleanSql).not.toContain('DROP TRIGGER');
  });
});