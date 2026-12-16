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

export function contrastTextForHex(hex) {
  const clean = String(hex || '').replace('#', '');
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return '#14110e';
  const toLinear = (c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  const r = toLinear(parseInt(clean.slice(0, 2), 16));
  const g = toLinear(parseInt(clean.slice(2, 4), 16));
  const b = toLinear(parseInt(clean.slice(4, 6), 16));
  const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return luminance > 0.36 ? '#14110e' : '#f7f5f0';
}
