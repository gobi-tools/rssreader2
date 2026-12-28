/** Convert the epoch-millisecond integers stored in SQLite to domain Dates. */
export const msToDate = (value: number): Date => new Date(value);

export const msToNullableDate = (value: number | null): Date | null =>
  value === null ? null : new Date(value);
