import { invoke } from "@tauri-apps/api/core";

/** The part of Cloudflare D1's client shape used by Drizzle's D1 driver. */
export type D1Result<T = Record<string, unknown>> = {
  results: T[];
  success: boolean;
  meta: { changes: number };
};

export type D1Statement = {
  bind(...values: unknown[]): D1Statement;
  all(): Promise<D1Result>;
  first(): Promise<unknown>;
  run(): Promise<D1Result>;
  raw(): Promise<unknown[][]>;
};

export type D1Client = {
  prepare(sql: string): D1Statement;
  batch(statements: D1Statement[]): Promise<D1Result[]>;
};

type WireStatement = {
  sql: string;
  params: unknown[];
};

function wireValue(value: unknown): unknown {
  if (value instanceof Date) return value.getTime();
  if (value instanceof Uint8Array) return [...value];
  if (value === undefined) return null;
  return value;
}

async function runStatements(statements: Statement[]): Promise<D1Result[]> {
  const wire: WireStatement[] = statements.map(({ sql, values }) => ({
    sql,
    params: values.map(wireValue),
  }));

  try {
    const sets = await invoke<Record<string, unknown>[][]>("db_run", { statements: wire });
    return sets.map((results) => ({
      results,
      success: true,
      meta: { changes: 0 },
    }));
  } catch (message) {
    throw new Error(String(message));
  }
}

class Statement implements D1Statement {
  readonly sql: string;
  readonly values: unknown[];

  constructor(sql: string, values: unknown[] = []) {
    this.sql = sql;
    this.values = values;
  }

  bind(...values: unknown[]): D1Statement {
    return new Statement(this.sql, values);
  }

  async all(): Promise<D1Result> {
    const results = await runStatements([this]);
    return results[0] ?? { results: [], success: true, meta: { changes: 0 } };
  }

  async first(): Promise<unknown> {
    return (await this.all()).results[0] ?? null;
  }

  async run(): Promise<D1Result> {
    return this.all();
  }

  async raw(): Promise<unknown[][]> {
    const { results } = await this.all();
    return results.map((row) => Object.keys(row).map((key) => row[key]));
  }
}

export const dbClient: D1Client = {
  prepare: (sql) => new Statement(sql),
  batch: (statements) => runStatements(statements as Statement[]),
};
