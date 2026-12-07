const mqtt = require('mqtt');
const cron = require('node-cron');
const {
  DEFAULT_AUTO_CONFIG,
  DEFAULT_APP_STATE,
  getSetting,
  setSetting,
  listScenarios,
  getScenarioById,
  insertActivityLog,
} = require('../db');
const {
  VALID_MODES,
  toFirmwareEffect,
  toAsciiUpper,
  clampInt,
  normalizeEffect,
  normalizeMode,
  getVietnamTimeParts,
} = require('../utils/text');
const { GoldService } = require('./goldService');

const DEVICE_OFFLINE_TIMEOUT_MS = 30000;

const MODE_LABELS = {
  custom: 'Văn bản tự nhập',
  temp: 'Nhiệt độ (DHT11)',
  hum: 'Độ ẩm (DHT11)',
  gold: 'Giá vàng SJC',
};

class QuangBaoController {
  constructor(io) {
    this.io = io;
    this.goldService = new GoldService();

    // Nap trang thai cuoi tu SQLite settings va chuan hoa mode moi (custom|temp|hum|gold)
    const savedState = getSetting('app_state', DEFAULT_APP_STATE);
    this.state = {
      ...DEFAULT_APP_STATE,
      ...savedState,
      mode: normalizeMode(savedState?.mode, 'custom'),
      customText: toAsciiUpper(
        savedState?.customText || savedState?.manualText || DEFAULT_APP_STATE.customText,
        100
      ),
      effect: normalizeEffect(savedState?.effect, 'SL'),
      speed: clampInt(savedState?.speed, 1, 100, 55),
      brightness: clampInt(savedState?.brightness, 0, 15, 8),
      power: savedState?.power ? 1 : 0,
    };

    const savedAuto = getSetting('auto_config', DEFAULT_AUTO_CONFIG);
    this.autoConfig = { ...DEFAULT_AUTO_CONFIG, ...(savedAuto || {}) };

    // Trang thai thiet bi & cam bien realtime
    this.device = {
      online: false,
      mqttConnected: false,
      lastSeenAt: null,
      lastSensorAt: null,
      lastAckAt: null,
      offlineReason: 'Chưa nhận tín hiệu từ thiết bị',
    };

    this.sensor = {
      temp: null,
      hum: null,
      updatedAt: null,
    };

    this.lastPublishedCommand = null;

    this.topicPrefix = (process.env.MQTT_TOPIC_PREFIX || 'quangbao_esp32s3_duongphu/').replace(/\/?$/, '/');
    this.topics = {
      command: `${this.topicPrefix}command`,
      status: `${this.topicPrefix}status`,
      sensor: `${this.topicPrefix}sensor`,
      button: `${this.topicPrefix}button`,
    };

    this.mqttClient = null;
    this.watchdogTimer = null;
    this.goldCronJob = null;

    // Dong bo displayText theo mode hien tai khi khoi dong
    this.state.displayText = this.resolveDisplayText(this.state.mode, this.state.customText);
  }

  async start() {
    this.connectMqtt();
    this.startWatchdog();
    this.startCronJobs();

    // Cap nhat gia vang ngay khi khoi dong (khong chan khoi dong server)
    this.refreshGold(true).catch((err) => {
      console.warn('[GOLD] Loi cap nhat gia vang luc khoi dong:', err.message);
    });
  }

  stop() {
    if (this.watchdogTimer) clearInterval(this.watchdogTimer);
    if (this.goldCronJob) this.goldCronJob.stop();
    if (this.mqttClient) this.mqttClient.end(true);
  }

  // ==========================================================================
  // TAO CHUOI HIEN THI THEO 4 CHE DO: custom | temp | hum | gold
  // ==========================================================================

  resolveDisplayText(mode = this.state.mode, customText = this.state.customText) {
    const cleanMode = normalizeMode(mode, 'custom');
    if (cleanMode === 'temp') {
      if (this.sensor.temp !== null && Number.isFinite(this.sensor.temp)) {
        return toAsciiUpper(`NHIET DO: ${this.sensor.temp.toFixed(1)}C`, 100);
      }
      return 'NHIET DO: --.-C';
    }

    if (cleanMode === 'hum') {
      if (this.sensor.hum !== null && Number.isFinite(this.sensor.hum)) {
        return toAsciiUpper(`DO AM: ${this.sensor.hum.toFixed(1)}%`, 100);
      }
      return 'DO AM: --.-%';
    }

    if (cleanMode === 'gold') {
      const gold = this.goldService.getCurrent();
      if (gold && gold.displayText) {
        return toAsciiUpper(`GIA VANG ${gold.displayText}`, 100);
      }
      return 'GIA VANG: DANG CAP NHAT';
    }

    const txt = toAsciiUpper(customText, 100);
    return txt || 'XIN CHAO';
  }

