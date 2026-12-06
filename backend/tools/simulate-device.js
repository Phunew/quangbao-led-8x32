/**
 * Cong cu gia lap phan cung ESP32-S3 + Arduino Uno + DHT11 + 2 nut bam
 * Dung de kiem thu he thong qua MQTT broker.hivemq.com khi chua co mach that.
 *
 * Cach chay tuong tac:
 *   node tools/simulate-device.js
 *
 * Cach chay kiem thu tu dong (gui 1 goi sensor + 1 nut bam roi thoat):
 *   node tools/simulate-device.js --once --button TOGGLE_MODE --temp 29.4 --hum 64.0
 */

const path = require('path');
const readline = require('readline');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
const mqtt = require('mqtt');

const BROKER_URL = process.env.MQTT_BROKER_URL || 'mqtt://broker.hivemq.com:1883';
const PREFIX = (process.env.MQTT_TOPIC_PREFIX || 'quangbao_esp32s3_duongphu/').replace(/\/?$/, '/');

const TOPICS = {
  command: `${PREFIX}command`,
  status: `${PREFIX}status`,
  sensor: `${PREFIX}sensor`,
  button: `${PREFIX}button`,
};

const args = process.argv.slice(2);
const onceMode = args.includes('--once');
const getArg = (flag, fallback) => {
  const idx = args.indexOf(flag);
  return idx >= 0 && args[idx + 1] ? args[idx + 1] : fallback;
};

let currentTemp = Number(getArg('--temp', '28.5'));
let currentHum = Number(getArg('--hum', '65.0'));
const onceButton = getArg('--button', 'NEXT_SCENARIO');

const ledState = {
  p: 1,
  t: 'CHO KET NOI...',
  e: 'SL',
  s: 50,
  b: 6,
};

const clientId = `quangbao-sim-${Math.random().toString(16).slice(2, 10)}`;
console.log(`[SIM] Ket noi MQTT broker: ${BROKER_URL} (clientId: ${clientId})`);

const client = mqtt.connect(BROKER_URL, {
  clientId,
  clean: true,
  reconnectPeriod: 3000,
  will: {
    topic: TOPICS.status,
    payload: JSON.stringify({ online: false }),
    qos: 1,
    retain: true,
  },
});

function publishSensor() {
  const jitterTemp = onceMode ? 0 : (Math.random() - 0.5) * 0.4;
  const jitterHum = onceMode ? 0 : (Math.random() - 0.5) * 1.2;
  const payload = {
    type: 'sensor',
    temp: Math.round((currentTemp + jitterTemp) * 10) / 10,
    hum: Math.round(Math.max(20, Math.min(99, currentHum + jitterHum)) * 10) / 10,
  };
  const json = JSON.stringify(payload);
  client.publish(TOPICS.sensor, json);
  console.log(`[SIM -> MQTT sensor] ${json}`);
}

function publishButton(action) {
  const payload = { type: 'button', action };
  const json = JSON.stringify(payload);
  client.publish(TOPICS.button, json);
  console.log(`[SIM -> MQTT button] ${json}`);
}

let sensorTimer = null;

client.on('connect', () => {
  console.log('[SIM] Da ket noi MQTT thanh cong!');
  client.subscribe(TOPICS.command, (err) => {
    if (err) console.error('[SIM] Loi subscribe command:', err.message);
  });

  // Publish trang thai online retained (giong ESP32-S3 that)
  client.publish(TOPICS.status, JSON.stringify({ online: true }), { qos: 1, retain: true });
  console.log('[SIM -> MQTT status] {"online":true} (retained)');

  if (onceMode) {
    setTimeout(() => {
      publishSensor();
    }, 600);
    setTimeout(() => {
      if (onceButton && onceButton !== 'NONE') {
        publishButton(onceButton);
      }
    }, 1400);
    setTimeout(() => {
      console.log('[SIM] Hoan thanh che do --once, dang dong ket noi...');
      client.end(false, () => process.exit(0));
    }, 3200);
    return;
  }

  publishSensor();
  sensorTimer = setInterval(publishSensor, 5000);

  console.log('--------------------------------------------------------');
  console.log('Phim tat mo phong nut cung & cam bien (go so roi Enter):');
  console.log('  1 : Nut D5 -> TOGGLE_MODE (Manual <-> Auto)');
  console.log('  2 : Nut D6 ngan -> NEXT_SCENARIO');
  console.log('  3 : Nut D6 giu >=1.5s -> TOGGLE_POWER');
  console.log('  h : Gia lap nhiet do cao (38.5C) de test canh bao');
  console.log('  n : Dua nhiet do ve binh thuong (28.5C)');
  console.log('  q : Thoat');
  console.log('--------------------------------------------------------');
});

client.on('message', (topic, message) => {
  if (topic !== TOPICS.command) return;
  const raw = message.toString('utf8').trim();
  console.log(`[MQTT -> SIM command] ${raw}`);
  try {
    const cmd = JSON.parse(raw);
    if (cmd.p !== undefined) ledState.p = cmd.p;
    if (cmd.t !== undefined) ledState.t = cmd.t;
    if (cmd.e !== undefined) ledState.e = cmd.e;
    if (cmd.s !== undefined) ledState.s = cmd.s;
    if (cmd.b !== undefined) ledState.b = cmd.b;
    console.log(
      `[ARDUINO LED 8x32] Power=${ledState.p ? 'ON' : 'OFF'} | Effect=${ledState.e} | Speed=${ledState.s} | Bright=${ledState.b} | Text="${ledState.t}"`
    );
    client.publish(TOPICS.status, JSON.stringify({ online: true, ack: true }), { retain: false });
  } catch (err) {
    console.warn('[SIM] Lenh JSON khong hop le:', err.message);
  }
});

client.on('error', (err) => {
  console.error('[SIM] Loi MQTT:', err.message);
});

if (!onceMode && process.stdin.isTTY) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  rl.on('line', (line) => {
    const cmd = line.trim().toLowerCase();
    if (cmd === '1') publishButton('TOGGLE_MODE');
    else if (cmd === '2') publishButton('NEXT_SCENARIO');
    else if (cmd === '3') publishButton('TOGGLE_POWER');
    else if (cmd === 'h') {
      currentTemp = 38.5;
      publishSensor();
    } else if (cmd === 'n') {
      currentTemp = 28.5;
      publishSensor();
    } else if (cmd === 'q') {
      if (sensorTimer) clearInterval(sensorTimer);
      client.publish(TOPICS.status, JSON.stringify({ online: false }), { qos: 1, retain: true }, () => {
        client.end(false, () => process.exit(0));
      });
    }
  });
}

process.on('SIGINT', () => {
  if (sensorTimer) clearInterval(sensorTimer);
  client.publish(TOPICS.status, JSON.stringify({ online: false }), { qos: 1, retain: true }, () => {
    client.end(false, () => process.exit(0));
  });
});
