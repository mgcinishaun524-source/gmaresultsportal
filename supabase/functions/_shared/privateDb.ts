import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';

export type PrivateSchemaClient = ReturnType<SupabaseClient['schema']>;

export interface PrivateSqlResult {
  rows: Record<string, unknown>[];
  rowCount: number;
}

export type PrivateSqlExecutor = (
  query: string,
  args: unknown[]
) => Promise<PrivateSqlResult>;

interface PostgresConnection {
  queryObject<T extends Record<string, unknown> = Record<string, unknown>>(
    query: string,
    args?: unknown[]
  ): Promise<{ rows: T[]; rowCount: number }>;
  release(): void;
}

interface PostgresPool {
  connect(): Promise<PostgresConnection>;
}

interface PrivateDatabaseError {
  message: string;
  code?: string;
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

function safeDatabaseError(error: unknown): PrivateDatabaseError {
  if (error && typeof error === 'object' && 'code' in error) {
    const code = (error as { code?: unknown }).code;
    if (typeof code === 'string') {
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
    operator: '=' | '<>';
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
  pool: PostgresPool,
  query: string,
  args: unknown[]
): Promise<PrivateSqlResult> {
  const connection = await pool.connect();
  let transactionOpen = false;

  try {
    await connection.queryObject('BEGIN');
    transactionOpen = true;
    await connection.queryObject('SET LOCAL ROLE service_role');
    await connection.queryObject("SET LOCAL statement_timeout = '5000ms'");
    const result = await connection.queryObject(query, args);
    await connection.queryObject('COMMIT');
    transactionOpen = false;
    return { rows: result.rows, rowCount: result.rowCount };
  } catch (error) {
    if (transactionOpen) {
      try {
        await connection.queryObject('ROLLBACK');
      } catch {
        throw new Error('Private database query and transaction rollback failed.');
      }
    }
    throw error;
  } finally {
    connection.release();
  }
}

export function createPostgresPrivateSchemaClient(connectionString: string): PrivateSchemaClient {
  if (!connectionString.trim()) {
    throw new Error('SUPABASE_DB_URL is required for private database access.');
  }

  let poolPromise: Promise<PostgresPool> | null = null;
  const executeSql: PrivateSqlExecutor = async (query, args) => {
    if (!poolPromise) {
      poolPromise = import('@db/postgres').then(
        ({ Pool }) => new Pool(connectionString, 1, true) as PostgresPool
      );
    }
    const pool = await poolPromise;
    return executeAsServiceRole(pool, query, args);
  };

  return createPrivateSchemaClient(executeSql);
}
