import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';
import type { PrivatePostgresPool } from './postgresPool.ts';

export type PrivateSchemaClient = ReturnType<SupabaseClient['schema']>;

export interface PrivateSqlResult {
  rows: Record<string, unknown>[];
  rowCount: number;
}

export type PrivateSqlExecutor = (
  query: string,
  args: unknown[]
) => Promise<PrivateSqlResult>;

interface PrivateDatabaseError {
  message: string;
  code?: string;
  diagnostic?: string;
}

interface PrivateDatabaseStageError extends Error {
  code?: string;
  diagnostic: string;
}

const PRIVATE_DB_CONNECTION_TIMEOUT_MS = 4_000;
let privateDatabaseConfigLogged = false;

interface PrivateDatabaseConnectionOptions {
  source: 'GMA_PRIVATE_DB_URL' | 'SUPABASE_DB_URL';
  projectRef: string;
}

interface PrivateQueryResult<T> {
  data: T | null;
  error: PrivateDatabaseError | null;
}

const PRIVATE_TABLE_COLUMNS: Record<string, readonly string[]> = {
  system_bootstrap_state: [
    'singleton_key',
    'school_id',
    'first_admin_staff_id',
    'locked_by_auth_user_id',
    'bootstrapped_at',
    'is_locked',
  ],
  staff_auth_identities: [
    'staff_id',
    'school_id',
    'auth_user_id',
    'username',
    'internal_auth_email',
    'created_at',
    'updated_at',
  ],
  learner_pin_credentials: [
    'learner_id',
    'school_id',
    'pin_hash',
    'must_change_pin',
    'pin_session_version',
    'failed_attempts',
    'locked_until',
    'last_rotated_at',
    'updated_by_staff_id',
  ],
  auth_rate_limits: [
    'bucket_key',
    'scope',
    'attempts',
    'window_started_at',
    'locked_until',
    'updated_at',
  ],
};

const PRIVATE_RPC_ARGUMENTS: Record<string, readonly string[]> = {
  consume_rate_limit: ['p_bucket_key', 'p_scope', 'p_max_attempts', 'p_lock_minutes'],
  set_learner_pin: ['p_learner_id', 'p_plain_pin', 'p_actor_staff_id', 'p_must_change'],
  change_learner_pin: ['p_learner_id', 'p_school_id', 'p_old_pin', 'p_new_pin'],
  verify_learner_pin: ['p_student_id', 'p_plain_pin'],
  revoke_auth_user_sessions: ['p_auth_user_id'],
};

const VOID_PRIVATE_RPCS = new Set(['set_learner_pin', 'revoke_auth_user_sessions']);

function quoteAllowedIdentifier(value: string, allowed: readonly string[]): string {
  if (!allowed.includes(value)) {
    throw new Error('Unsupported private database identifier.');
  }
  return `"${value}"`;
}

function stageDatabaseError(error: unknown, stage: string): PrivateDatabaseStageError {
  const wrapped = new Error(
    error instanceof Error ? error.message : 'Private database query failed.'
  ) as PrivateDatabaseStageError;
  wrapped.name = error instanceof Error ? error.name : 'Error';
  wrapped.diagnostic = `private database stage ${stage} failed`;

  if (
    error &&
    typeof error === 'object' &&
    'code' in error &&
    typeof error.code === 'string' &&
    /^[0-9A-Z]{5}$/.test(error.code)
  ) {
    wrapped.code = error.code;
  }
  return wrapped;
}

export function ensurePostgresSslMode(connectionString: string): string {
  let connectionUrl: URL;
  try {
    connectionUrl = new URL(connectionString);
  } catch {
    throw new Error('Private database connection URL is invalid.');
  }
  if (connectionUrl.protocol !== 'postgres:' && connectionUrl.protocol !== 'postgresql:') {
    throw new Error('Private database connection URL must use PostgreSQL.');
  }
  connectionUrl.searchParams.set('sslmode', 'require');
  return connectionUrl.toString();
}

