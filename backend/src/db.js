const path = require('path');
const { DatabaseSync } = require('node:sqlite');
const { getVietnamTimeParts } = require('./utils/text');

const DB_PATH = path.join(__dirname, '..', 'database.sqlite');

let db = null;

const DEFAULT_SCENARIOS = [
  {
    name: 'Chào mừng',
    text: 'CHAO MUNG QUY KHACH DEN VOI CUA HANG',
    effect: 'SL',
    speed: 55,
    brightness: 8,
  },
  {
    name: 'Khuyến mãi',
    text: 'KHUYEN MAI GIAM GIA 30% HOM NAY',
    effect: 'SL',
    speed: 65,
    brightness: 10,
  },
  {
    name: 'Thông báo',
    text: 'HE THONG HOAT DONG BINH THUONG',
    effect: 'ST',
    speed: 50,
    brightness: 7,
  },
  {
    name: 'Thời tiết',
    text: 'CHUC MOT NGAY TOT LANH VA NANG DONG',
    effect: 'FD',
    speed: 45,
    brightness: 8,
  },
];

const DEFAULT_AUTO_CONFIG = {
  greetings: {
    morning: { startHour: 5, endHour: 11, text: 'CHAO BUOI SANG' },
    noon: { startHour: 11, endHour: 14, text: 'CHAO BUOI TRUA' },
    afternoon: { startHour: 14, endHour: 18, text: 'CHAO BUOI CHIEU' },
    evening: { startHour: 18, endHour: 5, text: 'CHAO BUOI TOI' },
  },
  showGreeting: true,
  showTime: true,
  showEnv: true,
  showGold: true,
  tempThreshold: 35,
  alertText: 'CANH BAO NHIET DO CAO!',
  alertEffect: 'WP',
  alertSpeed: 80,
  effect: 'SL',
  speed: 50,
  brightness: 8,
  autoScenarios: [
    {
      id: 'full',
      name: 'Tổng hợp (Lời chào + Giờ + Môi trường + Giá vàng)',
      showGreeting: true,
      showTime: true,
      showEnv: true,
      showGold: true,
    },
    {
      id: 'env',
      name: 'Giờ & Môi trường (Nhiệt độ / Độ ẩm)',
      showGreeting: true,
      showTime: true,
      showEnv: true,
      showGold: false,
    },
    {
      id: 'gold',
      name: 'Giờ & Giá vàng SJC/DOJI',
      showGreeting: false,
      showTime: true,
      showEnv: false,
      showGold: true,
    },
  ],
};

const DEFAULT_APP_STATE = {
  mode: 'custom',
  power: 1,
  customText: 'XIN CHAO QUANG BAO LED 8X32',
  manualText: 'XIN CHAO QUANG BAO LED 8X32',
  manualEffect: 'SL',
  manualSpeed: 55,
  manualBrightness: 8,
  displayText: 'XIN CHAO QUANG BAO LED 8X32',
  effect: 'SL',
  speed: 55,
  brightness: 8,
  activeScenarioId: 1,
  manualScenarioIndex: 0,
  autoScenarioIndex: 0,
};

