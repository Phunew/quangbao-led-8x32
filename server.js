/**
 * ============================================================================
 * SERVER QUANG BAO LED 8x32 - BAN TOI GIAN (EXPRESS + SOCKET.IO + MQTT)
 * ============================================================================
 * Chuc nang chinh:
 *   1. Phuc vu giao dien Web tinh tai thu muc public/ (public/index.html)
 *   2. Ket noi MQTT HiveMQ (broker.hivemq.com:1883, prefix quangbao_esp32s3_duongphu/)
 *   3. Cung cap REST API (/api/display, /api/state, /api/gold/refresh, /api/logs, /api/health)
 *   4. Dong bo realtime voi trinh duyet qua Socket.IO (state, sensor, device)
 *   5. Tu dong cap nhat gia vang SJC (co du phong stale) & tu day nhiet do/do am xuong ESP32
 *   6. Luu lich su 20 lenh gan nhat trong bo nho va tep history.json
 * ============================================================================
 */

const fs = require('fs');
const path = require('path');
const http = require('http');
const express = require('express');
const cors = require('cors');
const mqtt = require('mqtt');
const { Server } = require('socket.io');

// ============================================================================
// 1. CAU HINH HE THONG & HANG SO
// ============================================================================

const PORT = Number(process.env.PORT || 3000);
const HOST = '0.0.0.0';
const MQTT_BROKER_URL = process.env.MQTT_BROKER_URL || 'mqtt://broker.hivemq.com:1883';
const TOPIC_PREFIX = (process.env.MQTT_TOPIC_PREFIX || 'quangbao_esp32s3_duongphu/').replace(/\/?$/, '/');

const TOPICS = {
  command: `${TOPIC_PREFIX}command`,
  status: `${TOPIC_PREFIX}status`,
  sensor: `${TOPIC_PREFIX}sensor`,
  button: `${TOPIC_PREFIX}button`,
};

const HISTORY_FILE = path.join(__dirname, 'history.json');
const MAX_HISTORY = 20;
const OFFLINE_TIMEOUT_MS = 35000; // > 2 lan chu ky heartbeat 15s cua ESP32-S3
const GOLD_REFRESH_MS = 15 * 60 * 1000; // 15 phut

const GOLD_URLS = [
  process.env.GOLD_API_PRIMARY_URL || 'https://www.vang.today/api/prices?type=SJL1L10',
  process.env.GOLD_API_SECONDARY_URL || 'https://www.vang.today/api/prices?type=DOHNL',
];

const VALID_MODES = ['custom', 'temp', 'hum', 'gold'];
const VALID_EFFECTS = ['SL', 'SR', 'PR', 'BL'];

// 4 kich ban nhanh dung cho nut cung D6 (NEXT_SCENARIO)
const QUICK_SCENARIOS = [
  'XIN CHAO QUANG BAO LED 8X32',
  'KHUYEN MAI GIAM GIA 30% HOM NAY',
  'HE THONG HOAT DONG BINH THUONG',
  'CHUC MOT NGAY TOT LANH',
];

// ============================================================================
// 2. TRANG THAI TRONG BO NHO (STATE)
// ============================================================================

const state = {
  mode: 'custom',          // custom | temp | hum | gold
  power: 1,                // 1: Bat, 0: Tat
  text: 'XIN CHAO QUANG BAO LED 8X32',
  displayText: 'XIN CHAO QUANG BAO LED 8X32',
  effect: 'SL',            // SL | SR | PR | BL
  speed: 55,               // 1..100
  brightness: 8,           // 0..15
  scenarioIndex: 0,
};

const device = {
  online: false,
  mqttConnected: false,
  lastSeenAt: null,
  lastSensorAt: null,
  offlineReason: 'Chưa nhận tín hiệu từ ESP32-S3',
};

const sensor = {
  temp: null,
  hum: null,
  updatedAt: null,
};

let gold = {
  brand: 'SJC 9999',
  buy: 134000000,
  sell: 138000000,
  displayText: 'SJC 134.0/138.0TR',
  source: 'Dữ liệu dự phòng',
  stale: true,
  updatedAt: null,
};