function logPrivateDatabaseConfiguration(
  connectionString: string,
  options: PrivateDatabaseConnectionOptions
): void {
  if (privateDatabaseConfigLogged) return;
  privateDatabaseConfigLogged = true;

  try {
    const connectionUrl = new URL(connectionString);
    const username = decodeURIComponent(connectionUrl.username);
    const expectedUsername = `postgres.${options.projectRef}`;
    const safeSslModes = new Set(['disable', 'prefer', 'require', 'verify-ca', 'verify-full']);
    const requestedSslMode = connectionUrl.searchParams.get('sslmode') || '';
    const usernameFormat =
      username === expectedUsername
        ? 'shared-pooler username matches project'
        : username === 'postgres'
          ? 'postgres username'
          : /^postgres\.[a-z0-9]+$/i.test(username)
            ? 'shared-pooler username has a different project ref'
            : 'other username format';

    console.warn(
      '[private-db] Connection metadata',
      JSON.stringify({
        source: options.source,
        host: connectionUrl.hostname,
        port: Number(connectionUrl.port || '5432'),
        sharedPoolerHost: /\.pooler\.supabase\.com$/i.test(connectionUrl.hostname),
        apSoutheast2PoolerHost: /^aws-\d+-ap-southeast-2\.pooler\.supabase\.com$/i.test(
          connectionUrl.hostname
        ),
        usernameFormat,
        database: connectionUrl.pathname.replace(/^\//, ''),
        passwordPresent: Boolean(connectionUrl.password),
        sslMode: safeSslModes.has(requestedSslMode) ? requestedSslMode : 'unspecified-or-invalid',
      })
    );
  } catch {
    console.error('[private-db] Connection metadata could not be parsed; credentials were not logged.');
  }
}

function logPrivateDatabaseConnectionError(error: unknown): void {
  const message = error instanceof Error ? error.message.toLowerCase() : '';
  const classification =
    /tenant or user not found|unknown tenant/.test(message)
      ? 'pooler-tenant-or-user-not-found'
      : /password authentication failed|invalid password|authentication failed/.test(message)
        ? 'database-authentication-rejected'
        : /database .* does not exist/.test(message)
          ? 'database-name-not-found'
          : /ssl|tls|certificate/.test(message)
            ? 'tls-negotiation-failed'
            : 'postgres-server-rejected-connection';
  const errorName =
    error instanceof Error && /^[A-Za-z][A-Za-z0-9]{0,39}$/.test(error.name)
      ? error.name
      : 'UnknownError';
  const errorCode =
    error &&
    typeof error === 'object' &&
    'code' in error &&
    typeof error.code === 'string' &&
    (/^[0-9A-Z]{5}$/.test(error.code) ||
      /^(ECONNREFUSED|ECONNRESET|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|ERR_INVALID_URL)$/.test(error.code))
      ? error.code
      : 'none';
  console.error(
    `[private-db] PostgreSQL connect rejected; type=${errorName}; code=${errorCode}; category=${classification}`
  );
}

async function connectWithTimeout(
  pool: PrivatePostgresPool
): Promise<Awaited<ReturnType<PrivatePostgresPool['connect']>>> {
  const connectionAttempt = pool.connect();
  void connectionAttempt.catch(logPrivateDatabaseConnectionError);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(
      () => reject(new Error('Private database connection timed out.')),
      PRIVATE_DB_CONNECTION_TIMEOUT_MS
    );
  });
  try {
    return await Promise.race([connectionAttempt, timeout]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

function safeDatabaseError(error: unknown): PrivateDatabaseError {
  if (error && typeof error === 'object' && 'diagnostic' in error) {
    const diagnostic = (error as { diagnostic?: unknown }).diagnostic;
    if (
      typeof diagnostic === 'string' &&
      /^private database stage (driver-import|pool-initialization|connection|transaction-begin|service-role|statement-timeout|query|commit|rollback) failed$/.test(
        diagnostic
      )
    ) {
      const code =
        'code' in error &&
        typeof error.code === 'string' &&
        /^[0-9A-Z]{5}$/.test(error.code)
          ? error.code
          : undefined;
      return {
        message: 'Private database query failed.',
        ...(code ? { code } : {}),
        diagnostic,
      };
    }
  }
  if (error && typeof error === 'object' && 'code' in error) {
    const code = (error as { code?: unknown }).code;
    if (typeof code === 'string' && /^[0-9A-Z]{5}$/.test(code)) {
      return { message: 'Private database query failed.', code };
    }
  }
  return { message: 'Private database query failed.' };
}

class PrivateTableQuery {
  private operation: 'select' | 'insert' | 'update' | 'delete' | null = null;
  private columns = '*';
  private payload: Record<string, unknown> | null = null;
  private readonly filters: Array<{
    column: string;
    operator: '=' | '<>' | 'in';
    value: unknown;
  }> = [];

  constructor(
    private readonly table: string,
    private readonly executeSql: PrivateSqlExecutor
  ) {}

  select(columns = '*'): this {
    this.operation = 'select';
    this.columns = columns;
    return this;
  }

  insert(values: Record<string, unknown>): this {
    this.operation = 'insert';
    this.payload = values;
    return this;
  }

  update(values: Record<string, unknown>): this {
    this.operation = 'update';
    this.payload = values;
    return this;
  }

  delete(): this {
    this.operation = 'delete';
    return this;
  }

  eq(column: string, value: unknown): this {
    this.filters.push({ column, operator: '=', value });
    return this;
  }

  neq(column: string, value: unknown): this {
    this.filters.push({ column, operator: '<>', value });
    return this;
  }

  in(column: string, values: unknown[]): this {
    this.filters.push({ column, operator: 'in', value: values });
    return this;
  }

  async maybeSingle(): Promise<PrivateQueryResult<Record<string, unknown>>> {
    const result = await this.run(true);
    if (result.error) return result;
    const rows = Array.isArray(result.data) ? result.data : [];
    if (rows.length > 1) {
      return { data: null, error: { message: 'Multiple rows returned.', code: 'PGRST116' } };
    }
    return { data: rows[0] ?? null, error: null };
  }

  async single(): Promise<PrivateQueryResult<Record<string, unknown>>> {
    const result = await this.run(true);
    if (result.error) return result;
    const rows = Array.isArray(result.data) ? result.data : [];
    if (rows.length !== 1) {
      return { data: null, error: { message: 'Expected one row.', code: 'PGRST116' } };
    }
    return { data: rows[0], error: null };
  }

  then<TResult1 = PrivateQueryResult<Record<string, unknown>[] | null>, TResult2 = never>(
    onfulfilled?: ((value: PrivateQueryResult<Record<string, unknown>[] | null>) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null
  ): Promise<TResult1 | TResult2> {
    return this.run(false).then(onfulfilled, onrejected);
  }

  private async run(single: boolean): Promise<PrivateQueryResult<Record<string, unknown>[] | null>> {
    try {
      const allowedColumns = PRIVATE_TABLE_COLUMNS[this.table];
      if (!allowedColumns) {
        throw new Error('Unsupported private database table.');
      }

      const args: unknown[] = [];
      const buildWhereClause = (): string => {
        const filters = this.filters.map(filter => {
          const column = quoteAllowedIdentifier(filter.column, allowedColumns);
          if (filter.operator === 'in') {
            const values = Array.isArray(filter.value) ? filter.value : [];
            if (values.length === 0) return 'FALSE';
            const placeholders = values.map(value => {
              args.push(value);
              return `$${args.length}`;
            });
            return `${column} IN (${placeholders.join(', ')})`;
          }
          args.push(filter.value);
          return `${column} ${filter.operator} $${args.length}`;
        });
        return filters.length > 0 ? ` WHERE ${filters.join(' AND ')}` : '';
      };
      let query: string;

      if (this.operation === 'select') {
        const selectedColumns =
          this.columns === '*'
            ? '*'
            : this.columns
                .split(',')
                .map(column => quoteAllowedIdentifier(column.trim(), allowedColumns))
                .join(', ');
        const whereClause = buildWhereClause();
        query = `SELECT ${selectedColumns} FROM gma_private.${quoteAllowedIdentifier(this.table, Object.keys(PRIVATE_TABLE_COLUMNS))}${whereClause}${single ? ' LIMIT 2' : ''}`;
      } else if (this.operation === 'insert' && this.payload) {
        const entries = Object.entries(this.payload);
        if (entries.length === 0) throw new Error('Private insert requires values.');
        const columns = entries.map(([column]) => quoteAllowedIdentifier(column, allowedColumns));
        const placeholders = entries.map(([, value]) => {
          args.push(value);
          return `$${args.length}`;
        });
        query = `INSERT INTO gma_private.${quoteAllowedIdentifier(this.table, Object.keys(PRIVATE_TABLE_COLUMNS))} (${columns.join(', ')}) VALUES (${placeholders.join(', ')})`;
      } else if (this.operation === 'update' && this.payload) {
        if (this.filters.length === 0) throw new Error('Private update requires a filter.');
        const assignments = Object.entries(this.payload).map(([column, value]) => {
          args.push(value);
          return `${quoteAllowedIdentifier(column, allowedColumns)} = $${args.length}`;
        });
        if (assignments.length === 0) throw new Error('Private update requires values.');
        const whereClause = buildWhereClause();
        query = `UPDATE gma_private.${quoteAllowedIdentifier(this.table, Object.keys(PRIVATE_TABLE_COLUMNS))} SET ${assignments.join(', ')}${whereClause}`;
      } else if (this.operation === 'delete') {
        if (this.filters.length === 0) throw new Error('Private delete requires a filter.');
        const whereClause = buildWhereClause();
        query = `DELETE FROM gma_private.${quoteAllowedIdentifier(this.table, Object.keys(PRIVATE_TABLE_COLUMNS))}${whereClause}`;
      } else {
        throw new Error('Private database operation is not configured.');
      }

      const result = await this.executeSql(query, args);
      return {
        data: this.operation === 'select' ? result.rows : null,
        error: null,
      };
    } catch (error) {
      return { data: null, error: safeDatabaseError(error) };
    }
  }
}

export function createPrivateSchemaClient(executeSql: PrivateSqlExecutor): PrivateSchemaClient {
  const client = {
    from(table: string) {
      if (!Object.hasOwn(PRIVATE_TABLE_COLUMNS, table)) {
        throw new Error('Unsupported private database table.');
      }
      return new PrivateTableQuery(table, executeSql);
    },
    async rpc(functionName: string, args: Record<string, unknown> = {}) {
      const parameters = PRIVATE_RPC_ARGUMENTS[functionName];
      if (!parameters) {
        return { data: null, error: { message: 'Unsupported private database function.' } };
      }
      if (parameters.some(parameter => !Object.hasOwn(args, parameter))) {
        return { data: null, error: { message: 'Required private database argument is missing.' } };
      }

      const values = parameters.map(parameter => args[parameter]);
      const placeholders = values.map((_value, index) => `$${index + 1}`).join(', ');
      const functionSql = `gma_private.${quoteAllowedIdentifier(functionName, Object.keys(PRIVATE_RPC_ARGUMENTS))}`;

      try {
        if (VOID_PRIVATE_RPCS.has(functionName)) {
          await executeSql(`SELECT ${functionSql}(${placeholders})`, values);
          return { data: null, error: null };
        }
        const result = await executeSql(
          `SELECT * FROM ${functionSql}(${placeholders})`,
          values
        );
        return { data: result.rows, error: null };
      } catch (error) {
        return { data: null, error: safeDatabaseError(error) };
      }
    },
  };

  return client as unknown as PrivateSchemaClient;
}

export async function executeAsServiceRole(
  pool: PrivatePostgresPool,
  query: string,
  args: unknown[]
): Promise<PrivateSqlResult> {
  let connection: Awaited<ReturnType<PrivatePostgresPool['connect']>> | undefined;
  let transactionOpen = false;
  let stage = 'connection';

  try {
    connection = await connectWithTimeout(pool);
    stage = 'transaction-begin';
    await connection.queryObject('BEGIN');
    transactionOpen = true;
    stage = 'service-role';
    await connection.queryObject('SET LOCAL ROLE service_role');
    stage = 'statement-timeout';
    await connection.queryObject("SET LOCAL statement_timeout = '5000ms'");
    stage = 'query';
    const result = await connection.queryObject(query, args);
    stage = 'commit';
    await connection.queryObject('COMMIT');
    transactionOpen = false;
    return { rows: result.rows, rowCount: result.rowCount };
  } catch (error) {
    if (transactionOpen) {
      stage = 'rollback';
      try {
        await connection.queryObject('ROLLBACK');
      } catch {
        throw stageDatabaseError(error, 'rollback');
      }
    }
    throw stageDatabaseError(error, stage);
  } finally {
    connection?.release();
  }
}

export function createPostgresPrivateSchemaClient(
  connectionString: string,
  options: PrivateDatabaseConnectionOptions
): PrivateSchemaClient {
  if (!connectionString.trim()) {
    throw new Error('GMA_PRIVATE_DB_URL or SUPABASE_DB_URL is required for private database access.');
  }
  const secureConnectionString = ensurePostgresSslMode(connectionString);
  logPrivateDatabaseConfiguration(secureConnectionString, options);

  let poolPromise: Promise<PrivatePostgresPool> | null = null;
  const executeSql: PrivateSqlExecutor = async (query, args) => {
    if (!poolPromise) {
      poolPromise = import('./postgresPool.ts')
        .then(({ createPrivatePostgresPool }) => {
          try {
            return createPrivatePostgresPool(secureConnectionString);
          } catch (error) {
            throw stageDatabaseError(error, 'pool-initialization');
          }
        })
        .catch(error => {
          if (error && typeof error === 'object' && 'diagnostic' in error) throw error;
          throw stageDatabaseError(error, 'driver-import');
        });
    }
    const pool = await poolPromise;
    return executeAsServiceRole(pool, query, args);
  };

  return createPrivateSchemaClient(executeSql);
}