  // ==========================================================================
  // MQTT KET NOI & XU LY TIN NHAN
  // ==========================================================================

  connectMqtt() {
    const brokerUrl = process.env.MQTT_BROKER_URL || 'mqtt://broker.hivemq.com:1883';
    const clientId = `quangbao-backend-${Math.random().toString(16).slice(2, 10)}`;

    console.log(`[MQTT] Ket noi toi ${brokerUrl} (prefix: ${this.topicPrefix})`);

    this.mqttClient = mqtt.connect(brokerUrl, {
      clientId,
      clean: true,
      reconnectPeriod: 5000,
      connectTimeout: 10000,
    });

    this.mqttClient.on('connect', () => {
      console.log('[MQTT] Backend da ket noi broker');
      this.device.mqttConnected = true;
      this.mqttClient.subscribe(
        [this.topics.status, this.topics.sensor, this.topics.button],
        (err) => {
          if (err) console.error('[MQTT] Loi subscribe:', err.message);
        }
      );
      this.emitDevice();
    });

    this.mqttClient.on('reconnect', () => {
      this.device.mqttConnected = false;
      this.emitDevice();
    });

    this.mqttClient.on('close', () => {
      this.device.mqttConnected = false;
      this.emitDevice();
    });

    this.mqttClient.on('error', (err) => {
      console.error('[MQTT] Loi:', err.message);
    });

    this.mqttClient.on('message', (topic, messageBuffer) => {
      const raw = messageBuffer.toString('utf8').trim();
      if (!raw) return;

      let data;
      try {
        data = JSON.parse(raw);
      } catch {
        console.warn(`[MQTT] Bo qua JSON loi tren topic ${topic}: ${raw}`);
        return;
      }

      if (topic === this.topics.status) {
        this.handleDeviceStatus(data);
      } else if (topic === this.topics.sensor) {
        this.handleSensorMessage(data);
      } else if (topic === this.topics.button) {
        this.handleButtonMessage(data);
      }
    });
  }

  handleDeviceStatus(data) {
    const now = Date.now();
    if (data.online === false) {
      this.device.online = false;
      this.device.offlineReason = 'Thiết bị mất kết nối (LWT)';
      this.emitDevice();
      this.emitState();
      return;
    }

    if (data.online === true) {
      this.device.online = true;
      this.device.lastSeenAt = now;
      this.device.offlineReason = null;

      if (data.ack) {
        this.device.lastAckAt = now;
      } else {
        // ESP32 vua ket noi/khoi dong lai -> gui lai trang thai hien tai ngay lap tuc
        console.log('[SYNC] ESP32 online -> dong bo lai trang thai hien tai');
        this.publishCurrentCommand();
      }

      this.emitDevice();
      this.emitState();
    }
  }

  handleSensorMessage(data) {
    const temp = Number(data.temp);
    const hum = Number(data.hum);
    if (!Number.isFinite(temp) || !Number.isFinite(hum)) return;

    const now = Date.now();
    const nowIso = getVietnamTimeParts().isoLocal;

    this.sensor = {
      temp: Math.round(temp * 10) / 10,
      hum: Math.round(hum * 10) / 10,
      updatedAt: nowIso,
    };

    const wasOffline = !this.device.online;
    this.device.online = true;
    this.device.lastSensorAt = now;
    this.device.lastSeenAt = now;
    this.device.offlineReason = null;

    if (wasOffline) {
      this.emitDevice();
    }

    this.io.emit('sensor', this.sensor);

    // Khi o che do temp hoac hum: moi khi DHT11 gui gia tri moi tu MQTT len,
    // Backend tu dong gui chuoi cap nhat moi xuong ESP32
    if (this.state.mode === 'temp' || this.state.mode === 'hum') {
      const nextText = this.resolveDisplayText(this.state.mode);
      const changed = nextText !== this.state.displayText;
      this.state.displayText = nextText;
      this.persistState();

      // Luon gui lenh cap nhat xuong ESP32 khi nhan du lieu cam bien o che do temp/hum
      this.publishCurrentCommand();

      if (changed) {
        const note =
          this.state.mode === 'temp'
            ? `Tự động cập nhật nhiệt độ DHT11 (${this.sensor.temp.toFixed(1)}°C)`
            : `Tự động cập nhật độ ẩm DHT11 (${this.sensor.hum.toFixed(1)}%)`;
        const log = this.recordLog('AUTO', note);
        this.io.emit('log', log);
      }

      this.emitState();
    }
  }

