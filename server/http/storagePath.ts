const SEGMENT = /^(?!.*\.\.)[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;

/** Percorso di storage relativo, senza segmenti vuoti, assoluti o di risalita. */
export function isSafeStoragePath(value: string): boolean {
  if (!value || value.length > 512) return false;
  if (value.includes('\\') || value.includes('\0') || value.includes('://')) return false;
  let decoded = value;
  try {
    decoded = decodeURIComponent(value);
  } catch {
    return false;
  }
  if (decoded !== value || decoded.startsWith('/') || decoded.includes('..')) return false;
  const segments = decoded.split('/');
  return segments.length > 0 && segments.every((segment) => SEGMENT.test(segment));
}
