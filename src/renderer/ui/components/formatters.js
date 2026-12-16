export function humanize(value = '') {
  return String(value).replaceAll('_', ' ');
}

export function parseSqliteUtc(timestamp) {
  if (!timestamp) return null;
  const raw = String(timestamp).trim();
  const normalized = raw.includes('T') ? (raw.endsWith('Z') ? raw : `${raw}Z`) : `${raw.replace(' ', 'T')}Z`;
  const parsed = new Date(normalized);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export function formatLocalDate(timestamp) {
  const d = parseSqliteUtc(timestamp);
  return d ? d.toLocaleDateString() : '—';
}

export function formatLocalDateTime(timestamp) {
  const d = parseSqliteUtc(timestamp);
  return d ? d.toLocaleString() : '—';
}

export function formatIpcError(error, fallback = 'Something went wrong.') {
  const msg = error?.message || String(error || '');
  if (!msg) return fallback;
  return msg.replace(/^Error invoking remote method '[^']+':\s*(?:Error:\s*)?/i, '').trim() || fallback;
}
