import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { WorkerEnv } from '../../../src/shared/types';

type SQLParam = string | number | bigint | Uint8Array | null;

function toSqlParams(params: unknown[]): SQLParam[] {
  return params.map((p) => {
    if (p === undefined || p === null) return null;
    if (typeof p === 'boolean') return p ? 1 : 0;
    if (typeof p === 'number' || typeof p === 'string' || typeof p === 'bigint' || p instanceof Uint8Array) {
      return p;
    }
    return String(p);
  });
}

class MockD1PreparedStatement {
  private boundParams: SQLParam[] = [];

  constructor(
    private readonly db: DatabaseSync,
    private readonly sql: string
  ) {}

  bind(...values: unknown[]): this {
    this.boundParams = toSqlParams(values);
    return this;
  }

  async first<T = Record<string, unknown>>(colName?: string): Promise<T | null> {
    const stmt = this.db.prepare(this.sql);
    const row = stmt.get(...this.boundParams) as Record<string, unknown> | undefined;
    if (!row) return null;
    if (colName) return (row[colName] as T) ?? null;
    return row as T;
  }

  async all<T = Record<string, unknown>>(): Promise<{ results: T[]; success: boolean; meta: Record<string, unknown> }> {
    const stmt = this.db.prepare(this.sql);
    const rows = stmt.all(...this.boundParams) as T[];
    return { results: rows, success: true, meta: {} };
  }

  async run(): Promise<{ results: unknown[]; success: boolean; meta: Record<string, unknown> }> {
    const stmt = this.db.prepare(this.sql);
    const info = stmt.run(...this.boundParams);
    return {
      results: [],
      success: true,
      meta: { changes: Number(info.changes), last_row_id: Number(info.lastInsertRowid) },
    };
  }
}

export function createMockD1(options: { seed?: boolean } = {}): { db: D1Database; sqlite: DatabaseSync } {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec('PRAGMA foreign_keys = ON;');

  const rootDir = path.resolve(process.cwd());
  const initSql = fs.readFileSync(path.join(rootDir, 'migrations/0001_init.sql'), 'utf-8');
  sqlite.exec(initSql);

  const v11UpgradeSql = fs.readFileSync(path.join(rootDir, 'migrations/0003_v1_1_upgrade.sql'), 'utf-8');
  sqlite.exec(v11UpgradeSql);

  const v12UpgradeSql = fs.readFileSync(path.join(rootDir, 'migrations/0005_v1_2_upgrade.sql'), 'utf-8');
  sqlite.exec(v12UpgradeSql);

  const v13UpgradeSql = fs.readFileSync(path.join(rootDir, 'migrations/0006_v1_3_segments_capping.sql'), 'utf-8');
  sqlite.exec(v13UpgradeSql);

  if (options.seed) {
    const demoSeedSql = fs.readFileSync(path.join(rootDir, 'seeds/demo.sql'), 'utf-8');
    sqlite.exec(demoSeedSql);
  }

  const d1 = {
    prepare(sql: string) {
      return new MockD1PreparedStatement(sqlite, sql);
    },
    async exec(sql: string) {
      sqlite.exec(sql);
      return { count: 1, duration: 0 };
    },
    async batch(statements: MockD1PreparedStatement[]) {
      const results = [];
      for (const s of statements) {
        results.push(await s.run());
      }
      return results;
    },
  } as unknown as D1Database;

  return { db: d1, sqlite };
}

export function createTestEnv(overrides: Partial<WorkerEnv> & { seed?: boolean } = {}): WorkerEnv {
  const { seed, ...envOverrides } = overrides;
  const { db } = createMockD1({ seed });
  return {
    DB: db,
    MAILSHELL_ENV: 'test',
    MAILSHELL_PUBLIC_URL: 'https://mail.example.test',
    DEFAULT_PROVIDER: 'mock',
    CF_EMAIL_ENABLED: 'false',
    CORS_ORIGINS: '*',
    ...envOverrides,
  };
}
