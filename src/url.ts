/**
 * Parse a value as an absolute http(s) URL, resolving relative values
 * against `base` when provided. Returns null for unsupported schemes
 * (javascript:, data:, file:, …) and malformed input.
 */
export function resolveHttpUrl(
  value: string | null | undefined,
  base?: string | null,
): string | null {
  const trimmed = value?.trim();
  if (!trimmed) return null;

  const isHttp = (url: URL) => url.protocol === "http:" || url.protocol === "https:";

  try {
    const absolute = new URL(trimmed);
    // Keep already-absolute URLs as written; only resolve relative ones.
    return isHttp(absolute) ? trimmed : null;
  } catch {
    if (!base) return null;
  }

  try {
    const resolved = new URL(trimmed, base!);
    return isHttp(resolved) ? resolved.href : null;
  } catch {
    return null;
  }
}