  handleButtonMessage(data) {
    const action = typeof data.action === 'string' ? data.action.trim().toUpperCase() : '';
    if (!action) return;

    const now = Date.now();
    this.device.online = true;
    this.device.lastSeenAt = now;
    this.device.offlineReason = null;

    console.log(`[BUTTON] Nhan su kien nut cung: ${action}`);

    if (action === 'TOGGLE_MODE') {
      const currIdx = VALID_MODES.indexOf(this.state.mode);
      const nextMode = VALID_MODES[(currIdx + 1) % VALID_MODES.length];
      this.applyDisplayControl(
        { mode: nextMode, power: 1 },
        'HARDWARE_BUTTON',
        `Nút D5: Chuyển nguồn hiển thị -> ${MODE_LABELS[nextMode]}`
      );
      return;
    }

    if (action === 'TOGGLE_POWER') {
      const nextPower = this.state.power ? 0 : 1;
      this.applyDisplayControl(
        { power: nextPower },
        'HARDWARE_BUTTON',
        nextPower ? 'Nút D6 (giữ): Bật màn hình LED' : 'Nút D6 (giữ): Tắt màn hình LED'
      );
      return;
    }

    if (action === 'NEXT_SCENARIO') {
      const scenarios = listScenarios();
      if (scenarios.length === 0) return;

      const nextIdx = (Number(this.state.manualScenarioIndex || 0) + 1) % scenarios.length;
      const sc = scenarios[nextIdx];
      this.state.manualScenarioIndex = nextIdx;
      this.state.activeScenarioId = sc.id;

      this.applyDisplayControl(
        {
          mode: 'custom',
          text: sc.text,
          effect: sc.effect,
          speed: sc.speed,
          brightness: sc.brightness,
          power: 1,
        },
        'HARDWARE_BUTTON',
        `Nút D6: Chuyển kịch bản -> ${sc.name}`
      );
    }
  }

  // ==========================================================================
  // WATCHDOG & CRON CAP NHAT GIA VANG
  // ==========================================================================

  startWatchdog() {
    this.watchdogTimer = setInterval(() => {
      if (!this.device.online) return;
      const now = Date.now();
      const refTime = this.device.lastSensorAt || this.device.lastSeenAt;
      if (refTime && now - refTime > DEVICE_OFFLINE_TIMEOUT_MS) {
        this.device.online = false;
        this.device.offlineReason = 'Quá 30 giây không nhận được dữ liệu cảm biến';
        this.emitDevice();
        this.emitState();
      }
    }, 5000);
  }

  startCronJobs() {
    // Cap nhat gia vang SJC moi 15 phut
    this.goldCronJob = cron.schedule(
      '*/15 * * * *',
      () => {
        this.refreshGold(true).catch((err) => {
          console.warn('[CRON GOLD] Loi:', err.message);
        });
      },
      { timezone: process.env.TIMEZONE || 'Asia/Ho_Chi_Minh' }
    );
  }

  // ==========================================================================
  // DIEU KHIEN CHUAN HOA: mode (custom|temp|hum|gold), text, speed, brightness, effect, power
  // ==========================================================================

  applyDisplayControl(payload = {}, source = 'WEB', customNote = null) {
    let baseText = this.state.customText;
    let baseEffect = this.state.effect;
    let baseSpeed = this.state.speed;
    let baseBrightness = this.state.brightness;
    let basePower = this.state.power;
    let baseMode = this.state.mode;
    let note = customNote;

    // Ho tro chon scenario_id neu goi tu API cu
    if (payload.scenario_id !== undefined && payload.scenario_id !== null && payload.scenario_id !== '') {
      const sc = getScenarioById(payload.scenario_id);
      if (!sc) {
        const err = new Error('Không tìm thấy kịch bản được chọn');
        err.statusCode = 404;
        throw err;
      }
      baseMode = 'custom';
      baseText = sc.text;
      baseEffect = sc.effect;
      baseSpeed = sc.speed;
      baseBrightness = sc.brightness;
      this.state.activeScenarioId = sc.id;
      if (!note) note = `Áp dụng kịch bản: ${sc.name}`;
    }

    const mode = payload.mode !== undefined ? normalizeMode(payload.mode, baseMode) : baseMode;
    const power = payload.power !== undefined ? (Number(payload.power) ? 1 : 0) : basePower;
    const customText =
      payload.text !== undefined ? toAsciiUpper(payload.text, 100) || 'XIN CHAO' : baseText;
    const effect =
      payload.effect !== undefined ? normalizeEffect(payload.effect, baseEffect) : baseEffect;
    const speed =
      payload.speed !== undefined ? clampInt(payload.speed, 1, 100, baseSpeed) : baseSpeed;
    const brightness =
      payload.brightness !== undefined
        ? clampInt(payload.brightness, 0, 15, baseBrightness)
        : baseBrightness;

    const displayText = this.resolveDisplayText(mode, customText);

    this.state.mode = mode;
    this.state.power = power;
    this.state.customText = customText;
    this.state.manualText = customText;
    this.state.displayText = displayText;
    this.state.effect = effect;
    this.state.speed = speed;
    this.state.brightness = brightness;

    if (!note) {
      if (power === 0) {
        note = 'Tắt màn hình LED từ Web';
      } else {
        note = `Hiển thị [${MODE_LABELS[mode] || mode}] (${effect}, S:${speed}, B:${brightness})`;
      }
    }

    this.persistState();
    const command = this.publishCurrentCommand();
    const log = this.recordLog(source, note);
    this.emitState();
    this.io.emit('log', log);

    return { command, log, state: this.getFullState() };
  }