function initDatabase() {
  if (db) return db;

  db = new DatabaseSync(DB_PATH);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');

  db.exec(`
    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS scenarios (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      text TEXT NOT NULL,
      effect TEXT NOT NULL,
      speed INTEGER NOT NULL,
      brightness INTEGER NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS activity_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      timestamp TEXT NOT NULL,
      source TEXT NOT NULL,
      mode TEXT NOT NULL,
      power INTEGER NOT NULL,
      display_text TEXT NOT NULL,
      effect TEXT NOT NULL,
      speed INTEGER NOT NULL,
      brightness INTEGER NOT NULL,
      temp REAL,
      hum REAL,
      gold_price TEXT,
      note TEXT
    );

    CREATE INDEX IF NOT EXISTS idx_logs_timestamp ON activity_logs(timestamp DESC);
    CREATE INDEX IF NOT EXISTS idx_logs_source ON activity_logs(source);
    CREATE INDEX IF NOT EXISTS idx_logs_mode ON activity_logs(mode);
  `);

  const nowIso = getVietnamTimeParts().isoLocal;

  // Khoi tao 4 kich ban mac dinh neu bang trong
  const countRow = db.prepare('SELECT COUNT(*) AS cnt FROM scenarios').get();
  if (!countRow || countRow.cnt === 0) {
    const insertScenario = db.prepare(
      'INSERT INTO scenarios (name, text, effect, speed, brightness, created_at) VALUES (?, ?, ?, ?, ?, ?)'
    );
    for (const sc of DEFAULT_SCENARIOS) {
      insertScenario.run(sc.name, sc.text, sc.effect, sc.speed, sc.brightness, nowIso);
    }
  }

  // Khoi tao settings mac dinh
  if (!getSetting('auto_config')) {
    setSetting('auto_config', DEFAULT_AUTO_CONFIG);
  }
  if (!getSetting('app_state')) {
    setSetting('app_state', DEFAULT_APP_STATE);
  }

  return db;
}

function getDb() {
  if (!db) initDatabase();
  return db;
}

function getSetting(key, fallback = null) {
  const row = getDb().prepare('SELECT value FROM settings WHERE key = ?').get(key);
  if (!row) return fallback;
  try {
    return JSON.parse(row.value);
  } catch {
    return fallback;
  }
}

function setSetting(key, value) {
  const nowIso = getVietnamTimeParts().isoLocal;
  const serialized = JSON.stringify(value);
  getDb()
    .prepare(
      `INSERT INTO settings (key, value, updated_at)
       VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
    )
    .run(key, serialized, nowIso);
}

// --- CRUD Scenarios ---
function listScenarios() {
  return getDb()
    .prepare('SELECT id, name, text, effect, speed, brightness, created_at FROM scenarios ORDER BY id ASC')
    .all();
}

function getScenarioById(id) {
  return getDb()
    .prepare('SELECT id, name, text, effect, speed, brightness, created_at FROM scenarios WHERE id = ?')
    .get(Number(id));
}

function createScenario({ name, text, effect, speed, brightness }) {
  const nowIso = getVietnamTimeParts().isoLocal;
  const res = getDb()
    .prepare(
      'INSERT INTO scenarios (name, text, effect, speed, brightness, created_at) VALUES (?, ?, ?, ?, ?, ?)'
    )
    .run(name, text, effect, speed, brightness, nowIso);
  return getScenarioById(Number(res.lastInsertRowid));
}

function updateScenario(id, { name, text, effect, speed, brightness }) {
  getDb()
    .prepare(
      'UPDATE scenarios SET name = ?, text = ?, effect = ?, speed = ?, brightness = ? WHERE id = ?'
    )
    .run(name, text, effect, speed, brightness, Number(id));
  return getScenarioById(id);
}

function deleteScenario(id) {
  const res = getDb().prepare('DELETE FROM scenarios WHERE id = ?').run(Number(id));
  return res.changes > 0;
}

// --- Activity Logs ---
function insertActivityLog(entry) {
  const timestamp = entry.timestamp || getVietnamTimeParts().isoLocal;
  const res = getDb()
    .prepare(
      `INSERT INTO activity_logs
        (timestamp, source, mode, power, display_text, effect, speed, brightness, temp, hum, gold_price, note)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      timestamp,
      entry.source,
      entry.mode,
      entry.power ? 1 : 0,
      entry.display_text || '',
      entry.effect || 'SL',
      Number(entry.speed ?? 50),
      Number(entry.brightness ?? 8),
      entry.temp !== undefined && entry.temp !== null ? Number(entry.temp) : null,
      entry.hum !== undefined && entry.hum !== null ? Number(entry.hum) : null,
      entry.gold_price || null,
      entry.note || null
    );

  return getDb()
    .prepare('SELECT * FROM activity_logs WHERE id = ?')
    .get(Number(res.lastInsertRowid));
}

