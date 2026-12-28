import type { SQLInputValue } from 'node:sqlite';
import type { BetterAuthOptions, DBAdapter } from 'better-auth';
import {
  createAdapterFactory,
  type AdapterFactoryCustomizeAdapterCreator,
  type CleanedWhere,
} from 'better-auth/adapters';
import { db } from './client.js';

type GetFieldName = (args: { model: string; field: string }) => string;

const quote = (identifier: string) => `"${identifier.replaceAll('"', '""')}"`;

const bindValue = (value: unknown): SQLInputValue => {
  if (value === undefined) return null;
  if (typeof value === 'boolean') return value ? 1 : 0;
  if (value instanceof Date) return value.getTime();
  return value as SQLInputValue;
};

function whereClause(where: CleanedWhere[] | undefined): {
  sql: string;
  params: SQLInputValue[];
} {
  if (!where?.length) return { sql: '', params: [] };

  const parts: string[] = [];
  const params: SQLInputValue[] = [];

  for (const condition of where) {
    const column = quote(condition.field);
    const { operator, value, mode } = condition;
    const insensitive = mode === 'insensitive' && typeof value === 'string';
    let conditionSql: string;

    if (operator === 'in' || operator === 'not_in') {
      const values = Array.isArray(value) ? value : [value];
      if (values.length === 0) {
        conditionSql = operator === 'in' ? '0' : '1';
      } else {
        const keyword = operator === 'in' ? 'IN' : 'NOT IN';
        const target = mode === 'insensitive' ? `LOWER(${column})` : column;
        const placeholder = mode === 'insensitive' ? 'LOWER(?)' : '?';
        conditionSql = `${target} ${keyword} (${values.map(() => placeholder).join(', ')})`;
        params.push(...values.map(bindValue));
      }
    } else if (value === null && (operator === 'eq' || operator === 'ne')) {
      conditionSql = `${column} ${operator === 'eq' ? 'IS' : 'IS NOT'} NULL`;
    } else if (operator === 'contains' || operator === 'starts_with' || operator === 'ends_with') {
      const text = String(value);
      const pattern =
        operator === 'contains' ? `%${text}%` : operator === 'starts_with' ? `${text}%` : `%${text}`;
      conditionSql = `${insensitive ? `LOWER(${column})` : column} LIKE ${insensitive ? 'LOWER(?)' : '?'}`;
      params.push(pattern);
    } else {
      const comparison: Record<string, string> = {
        eq: '=',
        ne: '<>',
        lt: '<',
        lte: '<=',
        gt: '>',
        gte: '>=',
      };
      const sqlOperator = comparison[operator];
      if (!sqlOperator) throw new Error(`Unsupported SQLite where operator: ${operator}`);
      conditionSql = `${insensitive ? `LOWER(${column})` : column} ${sqlOperator} ${insensitive ? 'LOWER(?)' : '?'}`;
      params.push(bindValue(value));
    }

    if (parts.length > 0) parts.push(condition.connector === 'OR' ? 'OR' : 'AND');
    parts.push(`(${conditionSql})`);
  }

  return { sql: `WHERE ${parts.join(' ')}`, params };
}

function selectColumns(
  select: string[] | undefined,
  model: string,
  getFieldName: GetFieldName,
): string {
  if (!select?.length) return '*';
  return select.map((field) => quote(getFieldName({ model, field }))).join(', ');
}