  // Tuong thich API cu /api/manual
  applyManualControl(payload = {}) {
    return this.applyDisplayControl({ ...payload, mode: payload.mode || 'custom' }, 'WEB');
  }

  // Tuong thich API cu /api/mode
  switchMode(mode, source = 'WEB', note = null) {
    const normalized = normalizeMode(mode, null);
    if (!normalized) {
      const err = new Error('Chế độ không hợp lệ (chỉ nhận custom, temp, hum, gold)');
      err.statusCode = 400;
      throw err;
    }
    return this.applyDisplayControl(
      { mode: normalized },
      source,
      note || `Chuyển nguồn hiển thị -> ${MODE_LABELS[normalized]}`
    );
  }

  async refreshGold(triggerUpdate = true) {
    const result = await this.goldService.refresh();

    if (triggerUpdate && this.state.mode === 'gold') {
      const nextText = this.resolveDisplayText('gold');
      const changed = nextText !== this.state.displayText;
      this.state.displayText = nextText;
      this.persistState();
      if (changed) {
        this.publishCurrentCommand();
        const log = this.recordLog('AUTO', `Cập nhật giá vàng SJC (${result.gold.displayText})`);
        this.io.emit('log', log);
      }
    }

    this.emitState();
    return result;
  }

  // ==========================================================================
  // PUBLISH MQTT, GHI LOG & EMIT SOCKET.IO
  // ==========================================================================

  buildCommandPayload() {
    return {
      p: this.state.power ? 1 : 0,
      t: toAsciiUpper(this.state.displayText, 100),
      e: toFirmwareEffect(this.state.effect),
      s: clampInt(this.state.speed, 1, 100, 55),
      b: clampInt(this.state.brightness, 0, 15, 8),
    };
  }

  publishCurrentCommand() {
    const cmd = this.buildCommandPayload();
    const jsonLine = JSON.stringify(cmd);
    this.lastPublishedCommand = cmd;

    if (this.mqttClient && this.mqttClient.connected) {
      this.mqttClient.publish(this.topics.command, jsonLine, { qos: 0, retain: false });
      console.log(`[MQTT->CMD] ${jsonLine}`);
    } else {
      console.warn('[MQTT->CMD] Broker chua san sang, da luu trang thai de dong bo sau:', jsonLine);
    }
    return cmd;
  }

  recordLog(source, note = '') {
    const gold = this.goldService.getCurrent();
    return insertActivityLog({
      source,
      mode: this.state.mode,
      power: this.state.power,
      display_text: this.state.displayText,
      effect: this.state.effect,
      speed: this.state.speed,
      brightness: this.state.brightness,
      temp: this.sensor.temp,
      hum: this.sensor.hum,
      gold_price: gold ? gold.displayText : null,
      note,
    });
  }

  persistState() {
    setSetting('app_state', this.state);
  }

  getFullState() {
    return {
      mode: this.state.mode,
      power: this.state.power,
      text: this.state.customText,
      displayText: this.state.displayText,
      effect: this.state.effect,
      speed: this.state.speed,
      brightness: this.state.brightness,
      device: this.device,
      sensor: this.sensor,
      gold: this.goldService.getCurrent(),
      scenarios: listScenarios(),
      serverTime: getVietnamTimeParts(),
      lastCommand: this.lastPublishedCommand || this.buildCommandPayload(),
    };
  }

  emitState() {
    this.io.emit('state', this.getFullState());
  }

  emitDevice() {
    this.io.emit('device', this.device);
  }
}

module.exports = { QuangBaoController };
