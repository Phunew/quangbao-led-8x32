#include <WiFi.h>
#include <WiFiManager.h>
#include <PubSubClient.h>
#include <ArduinoJson.h>

#define MAY_CHU_MQTT "broker.hivemq.com"
#define CONG_MQTT 1883
#define TIEN_TO_TOPIC "quangbao_esp32s3_duongphu/"
#define TEN_WIFI_CAU_HINH "QuangBao_LED_Setup"
#define MAT_KHAU_CAU_HINH "12345678"
#define CHAN_NUT_BOOT 0
#define CHAN_UART_RX 8
#define CHAN_UART_TX 9
#define TOC_DO_UART 9600
#define CHU_KY_THU_MQTT_MS 5000UL
#define CHU_KY_THU_WIFI_MS 15000UL
#define CHU_KY_NHIP_TIM_MS 15000UL
#define GIU_NUT_XOA_WIFI_MS 3000UL
#define KICH_THUOC_DEM_UART 256

WiFiClient ketNoiMang;
PubSubClient khachMqtt(ketNoiMang);
WiFiManager quanLyWifi;

String chuDeLenh, chuDeTrangThai, chuDeCamBien, chuDeNutBam, maThietBiMqtt;
unsigned long mocThuWifiMs = 0, mocThuMqttMs = 0, mocGuiNhipTimMs = 0, mocGiuNutBootMs = 0;
char boDemUart[KICH_THUOC_DEM_UART];
size_t viTriUart = 0;
bool biTranUart = false;

String taoMaThietBi() {
  uint64_t diaChiMac = ESP.getEfuseMac();
  char boDem[48];
  snprintf(boDem, sizeof(boDem), "quangbao-s3-%04X%08X-%04u",
           (uint16_t)(diaChiMac >> 32), (uint32_t)diaChiMac, (uint16_t)random(1000, 9999));
  return String(boDem);
}

void guiLenhXuongUno(const String& noiDung) {
  Serial1.write('\n');
  Serial1.flush();
  delay(5);
  const size_t DO_LON_GOI = 24;
  for (size_t i = 0; i < noiDung.length(); i += DO_LON_GOI) {
    size_t soByte = (i + DO_LON_GOI <= noiDung.length()) ? DO_LON_GOI : (noiDung.length() - i);
    Serial1.write((const uint8_t*)(noiDung.c_str() + i), soByte);
    Serial1.flush();
    if (i + DO_LON_GOI < noiDung.length()) delay(12);
  }
  Serial1.write('\n');
  Serial1.flush();
  Serial.printf("[UART->UNO] %s\n", noiDung.c_str());
}

void nhanTinNhanMqtt(char* chuDe, byte* duLieu, unsigned int doDai) {
  if (doDai == 0 || doDai >= 480) return;
  String noiDung;
  noiDung.reserve(doDai + 1);
  for (unsigned int i = 0; i < doDai; i++) {
    char kyTu = (char)duLieu[i];
    if (kyTu != '\r' && kyTu != '\n') noiDung += kyTu;
  }
  noiDung.trim();
  if (noiDung.length() == 0 || noiDung[0] != '{') return;
  if (String(chuDe) == chuDeLenh) {
    Serial.printf("[MQTT<-CMD] %s\n", noiDung.c_str());
    guiLenhXuongUno(noiDung);
    khachMqtt.publish(chuDeTrangThai.c_str(), "{\"online\":true,\"ack\":true}", false);
  }
}

void khoiTaoWifiDong() {
  WiFi.mode(WIFI_STA);
  WiFi.setSleep(false);
  WiFi.setTxPower(WIFI_POWER_8_5dBm);
  WiFi.setAutoReconnect(true);
  quanLyWifi.setDebugOutput(false);
  quanLyWifi.setConfigPortalTimeout(180);
  Serial.printf("[WIFI] Portal: %s\n", TEN_WIFI_CAU_HINH);
  if (!quanLyWifi.autoConnect(TEN_WIFI_CAU_HINH, MAT_KHAU_CAU_HINH)) {
    Serial.println("[WIFI] Timeout -> restart");
    delay(500);
    ESP.restart();
  }
  WiFi.setSleep(false);
  WiFi.setTxPower(WIFI_POWER_8_5dBm);
  Serial.printf("[WIFI] IP: %s\n", WiFi.localIP().toString().c_str());
}

void kiemTraNutDoiWifi(unsigned long hienTaiMs) {
  if (digitalRead(CHAN_NUT_BOOT) == LOW) {
    if (mocGiuNutBootMs == 0) mocGiuNutBootMs = hienTaiMs;
    if (hienTaiMs - mocGiuNutBootMs >= GIU_NUT_XOA_WIFI_MS) {
      Serial.println("[WIFI] Reset settings");
      quanLyWifi.resetSettings();
      delay(300);
      ESP.restart();
    }
  } else {
    mocGiuNutBootMs = 0;
  }
}

