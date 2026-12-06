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
  toAsciiUpper,
  clampInt,
  normalizeEffect,
  getVietnamTimeParts,
} = require('../utils/text');
const { GoldService } = require('./goldService');

const DEVICE_OFFLINE_TIMEOUT_MS = 30000;

class QuangBaoController {
  constructor(io) {
    this.io = io;
    this.goldService = new GoldService();

    // Nap trang thai cuoi tu SQLite settings
    const savedState = getSetting('app_state', DEFAULT_APP_STATE);
    this.state = { ...DEFAULT_APP_STATE, ...savedState };

    const savedAuto = getSetting('auto_config', DEFAULT_AUTO_CONFIG);
    this.autoConfig = this.mergeAutoConfig(savedAuto);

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
    this.lastAlertActive = false;

    this.topicPrefix = (process.env.MQTT_TOPIC_PREFIX || 'quangbao_esp32s3_duongphu/').replace(/\/?$/, '/');
    this.topics = {
      command: `${this.topicPrefix}command`,
      status: `${this.topicPrefix}status`,
      sensor: `${this.topicPrefix}sensor`,
      button: `${this.topicPrefix}button`,
    };

    this.mqttClient = null;
    this.watchdogTimer = null;
    this.autoCronJob = null;
    this.goldCronJob = null;
  }

  mergeAutoConfig(input) {
    const base = JSON.parse(JSON.stringify(DEFAULT_AUTO_CONFIG));
    if (!input || typeof input !== 'object') return base;

    const merged = {
      ...base,
      ...input,
      greetings: {
        morning: { ...base.greetings.morning, ...(input.greetings?.morning || {}) },
        noon: { ...base.greetings.noon, ...(input.greetings?.noon || {}) },
        afternoon: { ...base.greetings.afternoon, ...(input.greetings?.afternoon || {}) },
        evening: { ...base.greetings.evening, ...(input.greetings?.evening || {}) },
      },
      autoScenarios:
        Array.isArray(input.autoScenarios) && input.autoScenarios.length > 0
          ? input.autoScenarios
          : base.autoScenarios,
    };

    return merged;
  }

  async start() {
    this.connectMqtt();
    this.startWatchdog();
    this.startCronJobs();

    // Cap nhat gia vang ngay khi khoi dong (khong chan khoi dong server)
    this.refreshGold(false).catch((err) => {
      console.warn('[GOLD] Loi cap nhat gia vang luc khoi dong:', err.message);
    });
  }

  stop() {
    if (this.watchdogTimer) clearInterval(this.watchdogTimer);
    if (this.autoCronJob) this.autoCronJob.stop();
    if (this.goldCronJob) this.goldCronJob.stop();
    if (this.mqttClient) this.mqttClient.end(true);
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

    // Neu dang o che do AUTO va tinh trang vuot nguong nhiet do thay doi -> cap nhat ngay
    if (this.state.mode === 'AUTO') {
      const alertNow = this.sensor.temp >= Number(this.autoConfig.tempThreshold);
      if (alertNow !== this.lastAlertActive) {
        this.lastAlertActive = alertNow;
        this.evaluateAutoDisplay({
          source: 'AUTO',
          note: alertNow
            ? `Cảnh báo nhiệt độ cao (${this.sensor.temp}°C >= ${this.autoConfig.tempThreshold}°C)`
            : `Nhiệt độ trở về bình thường (${this.sensor.temp}°C)`,
        });
      }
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
      const nextMode = this.state.mode === 'MANUAL' ? 'AUTO' : 'MANUAL';
      this.switchMode(nextMode, 'HARDWARE_BUTTON', 'Nút D5: Chuyển chế độ Manual/Auto');
      return;
    }

    if (action === 'TOGGLE_POWER') {
      const nextPower = this.state.power ? 0 : 1;
      this.state.power = nextPower;
      this.persistState();
      this.publishCurrentCommand();
      const log = this.recordLog('HARDWARE_BUTTON', nextPower ? 'Nút D6 (giữ): Bật màn hình' : 'Nút D6 (giữ): Tắt màn hình');
      this.emitState();
      this.io.emit('log', log);
      return;
    }

    if (action === 'NEXT_SCENARIO') {
      if (this.state.mode === 'MANUAL') {
        const scenarios = listScenarios();
        if (scenarios.length === 0) return;

        const nextIdx = (Number(this.state.manualScenarioIndex || 0) + 1) % scenarios.length;
        const sc = scenarios[nextIdx];
        this.state.manualScenarioIndex = nextIdx;
        this.state.activeScenarioId = sc.id;
        this.state.manualText = toAsciiUpper(sc.text, 100);
        this.state.manualEffect = normalizeEffect(sc.effect, 'SL');
        this.state.manualSpeed = clampInt(sc.speed, 1, 100, 50);
        this.state.manualBrightness = clampInt(sc.brightness, 0, 15, 8);
        this.state.displayText = this.state.manualText;
        this.state.effect = this.state.manualEffect;
        this.state.speed = this.state.manualSpeed;
        this.state.brightness = this.state.manualBrightness;
        this.state.power = 1;

        this.persistState();
        this.publishCurrentCommand();
        const log = this.recordLog('HARDWARE_BUTTON', `Nút D6: Chuyển kịch bản Manual -> ${sc.name}`);
        this.emitState();
        this.io.emit('log', log);
      } else {
        // AUTO mode: chuyen vong tron qua danh sach kich ban Auto
        const autoScenarios = this.autoConfig.autoScenarios || [];
        if (autoScenarios.length === 0) return;

        const nextIdx = (Number(this.state.autoScenarioIndex || 0) + 1) % autoScenarios.length;
        const sc = autoScenarios[nextIdx];
        this.state.autoScenarioIndex = nextIdx;
        this.autoConfig.showGreeting = Boolean(sc.showGreeting);
        this.autoConfig.showTime = Boolean(sc.showTime);
        this.autoConfig.showEnv = Boolean(sc.showEnv);
        this.autoConfig.showGold = Boolean(sc.showGold);
        setSetting('auto_config', this.autoConfig);

        this.evaluateAutoDisplay({
          source: 'HARDWARE_BUTTON',
          force: true,
          note: `Nút D6: Chuyển kịch bản Auto -> ${sc.name}`,
        });
      }
    }
  }

