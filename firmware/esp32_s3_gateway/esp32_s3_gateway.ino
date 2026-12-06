/*
 * ============================================================================
 * HE THONG HIEN THI MA TRAN DEN QUANG BAO 8x32 - ESP32-S3 GATEWAY FIRMWARE
 * ============================================================================
 * Chuc nang:
 *   - Ket noi Wi-Fi & MQTT broker (non-blocking reconnect moi 5 giay)
 *   - LWT: topic "<prefix>status", payload {"online":false}, retained = true
 *   - Khi ket noi MQTT thanh cong: publish {"online":true} retained = true
 *   - Chuyen tiep 2 chieu:
 *       MQTT "<prefix>command" -> Serial1 (9600 bps, them '\n') + xac nhan len "<prefix>status"
 *       Serial1 (Arduino)      -> parse JSON:
 *           type == "sensor" -> MQTT "<prefix>sensor"
 *           type == "button" -> MQTT "<prefix>button"
 * ============================================================================
 */

#include <WiFi.h>
#include <PubSubClient.h>
#include <ArduinoJson.h>
#include "config.h"

// --- Doi tuong mang & MQTT ---
WiFiClient wifiClient;
PubSubClient mqtt(wifiClient);

// --- Topic MQTT ---
String topicCommand;
String topicStatus;
String topicSensor;
String topicButton;
String mqttClientId;

// --- Bien non-blocking reconnect ---
unsigned long lastWifiAttemptMs = 0;
unsigned long lastMqttAttemptMs = 0;
bool wifiConnecting = false;

// --- Bo dem nhan UART1 ---
#define UART_BUF_SIZE 256
char uartBuf[UART_BUF_SIZE];
size_t uartIdx = 0;
bool uartOverflow = false;

// ============================================================================
// TAO CLIENT ID CO HAU TO NGAU NHIEN TU MAC
// ============================================================================

String buildClientId() {
  uint64_t mac = ESP.getEfuseMac();
  char buf[48];
  uint16_t rnd = (uint16_t)random(1000, 9999);
  snprintf(buf, sizeof(buf), "quangbao-s3-%04X%08X-%04u",
           (uint16_t)(mac >> 32), (uint32_t)mac, rnd);
  return String(buf);
}

// ============================================================================
// XU LY LENH NHAN TU MQTT -> CHUYEN XUONG ARDUINO UNO QUA SERIAL1
// ============================================================================

void onMqttMessage(char* topic, byte* payload, unsigned int length) {
  if (length == 0 || length >= 480) {
    Serial.println(F("[MQTT] Bo qua payload rong hoac qua dai"));
    return;
  }

  String msg;
  msg.reserve(length + 1);
  for (unsigned int i = 0; i < length; i++) {
    char c = (char)payload[i];
    if (c != '\r' && c != '\n') {
      msg += c;
    }
  }
  msg.trim();

  if (msg.length() == 0 || msg[0] != '{') {
    Serial.println(F("[MQTT] Payload khong phai JSON hop le"));
    return;
  }

  if (String(topic) == topicCommand) {
    // Gui xuong Arduino Uno, ket thuc bang '\n'
    Serial1.print(msg);
    Serial1.print('\n');
    Serial.print(F("[MQTT->UART] "));
    Serial.println(msg);

    // Gui xac nhan len topic status (khong ghi de retained online:true)
    mqtt.publish(topicStatus.c_str(), "{\"online\":true,\"ack\":true}", false);
  }
}

// ============================================================================
// QUAN LY KET NOI WI-FI & MQTT (NON-BLOCKING)
// ============================================================================

void ensureWifi(unsigned long now) {
  if (WiFi.status() == WL_CONNECTED) {
    if (wifiConnecting) {
      wifiConnecting = false;
      Serial.print(F("[WiFi] Da ket noi! IP: "));
      Serial.println(WiFi.localIP());
    }
    return;
  }

  if (now - lastWifiAttemptMs >= RECONNECT_INTERVAL_MS || lastWifiAttemptMs == 0) {
    lastWifiAttemptMs = now;
    wifiConnecting = true;
    Serial.print(F("[WiFi] Dang ket noi toi: "));
    Serial.println(WIFI_SSID);
    WiFi.mode(WIFI_STA);
    WiFi.begin(WIFI_SSID, WIFI_PASS);
  }
}