function queryLogs({ source, mode, from, to, page = 1, limit = 20 }) {
  const conditions = [];
  const params = [];

  if (source && ['WEB', 'HARDWARE_BUTTON', 'AUTO'].includes(source)) {
    conditions.push('source = ?');
    params.push(source);
  }
  if (mode && ['custom', 'temp', 'hum', 'gold', 'MANUAL', 'AUTO'].includes(mode)) {
    conditions.push('mode = ?');
    params.push(mode);
  }
  if (from) {
    // Ho tro ca dinh dang YYYY-MM-DD lan ISO
    const fromVal = from.length === 10 ? `${from}T00:00:00+07:00` : from;
    conditions.push('timestamp >= ?');
    params.push(fromVal);
  }
  if (to) {
    const toVal = to.length === 10 ? `${to}T23:59:59+07:00` : to;
    conditions.push('timestamp <= ?');
    params.push(toVal);
  }

  const whereSql = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const safePage = Math.max(1, Number(page) || 1);
  const safeLimit = Math.max(1, Math.min(100, Number(limit) || 20));
  const offset = (safePage - 1) * safeLimit;

  const totalRow = getDb()
    .prepare(`SELECT COUNT(*) AS cnt FROM activity_logs ${whereSql}`)
    .get(...params);
  const total = totalRow ? Number(totalRow.cnt) : 0;

  const items = getDb()
    .prepare(
      `SELECT * FROM activity_logs ${whereSql} ORDER BY id DESC LIMIT ? OFFSET ?`
    )
    .all(...params, safeLimit, offset);

  return {
    items,
    total,
    page: safePage,
    limit: safeLimit,
    totalPages: Math.max(1, Math.ceil(total / safeLimit)),
  };
}

function getStats() {
  const bySourceRows = getDb()
    .prepare(
      `SELECT source, COUNT(*) AS count FROM activity_logs GROUP BY source`
    )
    .all();

  const sourceMap = { WEB: 0, HARDWARE_BUTTON: 0, AUTO: 0 };
  let total = 0;
  for (const row of bySourceRows) {
    const c = Number(row.count);
    sourceMap[row.source] = c;
    total += c;
  }

  const bySource = [
    { source: 'WEB', label: 'Web', count: sourceMap.WEB },
    { source: 'HARDWARE_BUTTON', label: 'Nút cứng', count: sourceMap.HARDWARE_BUTTON },
    { source: 'AUTO', label: 'Tự động', count: sourceMap.AUTO },
  ];

  const byDayRows = getDb()
    .prepare(
      `SELECT substr(timestamp, 1, 10) AS date, source, COUNT(*) AS count
       FROM activity_logs
       GROUP BY date, source
       ORDER BY date DESC
       LIMIT 42`
    )
    .all();

  const dayMap = new Map();
  for (const row of byDayRows) {
    if (!dayMap.has(row.date)) {
      dayMap.set(row.date, {
        date: row.date,
        WEB: 0,
        HARDWARE_BUTTON: 0,
        AUTO: 0,
        total: 0,
      });
    }
    const bucket = dayMap.get(row.date);
    const c = Number(row.count);
    if (row.source in bucket) {
      bucket[row.source] = c;
    }
    bucket.total += c;
  }

  const byDay = Array.from(dayMap.values())
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(-14);

  return { total, bySource, byDay };
}

module.exports = {
  DB_PATH,
  DEFAULT_AUTO_CONFIG,
  DEFAULT_APP_STATE,
  initDatabase,
  getDb,
  getSetting,
  setSetting,
  listScenarios,
  getScenarioById,
  createScenario,
  updateScenario,
  deleteScenario,
  insertActivityLog,
  queryLogs,
  getStats,
};
