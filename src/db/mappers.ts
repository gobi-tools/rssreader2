/** Convert ISO-8601 timestamp strings stored in SQLite to domain Dates. */
export const isoToDate = (value: string): Date => new Date(value);

export const isoToNullableDate = (value: string | null): Date | null =>
  value === null ? null : new Date(value);