const createCustomAdapter: AdapterFactoryCustomizeAdapterCreator = ({ getFieldName }) => ({
  async create({ data, model }) {
    const entries = Object.entries(data).filter(([, value]) => value !== undefined);
    const columns = entries.map(([key]) => quote(key)).join(', ');
    const placeholders = entries.map(() => '?').join(', ');
    const sql = entries.length
      ? `INSERT INTO ${quote(model)} (${columns}) VALUES (${placeholders}) RETURNING *`
      : `INSERT INTO ${quote(model)} DEFAULT VALUES RETURNING *`;
    const row = db
      .prepare(sql)
      .get(...entries.map(([, value]) => bindValue(value)));
    if (!row) throw new Error(`Failed to create row in ${model}`);
    return row as any;
  },

  async findOne({ model, modelKey, where, select }) {
    const filter = whereClause(where);
    const columns = selectColumns(select, modelKey ?? model, getFieldName);
    const row = db
      .prepare(`SELECT ${columns} FROM ${quote(model)} ${filter.sql} LIMIT 1`)
      .get(...filter.params);
    return (row ?? null) as any;
  },

  async findMany({ model, modelKey, where, limit, select, sortBy, offset }) {
    const filter = whereClause(where);
    const columns = selectColumns(select, modelKey ?? model, getFieldName);
    let sql = `SELECT ${columns} FROM ${quote(model)} ${filter.sql}`;
    const params = [...filter.params];
    if (sortBy) {
      const orderColumn = quote(getFieldName({ model: modelKey ?? model, field: sortBy.field }));
      sql += ` ORDER BY ${orderColumn} ${sortBy.direction === 'desc' ? 'DESC' : 'ASC'}`;
    }
    sql += ' LIMIT ?';
    params.push(limit);
    if (offset !== undefined) {
      sql += ' OFFSET ?';
      params.push(offset);
    }
    return db.prepare(sql).all(...params) as any;
  },

  async update({ model, where, update }) {
    if (!where.length) return null;
    const entries = Object.entries(update).filter(([, value]) => value !== undefined);
    if (!entries.length) return null;
    const filter = whereClause(where);
    const setSql = entries.map(([key]) => `${quote(key)} = ?`).join(', ');
    const params = [...entries.map(([, value]) => bindValue(value)), ...filter.params];
    const row = db
      .prepare(`UPDATE ${quote(model)} SET ${setSql} ${filter.sql} RETURNING *`)
      .get(...params);
    return (row ?? null) as any;
  },

  async updateMany({ model, where, update }) {
    if (!where.length) return 0;
    const entries = Object.entries(update).filter(([, value]) => value !== undefined);
    if (!entries.length) return 0;
    const filter = whereClause(where);
    const setSql = entries.map(([key]) => `${quote(key)} = ?`).join(', ');
    const params = [...entries.map(([, value]) => bindValue(value)), ...filter.params];
    const result = db.prepare(`UPDATE ${quote(model)} SET ${setSql} ${filter.sql}`).run(...params);
    return Number(result.changes);
  },

  async delete({ model, where }) {
    if (!where.length) return;
    const filter = whereClause(where);
    db.prepare(`DELETE FROM ${quote(model)} ${filter.sql}`).run(...filter.params);
  },

  async deleteMany({ model, where }) {
    if (!where.length) return 0;
    const filter = whereClause(where);
    const result = db.prepare(`DELETE FROM ${quote(model)} ${filter.sql}`).run(...filter.params);
    return Number(result.changes);
  },

  async count({ model, where }) {
    const filter = whereClause(where);
    const row = db
      .prepare(`SELECT count(*) AS count FROM ${quote(model)} ${filter.sql}`)
      .get(...filter.params);
    return Number(row?.count ?? 0);
  },
});

export function nodeSqliteAdapter(options: BetterAuthOptions): DBAdapter<BetterAuthOptions> {
  let instance: DBAdapter<BetterAuthOptions>;
  const factory = createAdapterFactory<BetterAuthOptions>({
    config: {
      adapterId: 'node-sqlite',
      adapterName: 'Node SQLite Adapter',
      supportsBooleans: false,
      supportsDates: true,
      customTransformInput: ({ data, fieldAttributes }) =>
        fieldAttributes.type === 'date' && data instanceof Date ? data.getTime() : data,
      customTransformOutput: ({ data, fieldAttributes }) => {
        if (fieldAttributes.type !== 'date' || data === null || data === undefined) return data;
        if (data instanceof Date) return data;
        return typeof data === 'number' || typeof data === 'bigint'
          ? new Date(Number(data))
          : new Date(String(data));
      },
      transaction: async (callback) => {
        db.exec('BEGIN');
        try {
          const result = await callback(instance);
          db.exec('COMMIT');
          return result;
        } catch (error) {
          db.exec('ROLLBACK');
          throw error;
        }
      },
    },
    adapter: createCustomAdapter,
  });
  instance = factory(options);
  return instance;
}
