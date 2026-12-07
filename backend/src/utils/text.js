const VALID_EFFECTS = ['SL', 'SR', 'PR', 'BL', 'ST', 'FD', 'WP', 'OP'];

const DEMO_EFFECTS = ['SL', 'SR', 'PR', 'BL'];

const VALID_MODES = ['custom', 'temp', 'hum', 'gold'];

const EFFECT_LABELS = {
  SL: 'Cuộn trái (SL)',
  SR: 'Cuộn phải (SR)',
  PR: 'Đứng yên (PR)',
  BL: 'Nhấp nháy (BL)',
  ST: 'Đứng yên (ST)',
  FD: 'Mờ dần (FD)',
  WP: 'Quét (WP)',
  OP: 'Mở ra (OP)',
};

/**
 * Anh xa ma hieu ung tren Web/API (SL/SR/PR/BL) sang ma ma firmware Arduino Uno hien tai hieu (SL/SR/ST/FD/WP/OP)
 * ma khong can sua firmware.
 */
function toFirmwareEffect(effect) {
  const code = normalizeEffect(effect, 'SL');
  if (code === 'PR') return 'ST';
  if (code === 'BL') return 'FD';
  return code;
}

/**
 * Bo dau tieng Viet (xu ly ro d/D -> D), chuyen IN HOA ASCII, cat toi da maxLen ky tu.
 */
function toAsciiUpper(input, maxLen = 100) {
  if (input === null || input === undefined) return '';
  const raw = String(input)
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  return raw.slice(0, maxLen);
}

function clampInt(value, min, max, fallback) {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, Math.round(num)));
}

function normalizeEffect(effect, fallback = 'SL') {
  if (typeof effect !== 'string') return fallback;
  const code = effect.trim().toUpperCase();
  return VALID_EFFECTS.includes(code) ? code : fallback;
}

function normalizeMode(mode, fallback = 'custom') {
  if (typeof mode !== 'string') return fallback;
  const m = mode.trim().toLowerCase();
  if (VALID_MODES.includes(m)) return m;
  if (m === 'manual') return 'custom';
  if (m === 'auto') return 'temp';
  return fallback;
}

/**
 * Lay thong tin ngay gio theo mui gio Asia/Ho_Chi_Minh
 */
function getVietnamTimeParts(date = new Date(), timeZone = process.env.TIMEZONE || 'Asia/Ho_Chi_Minh') {
  const fmt = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });

  const parts = {};
  for (const p of fmt.formatToParts(date)) {
    if (p.type !== 'literal') parts[p.type] = p.value;
  }

  const hourNum = Number(parts.hour === '24' ? '0' : parts.hour);
  const minuteNum = Number(parts.minute);
  const hourStr = String(hourNum).padStart(2, '0');
  const minuteStr = String(minuteNum).padStart(2, '0');
  const dateStr = `${parts.year}-${parts.month}-${parts.day}`;
  const hhmm = `${hourStr}:${minuteStr}`;
  const isoLocal = `${dateStr}T${hourStr}:${minuteStr}:${parts.second}+07:00`;

  return {
    year: Number(parts.year),
    month: Number(parts.month),
    day: Number(parts.day),
    hour: hourNum,
    minute: minuteNum,
    second: Number(parts.second),
    dateStr,
    hhmm,
    isoLocal,
  };
}

module.exports = {
  VALID_EFFECTS,
  DEMO_EFFECTS,
  VALID_MODES,
  EFFECT_LABELS,
  toFirmwareEffect,
  toAsciiUpper,
  clampInt,
  normalizeEffect,
  normalizeMode,
  getVietnamTimeParts,
};