let historyLogs = [];
let lastCommand = null;

// ============================================================================
// 3. CAC HAM TIEN ICH XU LY CHUOI, THOI GIAN & LICH SU JSON
// ============================================================================

/** Chuyen chuoi tieng Viet co dau thanh ASCII IN HOA toi da 100 ky tu */
function toAsciiUpper(input, maxLen = 100) {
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

/** Kep gia tri so nguyen trong khoang [min, max] */
function clampInt(val, min, max, fallback) {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n)));
}

/** Anh xa hieu ung Web/API (PR/BL) sang ma firmware Arduino Uno hieu (ST/FD) */
function mapEffectToFirmware(effect) {
  const code = String(effect || 'SL').toUpperCase();
  if (code === 'PR') return 'ST';
  if (code === 'BL') return 'FD';
  if (['SL', 'SR', 'ST', 'FD', 'WP', 'OP'].includes(code)) return code;
  return 'SL';
}

/** Lay thoi gian hien tai theo mui gio Viet Nam (Asia/Ho_Chi_Minh) */
function getVietnamTimeString() {
  return new Date().toLocaleString('vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh',
    hour12: false,
  });
}

/** Nap 20 lenh gan nhat tu tep history.json khi khoi dong server */
function loadHistory() {
  try {
    if (!fs.existsSync(HISTORY_FILE)) return;
    const raw = fs.readFileSync(HISTORY_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      historyLogs = parsed.slice(0, MAX_HISTORY);
    }
  } catch (err) {
    console.warn('[HISTORY] Khong doc duoc history.json:', err.message);
  }
}

/** Ghi lai 20 lenh gan nhat ra tep history.json */
function saveHistory() {
  try {
    fs.writeFileSync(HISTORY_FILE, JSON.stringify(historyLogs, null, 2), 'utf8');
  } catch (err) {
    console.warn('[HISTORY] Loi luu history.json:', err.message);
  }
}

/** Them 1 ban ghi lich su moi vao dau danh sach (giu toi da 20 dong) */
function addLog(source, note) {
  const entry = {
    id: Date.now(),
    time: getVietnamTimeString(),
    source, // WEB | AUTO | HARDWARE_BUTTON
    mode: state.mode,
    power: state.power,
    text: state.displayText,
    effect: state.effect,
    speed: state.speed,
    brightness: state.brightness,
    temp: sensor.temp,
    hum: sensor.hum,
    note,
  };
  historyLogs.unshift(entry);
  if (historyLogs.length > MAX_HISTORY) {
    historyLogs = historyLogs.slice(0, MAX_HISTORY);
  }
  saveHistory();
  return entry;
}

// ============================================================================
// 4. LOGIC TAO CHUOI HIEN THI & LAY GIA VANG SJC
// ============================================================================

/** Tao chuoi hien thi len LED tuong ung voi 4 che do: custom | temp | hum | gold */
function buildDisplayText(mode = state.mode, customText = state.text) {
  if (mode === 'temp') {
    return sensor.temp !== null ? `NHIET DO: ${sensor.temp.toFixed(1)}C` : 'NHIET DO: --.-C';
  }
  if (mode === 'hum') {
    return sensor.hum !== null ? `DO AM: ${sensor.hum.toFixed(1)}%` : 'DO AM: --.-%';
  }
  if (mode === 'gold') {
    return toAsciiUpper(`GIA VANG ${gold.displayText}`, 100);
  }
  return toAsciiUpper(customText, 100) || 'XIN CHAO';
}