void duyTriWifi(unsigned long hienTaiMs) {
  if (WiFi.status() == WL_CONNECTED) return;
  if (mocThuWifiMs == 0 || (hienTaiMs - mocThuWifiMs >= CHU_KY_THU_WIFI_MS)) {
    mocThuWifiMs = hienTaiMs;
    Serial.println("[WIFI] Reconnecting");
    WiFi.reconnect();
  }
}

void ketNoiMqtt(unsigned long hienTaiMs) {
  if (WiFi.status() != WL_CONNECTED || khachMqtt.connected()) return;
  if (mocThuMqttMs != 0 && (hienTaiMs - mocThuMqttMs < CHU_KY_THU_MQTT_MS)) return;
  mocThuMqttMs = hienTaiMs;
  if (khachMqtt.connect(maThietBiMqtt.c_str(), nullptr, nullptr, chuDeTrangThai.c_str(), 1, true, "{\"online\":false}")) {
    khachMqtt.subscribe(chuDeLenh.c_str());
    khachMqtt.publish(chuDeTrangThai.c_str(), "{\"online\":true}", true);
    mocGuiNhipTimMs = hienTaiMs;
    Serial.printf("[MQTT] Connected, sub: %s\n", chuDeLenh.c_str());
  } else {
    Serial.printf("[MQTT] Failed, rc=%d\n", khachMqtt.state());
  }
}

void guiNhipTimOnline(unsigned long hienTaiMs) {
  if (khachMqtt.connected() && (hienTaiMs - mocGuiNhipTimMs >= CHU_KY_NHIP_TIM_MS)) {
    mocGuiNhipTimMs = hienTaiMs;
    khachMqtt.publish(chuDeTrangThai.c_str(), "{\"online\":true,\"hb\":true}", false);
  }
}

void xuLyDongUart(const char* dong) {
  if (!dong || dong[0] != '{' || !khachMqtt.connected()) return;
#if ARDUINOJSON_VERSION_MAJOR >= 7
  JsonDocument goiJson;
#else
  StaticJsonDocument<256> goiJson;
#endif
  if (deserializeJson(goiJson, dong)) return;
  const char* loaiTin = goiJson["type"];
  if (!loaiTin) return;
  if (strcmp(loaiTin, "sensor") == 0) {
    khachMqtt.publish(chuDeCamBien.c_str(), dong, false);
    Serial.printf("[UART->MQTT:SENSOR] %s\n", dong);
  } else if (strcmp(loaiTin, "button") == 0) {
    khachMqtt.publish(chuDeNutBam.c_str(), dong, false);
    Serial.printf("[UART->MQTT:BTN] %s\n", dong);
  }
}

void docCongSerial1() {
  while (Serial1.available() > 0) {
    char kyTu = (char)Serial1.read();
    if (kyTu == '\r') continue;
    if (kyTu == '\n') {
      if (!biTranUart && viTriUart > 0) {
        boDemUart[viTriUart] = '\0';
        xuLyDongUart(boDemUart);
      }
      viTriUart = 0;
      biTranUart = false;
    } else if (viTriUart < KICH_THUOC_DEM_UART - 1) {
      boDemUart[viTriUart++] = kyTu;
    } else {
      biTranUart = true;
    }
  }
}

void setup() {
  Serial.begin(115200);
  delay(300);
  Serial.printf("[BOOT] UART RX=%d TX=%d\n", CHAN_UART_RX, CHAN_UART_TX);
  pinMode(CHAN_NUT_BOOT, INPUT_PULLUP);
  Serial1.setRxBufferSize(512);
  Serial1.begin(TOC_DO_UART, SERIAL_8N1, CHAN_UART_RX, CHAN_UART_TX);
  randomSeed((unsigned long)esp_random());

  khoiTaoWifiDong();

  String tienTo = String(TIEN_TO_TOPIC);
  chuDeLenh = tienTo + "command";
  chuDeTrangThai = tienTo + "status";
  chuDeCamBien = tienTo + "sensor";
  chuDeNutBam = tienTo + "button";
  maThietBiMqtt = taoMaThietBi();

  khachMqtt.setServer(MAY_CHU_MQTT, CONG_MQTT);
  khachMqtt.setBufferSize(512);
  khachMqtt.setKeepAlive(30);
  khachMqtt.setSocketTimeout(10);
  khachMqtt.setCallback(nhanTinNhanMqtt);
}

void loop() {
  unsigned long hienTaiMs = millis();
  kiemTraNutDoiWifi(hienTaiMs);
  duyTriWifi(hienTaiMs);
  ketNoiMqtt(hienTaiMs);
  if (khachMqtt.connected()) {
    khachMqtt.loop();
    guiNhipTimOnline(hienTaiMs);
  }
  docCongSerial1();
}