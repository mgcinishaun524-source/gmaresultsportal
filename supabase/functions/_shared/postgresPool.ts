import { Pool } from 'jsr:@db/postgres@0.19.5';

export interface PrivatePostgresConnection {
  queryObject<T extends Record<string, unknown> = Record<string, unknown>>(
    query: string,
    args?: unknown[]
  ): Promise<{ rows: T[]; rowCount: number }>;
  release(): void;
}

export interface PrivatePostgresPool {
  connect(): Promise<PrivatePostgresConnection>;
}

export function createPrivatePostgresPool(connectionString: string): PrivatePostgresPool {
  return new Pool(connectionString, 1, true) as PrivatePostgresPool;
}