/** Goi API cong khai lay gia vang SJC/DOJI, tu dong chuyen sang du phong neu loi */
async function refreshGoldPrice(notifyIfGoldMode = true) {
  for (const url of GOLD_URLS) {
    try {
      const res = await fetch(url, {
        signal: AbortSignal.timeout(7000),
        headers: { Accept: 'application/json', 'User-Agent': 'QuangBaoLED/1.0' },
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();

      if (data && data.success && Number(data.buy) > 0 && Number(data.sell) > 0) {
        const buy = Number(data.buy);
        const sell = Number(data.sell);
        const buyTr = (buy >= 1e6 ? buy / 1e6 : buy).toFixed(1);
        const sellTr = (sell >= 1e6 ? sell / 1e6 : sell).toFixed(1);
        const brand = data.name || 'SJC 9999';
        const shortBrand = /DOJI/i.test(brand) ? 'DOJI' : 'SJC';

        gold = {
          brand,
          buy,
          sell,
          displayText: `${shortBrand} ${buyTr}/${sellTr}TR`,
          source: `vang.today (${brand})`,
          stale: false,
          updatedAt: getVietnamTimeString(),
        };

        // Neu LED dang hien thi gia vang -> tu cap nhat xuong ESP32
        if (notifyIfGoldMode && state.mode === 'gold') {
          const nextText = buildDisplayText('gold');
          if (nextText !== state.displayText) {
            state.displayText = nextText;
            publishCommandToEsp32();
            addLog('AUTO', `Cập nhật giá vàng (${gold.displayText})`);
          }
        }
        broadcastState();
        return { ok: true, gold };
      }
    } catch (err) {
      console.warn(`[GOLD] Nguon ${url} loi: ${err.message}`);
    }
  }

  // Tat ca nguon loi -> giu du lieu du phong va bat co stale = true
  gold = {
    ...gold,
    stale: true,
    source: gold.source.includes('Dự phòng') ? gold.source : `${gold.source} (Dự phòng)`,
    updatedAt: gold.updatedAt || getVietnamTimeString(),
  };
  broadcastState();
  return { ok: false, gold };
}

// ============================================================================
// 5. KHOI TAO EXPRESS, SOCKET.IO & MQTT CLIENT
// ============================================================================

const app = express();
app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

const server = http.createServer(app);
const io = new Server(server, { cors: { origin: '*' } });

const mqttClientId = `quangbao-srv-${Math.random().toString(16).slice(2, 10)}`;
const mqttClient = mqtt.connect(MQTT_BROKER_URL, {
  clientId: mqttClientId,
  clean: true,
  reconnectPeriod: 5000,
});

/** Dong goi lenh JSON 1 dong gui xuong ESP32-S3 -> Arduino Uno */
function buildFirmwareCommand() {
  return {
    p: state.power ? 1 : 0,
    t: toAsciiUpper(state.displayText, 100),
    e: mapEffectToFirmware(state.effect),
    s: clampInt(state.speed, 1, 100, 55),
    b: clampInt(state.brightness, 0, 15, 8),
  };
}

/** Phat lenh hien thi xuong MQTT topic command */
function publishCommandToEsp32() {
  const cmd = buildFirmwareCommand();
  lastCommand = cmd;
  const payload = JSON.stringify(cmd);

  if (mqttClient.connected) {
    mqttClient.publish(TOPICS.command, payload);
    console.log(`[MQTT -> ESP32] ${payload}`);
  } else {
    console.warn('[MQTT] Broker chua ket noi, luu tam lenh:', payload);
  }
  return cmd;
}

/** Tao ban tom tat trang thai day du gui len trinh duyet */
function getFullState() {
  return {
    mode: state.mode,
    power: state.power,
    text: state.text,
    displayText: state.displayText,
    effect: state.effect,
    speed: state.speed,
    brightness: state.brightness,
    device,
    sensor,
    gold,
    logs: historyLogs,
    lastCommand: lastCommand || buildFirmwareCommand(),
  };
}

/** Phat trang thai moi nhat qua Socket.IO cho tat ca trinh duyet */
function broadcastState() {
  io.emit('state', getFullState());
}

/** Ham xu ly chung cho moi lenh thay doi hien thi (tu Web hoac Nut cung) */
function applyDisplayUpdate(payload = {}, source = 'WEB', note = '') {
  const nextMode = VALID_MODES.includes(String(payload.mode || '').toLowerCase())
    ? String(payload.mode).toLowerCase()
    : state.mode;

  const nextPower = payload.power !== undefined ? (Number(payload.power) ? 1 : 0) : state.power;
  const nextText = payload.text !== undefined ? toAsciiUpper(payload.text, 100) || 'XIN CHAO' : state.text;
  const nextEffect = VALID_EFFECTS.includes(String(payload.effect || '').toUpperCase())
    ? String(payload.effect).toUpperCase()
    : state.effect;
  const nextSpeed = payload.speed !== undefined ? clampInt(payload.speed, 1, 100, state.speed) : state.speed;
  const nextBrightness =
    payload.brightness !== undefined ? clampInt(payload.brightness, 0, 15, state.brightness) : state.brightness;

  state.mode = nextMode;
  state.power = nextPower;
  state.text = nextText;
  state.effect = nextEffect;
  state.speed = nextSpeed;
  state.brightness = nextBrightness;
  state.displayText = buildDisplayText(nextMode, nextText);

  const cmd = publishCommandToEsp32();
  const log = addLog(
    source,
    note || (nextPower ? `Chế độ ${nextMode} (${nextEffect}, S:${nextSpeed}, B:${nextBrightness})` : 'Tắt màn hình LED')
  );
  broadcastState();

  return { command: cmd, log, state: getFullState() };
}

// ============================================================================
// 6. XU LY SU KIEN MQTT TU ESP32-S3 (STATUS, SENSOR, BUTTON)
// ============================================================================

mqttClient.on('connect', () => {
  console.log(`[MQTT] Da ket noi ${MQTT_BROKER_URL} (prefix: ${TOPIC_PREFIX})`);
  device.mqttConnected = true;
  mqttClient.subscribe([TOPICS.status, TOPICS.sensor, TOPICS.button]);
  io.emit('device', device);
});

mqttClient.on('close', () => {
  device.mqttConnected = false;
  io.emit('device', device);
});

mqttClient.on('error', (err) => {
  console.error('[MQTT] Loi:', err.message);
});

mqttClient.on('message', (topic, buf) => {
  let data;
  try {
    data = JSON.parse(buf.toString('utf8').trim());
  } catch {
    return;
  }

  // 6.1. Trang thai Online/Offline (LWT), heartbeat (hb) & dong bo lai khi ESP32 vua bat
  if (topic === TOPICS.status) {
    const wasOnline = device.online;
    if (data.online === false) {
      device.online = false;
      device.offlineReason = 'ESP32 mất kết nối (LWT)';
      io.emit('device', device);
      broadcastState();
    } else if (data.online === true) {
      device.online = true;
      device.lastSeenAt = Date.now();
      device.offlineReason = null;

      if (!data.ack && !data.hb) {
        console.log('[SYNC] ESP32 vua online -> gui lai trang thai LED');
        publishCommandToEsp32();
      }

      io.emit('device', device);
      // Chi broadcastState khi chuyen tu Offline -> Online hoac co lenh dong bo, tranh reset form tren Web moi 15s
      if (!wasOnline || (!data.ack && !data.hb)) {
        broadcastState();
      }
    }
    return;
  }

  // 6.2. Du lieu cam bien DHT11 -> cap nhat Web va tu day xuong ESP32 khi o mode temp/hum
  if (topic === TOPICS.sensor) {
    const temp = Number(data.temp);
    const hum = Number(data.hum);
    if (!Number.isFinite(temp) || !Number.isFinite(hum)) return;

    sensor.temp = Math.round(temp * 10) / 10;
    sensor.hum = Math.round(hum * 10) / 10;
    sensor.updatedAt = getVietnamTimeString();

    device.online = true;
    device.lastSeenAt = Date.now();
    device.lastSensorAt = Date.now();
    device.offlineReason = null;

    io.emit('sensor', sensor);
    io.emit('device', device);

    if (state.mode === 'temp' || state.mode === 'hum') {
      const nextText = buildDisplayText(state.mode);
      const changed = nextText !== state.displayText;
      state.displayText = nextText;
      publishCommandToEsp32();
      if (changed) {
        addLog('AUTO', `DHT11 cập nhật ${state.mode === 'temp' ? `${sensor.temp}°C` : `${sensor.hum}%`}`);
      }
      broadcastState();
    }
    return;
  }

  // 6.3. Su kien nut nhan cung D5 / D6 tren mach Arduino
  if (topic === TOPICS.button) {
    const action = String(data.action || '').toUpperCase();
    device.online = true;
    device.lastSeenAt = Date.now();

    if (action === 'TOGGLE_MODE') {
      const nextMode = VALID_MODES[(VALID_MODES.indexOf(state.mode) + 1) % VALID_MODES.length];
      applyDisplayUpdate({ mode: nextMode, power: 1 }, 'HARDWARE_BUTTON', `Nút D5 -> chế độ ${nextMode}`);
    } else if (action === 'NEXT_SCENARIO') {
      state.scenarioIndex = (state.scenarioIndex + 1) % QUICK_SCENARIOS.length;
      applyDisplayUpdate(
        { mode: 'custom', text: QUICK_SCENARIOS[state.scenarioIndex], power: 1 },
        'HARDWARE_BUTTON',
        `Nút D6 -> kịch bản #${state.scenarioIndex + 1}`
      );
    } else if (action === 'TOGGLE_POWER') {
      const nextPower = state.power ? 0 : 1;
      applyDisplayUpdate(
        { power: nextPower },
        'HARDWARE_BUTTON',
        nextPower ? 'Nút D6 (giữ) -> Bật LED' : 'Nút D6 (giữ) -> Tắt LED'
      );
    }
  }
});

// Watchdog kiem tra moi 5 giay: qua 35 giay khong co heartbeat/cam bien -> danh dau Offline
setInterval(() => {
  if (!device.online) return;
  const lastRef = Math.max(device.lastSensorAt || 0, device.lastSeenAt || 0);
  if (lastRef > 0 && Date.now() - lastRef > OFFLINE_TIMEOUT_MS) {
    device.online = false;
    device.offlineReason = 'Quá 35 giây không nhận được tín hiệu từ ESP32-S3';
    io.emit('device', device);
    broadcastState();
  }
}, 5000);

// ============================================================================
// 7. REST API & SOCKET.IO CONNECTION
// ============================================================================

/** Kiem tra trang thai song cua server */
app.get('/api/health', (req, res) => {
  res.json({
    ok: true,
    time: getVietnamTimeString(),
    mqttConnected: device.mqttConnected,
    deviceOnline: device.online,
    mode: state.mode,
    power: state.power,
  });
});

/** Lay toan bo trang thai hien tai (gom cam bien, gia vang, 20 log gan nhat) */
app.get('/api/state', (req, res) => {
  res.json(getFullState());
});

/** API dieu khien chinh: mode (custom|temp|hum|gold), text, speed, brightness, effect, power */
app.post('/api/display', (req, res) => {
  const result = applyDisplayUpdate(req.body || {}, 'WEB');
  res.json({ ok: true, ...result });
});

/** Cap nhat gia vang SJC thu cong */
app.post('/api/gold/refresh', async (req, res) => {
  const result = await refreshGoldPrice(true);
  res.json(result);
});

/** Lay danh sach 20 lenh gan nhat */
app.get('/api/logs', (req, res) => {
  res.json({ items: historyLogs, total: historyLogs.length });
});

/** Fallback cho trinh duyet -> luon tra ve public/index.html */
app.get('*', (req, res, next) => {
  if (req.path.startsWith('/api') || req.path.startsWith('/socket.io')) return next();
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

io.on('connection', (socket) => {
  console.log(`[WS] Trinh duyet ket noi: ${socket.id}`);
  socket.emit('state', getFullState());
});

// ============================================================================
// 8. KHOI DONG SERVER
// ============================================================================

loadHistory();
state.displayText = buildDisplayText(state.mode, state.text);

server.listen(PORT, HOST, () => {
  console.log('=======================================================');
  console.log(`  SERVER QUANG BAO LED 8x32 CHAY TAI http://localhost:${PORT}`);
  console.log(`  MQTT Broker : ${MQTT_BROKER_URL}`);
  console.log(`  Topic Prefix: ${TOPIC_PREFIX}`);
  console.log('=======================================================');

  // Lay gia vang ngay khi khoi dong va lap lai moi 15 phut
  refreshGoldPrice(true);
  setInterval(() => refreshGoldPrice(true), GOLD_REFRESH_MS);
});