void ensureMqtt(unsigned long now) {
  if (WiFi.status() != WL_CONNECTED) return;
  if (mqtt.connected()) return;

  if (now - lastMqttAttemptMs < RECONNECT_INTERVAL_MS && lastMqttAttemptMs != 0) {
    return;
  }
  lastMqttAttemptMs = now;

  Serial.print(F("[MQTT] Dang ket noi broker "));
  Serial.print(MQTT_BROKER);
  Serial.print(F(" voi clientId: "));
  Serial.println(mqttClientId);

  // LWT: topic status, QoS 1, retained = true, payload {"online":false}
  bool ok = mqtt.connect(
    mqttClientId.c_str(),
    nullptr,
    nullptr,
    topicStatus.c_str(),
    1,
    true,
    "{\"online\":false}"
  );

  if (ok) {
    Serial.println(F("[MQTT] Ket noi thanh cong!"));
    mqtt.subscribe(topicCommand.c_str());
    // Publish trang thai online (retained = true) de backend dong bo lai
    mqtt.publish(topicStatus.c_str(), "{\"online\":true}", true);
  } else {
    Serial.print(F("[MQTT] Ket noi that bai, rc="));
    Serial.println(mqtt.state());
  }
}

// ============================================================================
// DOC DU LIEU TU ARDUINO UNO (SERIAL1) -> PUBLISH LEN MQTT
// ============================================================================

void handleUartLine(const char* line) {
  if (!line || line[0] != '{') return;

#if ARDUINOJSON_VERSION_MAJOR >= 7
  JsonDocument doc;
#else
  StaticJsonDocument<256> doc;
#endif

  DeserializationError err = deserializeJson(doc, line);
  if (err) {
    Serial.print(F("[UART] Bo qua dong loi JSON: "));
    Serial.println(line);
    return;
  }

  const char* type = doc["type"];
  if (!type) return;

  if (!mqtt.connected()) {
    Serial.println(F("[UART] Chua ket noi MQTT, bo qua chuyen tiep"));
    return;
  }

  if (strcmp(type, "sensor") == 0) {
    mqtt.publish(topicSensor.c_str(), line, false);
    Serial.print(F("[UART->MQTT sensor] "));
    Serial.println(line);
  } else if (strcmp(type, "button") == 0) {
    mqtt.publish(topicButton.c_str(), line, false);
    Serial.print(F("[UART->MQTT button] "));
    Serial.println(line);
  }
}

void pollSerial1() {
  while (Serial1.available() > 0) {
    char c = (char)Serial1.read();
    if (c == '\r') continue;

    if (c == '\n') {
      if (!uartOverflow && uartIdx > 0) {
        uartBuf[uartIdx] = '\0';
        handleUartLine(uartBuf);
      }
      uartIdx = 0;
      uartOverflow = false;
    } else {
      if (uartIdx < UART_BUF_SIZE - 1) {
        uartBuf[uartIdx++] = c;
      } else {
        uartOverflow = true;
      }
    }
  }
}

// ============================================================================
// SETUP & LOOP
// ============================================================================

void setup() {
  Serial.begin(115200);
  Serial1.begin(UART_BAUD, SERIAL_8N1, UART_RX_PIN, UART_TX_PIN);
  randomSeed((unsigned long)esp_random());

  String prefix = String(MQTT_TOPIC_PREFIX);
  topicCommand = prefix + "command";
  topicStatus  = prefix + "status";
  topicSensor  = prefix + "sensor";
  topicButton  = prefix + "button";
  mqttClientId = buildClientId();

  mqtt.setServer(MQTT_BROKER, MQTT_PORT);
  mqtt.setBufferSize(512);
  mqtt.setCallback(onMqttMessage);

  Serial.println(F("=== ESP32-S3 GATEWAY KHOI DONG ==="));
}

void loop() {
  unsigned long now = millis();

  ensureWifi(now);
  ensureMqtt(now);

  if (mqtt.connected()) {
    mqtt.loop();
  }

  pollSerial1();
}