  // ==========================================================================
  // WATCHDOG & CRON JOBS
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
    // Cap nhat gia vang moi 15 phut
    this.goldCronJob = cron.schedule(
      '*/15 * * * *',
      () => {
        this.refreshGold(true).catch((err) => {
          console.warn('[CRON GOLD] Loi:', err.message);
        });
      },
      { timezone: process.env.TIMEZONE || 'Asia/Ho_Chi_Minh' }
    );

    // Kiem tra chuoi Auto moi phut (chi publish + ghi log khi chuoi/trang thai thuc su thay doi)
    this.autoCronJob = cron.schedule(
      '* * * * *',
      () => {
        if (this.state.mode === 'AUTO') {
          this.evaluateAutoDisplay({
            source: 'AUTO',
            force: false,
            note: 'Cập nhật tự động theo phút',
          });
        }
      },
      { timezone: process.env.TIMEZONE || 'Asia/Ho_Chi_Minh' }
    );
  }

  // ==========================================================================
  // LOGIC TAO CHUOI AUTO
  // ==========================================================================

  isHourInRange(hour, startHour, endHour) {
    if (startHour === endHour) return true;
    if (startHour < endHour) {
      return hour >= startHour && hour < endHour;
    }
    // Khung gio vuot qua 0h (vi du 18 -> 5)
    return hour >= startHour || hour < endHour;
  }

  getGreetingForHour(hour, config = this.autoConfig) {
    const g = config.greetings || DEFAULT_AUTO_CONFIG.greetings;
    const order = ['morning', 'noon', 'afternoon', 'evening'];
    for (const slot of order) {
      const item = g[slot];
      if (item && this.isHourInRange(hour, Number(item.startHour), Number(item.endHour))) {
        return toAsciiUpper(item.text || '', 40);
      }
    }
    return 'XIN CHAO';
  }

  buildAutoDisplay(config = this.autoConfig) {
    const timeParts = getVietnamTimeParts();
    const parts = [];

    if (config.showGreeting) {
      const greeting = this.getGreetingForHour(timeParts.hour, config);
      if (greeting) parts.push(greeting);
    }

    if (config.showTime) {
      // Gio dang HH:MM, KHONG hien thi giay
      parts.push(timeParts.hhmm);
    }

    if (config.showEnv) {
      if (this.sensor.temp !== null && this.sensor.hum !== null) {
        parts.push(`${this.sensor.temp.toFixed(1)}C ${Math.round(this.sensor.hum)}%`);
      } else {
        parts.push('--C --%');
      }
    }

    if (config.showGold) {
      const gold = this.goldService.getCurrent();
      if (gold && gold.displayText) {
        parts.push(gold.displayText);
      }
    }

    let text = parts.join(' - ');
    if (!text) text = timeParts.hhmm;

    let effect = normalizeEffect(config.effect, 'SL');
    let speed = clampInt(config.speed, 1, 100, 50);
    const brightness = clampInt(config.brightness, 0, 15, 8);

    const isAlert =
      this.sensor.temp !== null &&
      Number.isFinite(Number(config.tempThreshold)) &&
      this.sensor.temp >= Number(config.tempThreshold);

    if (isAlert) {
      const alertPrefix = toAsciiUpper(config.alertText || 'CANH BAO NHIET DO CAO!', 45);
      text = `${alertPrefix} ${text}`;
      effect = normalizeEffect(config.alertEffect, 'WP');
      speed = clampInt(config.alertSpeed, 1, 100, 80);
    }

    return {
      text: toAsciiUpper(text, 100),
      effect,
      speed,
      brightness,
      isAlert,
    };
  }

  evaluateAutoDisplay({ source = 'AUTO', force = false, note = 'Cập nhật Auto' } = {}) {
    const built = this.buildAutoDisplay(this.autoConfig);
    this.lastAlertActive = built.isAlert;

    const changed =
      force ||
      this.state.displayText !== built.text ||
      this.state.effect !== built.effect ||
      this.state.speed !== built.speed ||
      this.state.brightness !== built.brightness;

    if (!changed) {
      return { changed: false, state: this.getFullState() };
    }

    this.state.displayText = built.text;
    this.state.effect = built.effect;
    this.state.speed = built.speed;
    this.state.brightness = built.brightness;

    this.persistState();
    const cmd = this.publishCurrentCommand();
    const log = this.recordLog(source, note);
    this.emitState();
    this.io.emit('log', log);

    return { changed: true, command: cmd, log, state: this.getFullState() };
  }

  // ==========================================================================
  // DIEU KHIEN TU WEB API
  // ==========================================================================

  applyManualControl(payload = {}) {
    let base = {
      power: this.state.power,
      text: this.state.manualText,
      effect: this.state.manualEffect,
      speed: this.state.manualSpeed,
      brightness: this.state.manualBrightness,
    };
    let note = 'Điều khiển Manual từ Web';

    if (payload.scenario_id !== undefined && payload.scenario_id !== null && payload.scenario_id !== '') {
      const sc = getScenarioById(payload.scenario_id);
      if (!sc) {
        const err = new Error('Không tìm thấy kịch bản được chọn');
        err.statusCode = 404;
        throw err;
      }
      base = {
        ...base,
        text: sc.text,
        effect: sc.effect,
        speed: sc.speed,
        brightness: sc.brightness,
      };
      this.state.activeScenarioId = sc.id;
      const all = listScenarios();
      const idx = all.findIndex((item) => item.id === sc.id);
      if (idx >= 0) this.state.manualScenarioIndex = idx;
      note = `Áp dụng kịch bản: ${sc.name}`;
    }

    const power = payload.power !== undefined ? (Number(payload.power) ? 1 : 0) : base.power;
    const rawText = payload.text !== undefined ? payload.text : base.text;
    const normalizedText = toAsciiUpper(rawText, 100);
    const effect = payload.effect !== undefined ? normalizeEffect(payload.effect, base.effect) : base.effect;
    const speed = payload.speed !== undefined ? clampInt(payload.speed, 1, 100, base.speed) : base.speed;
    const brightness =
      payload.brightness !== undefined ? clampInt(payload.brightness, 0, 15, base.brightness) : base.brightness;

    this.state.mode = 'MANUAL';
    this.state.power = power;
    this.state.manualText = normalizedText;
    this.state.manualEffect = effect;
    this.state.manualSpeed = speed;
    this.state.manualBrightness = brightness;

    this.state.displayText = normalizedText;
    this.state.effect = effect;
    this.state.speed = speed;
    this.state.brightness = brightness;

    this.persistState();
    const command = this.publishCurrentCommand();
    const log = this.recordLog('WEB', note);
    this.emitState();
    this.io.emit('log', log);

    return { command, log, state: this.getFullState() };
  }

  switchMode(mode, source = 'WEB', note = null) {
    const targetMode = String(mode || '').toUpperCase();
    if (!['MANUAL', 'AUTO'].includes(targetMode)) {
      const err = new Error('Chế độ không hợp lệ (chỉ nhận MANUAL hoặc AUTO)');
      err.statusCode = 400;
      throw err;
    }

    this.state.mode = targetMode;

    if (targetMode === 'AUTO') {
      const result = this.evaluateAutoDisplay({
        source,
        force: true,
        note: note || 'Chuyển sang chế độ Tự động (Auto)',
      });
      return result;
    }

    // Chuyen ve MANUAL: khoi phuc noi dung Manual gan nhat
    this.state.displayText = this.state.manualText;
    this.state.effect = this.state.manualEffect;
    this.state.speed = this.state.manualSpeed;
    this.state.brightness = this.state.manualBrightness;

    this.persistState();
    const command = this.publishCurrentCommand();
    const log = this.recordLog(source, note || 'Chuyển sang chế độ Thủ công (Manual)');
    this.emitState();
    this.io.emit('log', log);

    return { command, log, state: this.getFullState() };
  }

  updateAutoConfig(payload = {}) {
    const validated = this.validateAutoConfig(payload);
    this.autoConfig = validated;
    setSetting('auto_config', this.autoConfig);

    if (payload.activate === true) {
      this.state.mode = 'AUTO';
    }

    let result = { changed: false };
    if (this.state.mode === 'AUTO') {
      result = this.evaluateAutoDisplay({
        source: 'WEB',
        force: true,
        note: 'Cập nhật cấu hình chế độ Tự động (Auto)',
      });
    } else {
      this.emitState();
    }

    return {
      autoConfig: this.autoConfig,
      preview: this.buildAutoDisplay(this.autoConfig),
      applied: this.state.mode === 'AUTO',
      command: result.command || null,
      state: this.getFullState(),
    };
  }

  validateAutoConfig(payload) {
    const next = this.mergeAutoConfig(this.autoConfig);

    const slots = ['morning', 'noon', 'afternoon', 'evening'];
    if (payload.greetings && typeof payload.greetings === 'object') {
      for (const slot of slots) {
        const incoming = payload.greetings[slot];
        if (!incoming) continue;
        const startHour = clampInt(incoming.startHour, 0, 23, next.greetings[slot].startHour);
        const endHour = clampInt(incoming.endHour, 0, 23, next.greetings[slot].endHour);
        const text = toAsciiUpper(incoming.text ?? next.greetings[slot].text, 40);
        if (!text) {
          const err = new Error(`Lời chào khung giờ ${slot} không được rỗng`);
          err.statusCode = 400;
          throw err;
        }
        next.greetings[slot] = { startHour, endHour, text };
      }
    }

    if (payload.showGreeting !== undefined) next.showGreeting = Boolean(payload.showGreeting);
    if (payload.showTime !== undefined) next.showTime = Boolean(payload.showTime);
    if (payload.showEnv !== undefined) next.showEnv = Boolean(payload.showEnv);
    if (payload.showGold !== undefined) next.showGold = Boolean(payload.showGold);

    if (payload.tempThreshold !== undefined) {
      const t = Number(payload.tempThreshold);
      if (!Number.isFinite(t) || t < 0 || t > 80) {
        const err = new Error('Ngưỡng nhiệt độ cảnh báo phải từ 0 đến 80°C');
        err.statusCode = 400;
        throw err;
      }
      next.tempThreshold = Math.round(t * 10) / 10;
    }

    if (payload.alertText !== undefined) {
      next.alertText = toAsciiUpper(payload.alertText, 45) || 'CANH BAO NHIET DO CAO!';
    }
    if (payload.alertEffect !== undefined) {
      next.alertEffect = normalizeEffect(payload.alertEffect, next.alertEffect);
    }
    if (payload.alertSpeed !== undefined) {
      next.alertSpeed = clampInt(payload.alertSpeed, 1, 100, next.alertSpeed);
    }
    if (payload.effect !== undefined) {
      next.effect = normalizeEffect(payload.effect, next.effect);
    }
    if (payload.speed !== undefined) {
      next.speed = clampInt(payload.speed, 1, 100, next.speed);
    }
    if (payload.brightness !== undefined) {
      next.brightness = clampInt(payload.brightness, 0, 15, next.brightness);
    }

    return next;
  }

  async refreshGold(triggerAutoUpdate = true) {
    const result = await this.goldService.refresh();
    this.emitState();

    if (triggerAutoUpdate && this.state.mode === 'AUTO') {
      this.evaluateAutoDisplay({
        source: 'AUTO',
        force: false,
        note: `Cập nhật giá vàng (${result.gold.displayText})`,
      });
    }

    return result;
  }

  // ==========================================================================
  // PUBLISH MQTT, GHI LOG & EMIT SOCKET.IO
  // ==========================================================================

  buildCommandPayload() {
    return {
      p: this.state.power ? 1 : 0,
      t: toAsciiUpper(this.state.displayText, 100),
      e: normalizeEffect(this.state.effect, 'SL'),
      s: clampInt(this.state.speed, 1, 100, 50),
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
      displayText: this.state.displayText,
      effect: this.state.effect,
      speed: this.state.speed,
      brightness: this.state.brightness,
      manual: {
        text: this.state.manualText,
        effect: this.state.manualEffect,
        speed: this.state.manualSpeed,
        brightness: this.state.manualBrightness,
        activeScenarioId: this.state.activeScenarioId,
      },
      autoConfig: this.autoConfig,
      autoPreview: this.buildAutoDisplay(this.autoConfig),
      autoScenarioIndex: this.state.autoScenarioIndex || 0,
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
