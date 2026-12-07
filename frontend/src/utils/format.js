export const EFFECTS = [
  { code: 'SL', label: 'Cuộn trái (SL)' },
  { code: 'SR', label: 'Cuộn phải (SR)' },
  { code: 'PR', label: 'Đứng yên (PR)' },
  { code: 'BL', label: 'Nhấp nháy (BL)' },
];

export const EFFECT_MAP = {
  SL: 'Cuộn trái (SL)',
  SR: 'Cuộn phải (SR)',
  PR: 'Đứng yên (PR)',
  BL: 'Nhấp nháy (BL)',
  ST: 'Đứng yên (ST)',
  FD: 'Mờ dần (FD)',
  WP: 'Quét (WP)',
  OP: 'Mở ra (OP)',
};

export const MODE_OPTIONS = [
  { code: 'custom', label: 'Văn bản tự nhập' },
  { code: 'temp', label: 'Nhiệt độ' },
  { code: 'hum', label: 'Độ ẩm' },
  { code: 'gold', label: 'Giá vàng' },
];

export const MODE_LABELS = {
  custom: 'Văn bản',
  temp: 'Nhiệt độ',
  hum: 'Độ ẩm',
  gold: 'Giá vàng',
  MANUAL: 'Thủ công',
  AUTO: 'Tự động',
};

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
  const m = String(isoStr).match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}:\d{2}:\d{2})/);
  if (m) {
    return `${m[4]} ${m[3]}/${m[2]}`;
  }
  try {
    return new Date(isoStr).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' });
  } catch {
    return String(isoStr);
  }
}

export async function apiRequest(path, options = {}) {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const res = await fetch(normalizedPath, {
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    ...options,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Lỗi kết nối (${res.status})`);
  }
  return data;
}
