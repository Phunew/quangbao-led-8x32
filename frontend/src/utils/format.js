export const EFFECTS = [
  { code: 'SL', label: 'Cuộn trái (SL)' },
  { code: 'SR', label: 'Cuộn phải (SR)' },
  { code: 'ST', label: 'Đứng yên, căn giữa (ST)' },
  { code: 'FD', label: 'Mờ dần (FD)' },
  { code: 'WP', label: 'Quét (WP)' },
  { code: 'OP', label: 'Mở ra (OP)' },
];

export const EFFECT_MAP = Object.fromEntries(EFFECTS.map((e) => [e.code, e.label]));

export const SOURCE_LABELS = {
  WEB: 'Web',
  HARDWARE_BUTTON: 'Nút cứng',
  AUTO: 'Tự động',
};

export function toAsciiUpper(input, maxLen = 100) {
  if (input === null || input === undefined) return '';
  return String(input)
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

export function formatTimeVN(isoStr) {
  if (!isoStr) return '--';
  // Dang 2026-12-06T16:05:12+07:00
  const m = String(isoStr).match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}:\d{2}:\d{2})/);
  if (m) {
    return `${m[4]} ${m[3]}/${m[2]}/${m[1]}`;
  }
  try {
    return new Date(isoStr).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' });
  } catch {
    return String(isoStr);
  }
}

export function formatVnd(amount) {
  if (!Number.isFinite(Number(amount))) return '--';
  return Number(amount).toLocaleString('vi-VN') + ' đ';
}

export const API_BASE_URL = String(import.meta.env.VITE_API_URL || '')
  .trim()
  .replace(/\/+$/, '');

export function buildApiUrl(path) {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  return API_BASE_URL ? `${API_BASE_URL}${normalizedPath}` : normalizedPath;
}

export async function apiRequest(path, options = {}) {
  const res = await fetch(buildApiUrl(path), {
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    ...options,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Lỗi kết nối (${res.status})`);
  }
  return data;
}
