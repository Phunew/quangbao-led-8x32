/*
 * ============================================================================
 * HE THONG HIEN THI MA TRAN DEN QUANG BAO 8x32 - ARDUINO UNO FIRMWARE
 * ============================================================================
 * Phan cung:
 *   - LED MAX7219 4-in-1 (FC16_HW, MAX_DEVICES = 4):
 *       DIN = D8, CS/LOAD = D9, CLK = D10 (Software SPI qua MD_Parola)
 *   - Cam bien DHT11: DATA = D2
 *   - UART SoftwareSerial sang ESP32-S3: RX = D4, TX = D3 (9600 bps)
 *       LUU Y: D3 (TX 5V) -> ESP32 GPIO8 phai qua cau phan ap 1k/2k!
 *   - Nut bam (INPUT_PULLUP, chong doi 200ms):
 *       D5: TOGGLE_MODE (chuyen Manual / Auto)
 *       D6: Bam ngan -> NEXT_SCENARIO; Giu >= 1.5s -> TOGGLE_POWER
 *
 * Giao thuc UART (JSON 1 dong, ket thuc '\n'):
 *   Nhan: {"p":1,"t":"XIN CHAO","e":"SL","s":50,"b":8}
 *   Gui : {"type":"sensor","temp":28.5,"hum":65.0}
 *         {"type":"button","action":"TOGGLE_MODE"}
 * ============================================================================
 */

#include <MD_Parola.h>
#include <MD_MAX72XX.h>
#include <DHT.h>
#include <SoftwareSerial.h>

// --- Cau hinh phan cung ---
#define HARDWARE_TYPE MD_MAX72XX::FC16_HW
#define MAX_DEVICES   4
#define DATA_PIN      8   // DIN
#define CS_PIN        9   // CS / LOAD
#define CLK_PIN       10  // CLK

#define DHT_PIN       2
#define DHT_TYPE      DHT11

#define UART_RX_PIN   4   // Noi voi ESP32 TX (GPIO9)
#define UART_TX_PIN   3   // Qua cau phan ap 1k/2k -> ESP32 RX (GPIO8)
#define UART_BAUD     9600

#define BTN_MODE_PIN  5   // TOGGLE_MODE
#define BTN_ACT_PIN   6   // Bam ngan: NEXT_SCENARIO, Giu >= 1.5s: TOGGLE_POWER

// --- Hang so thoi gian & bo dem (toi uu cho 2KB RAM Uno) ---
#define DEBOUNCE_MS       200UL
#define LONG_PRESS_MS     1500UL
#define SENSOR_PERIOD_MS  5000UL
#define RX_BUF_SIZE       200
#define MAX_TEXT_LEN      100

// Khoi tao doi tuong phan cung
MD_Parola P = MD_Parola(HARDWARE_TYPE, DATA_PIN, CLK_PIN, CS_PIN, MAX_DEVICES);
DHT dht(DHT_PIN, DHT_TYPE);
SoftwareSerial espSerial(UART_RX_PIN, UART_TX_PIN);

// --- Trang thai hien thi hien tai ---
char displayText[MAX_TEXT_LEN + 1] = "CHO KET NOI...";
char currentEffect[3] = "SL";
bool isPowered = true;
uint8_t currentSpeed = 50;      // 1..100
uint8_t currentBrightness = 6;  // 0..15

// --- Bo dem nhan UART ---
char rxBuf[RX_BUF_SIZE];
uint8_t rxIdx = 0;
bool rxOverflow = false;

// --- Bien thoi gian (khong dung delay trong loop) ---
unsigned long lastSensorMs = 0;

// --- Trang thai nut bam D5 (TOGGLE_MODE) ---
bool btnModeLastRaw = HIGH;
bool btnModeStable = HIGH;
unsigned long btnModeChangeMs = 0;
unsigned long btnModeLastTriggerMs = 0;

// --- Trang thai nut bam D6 (NEXT_SCENARIO / TOGGLE_POWER) ---
bool btnActLastRaw = HIGH;
bool btnActStable = HIGH;
unsigned long btnActChangeMs = 0;
unsigned long btnActPressStartMs = 0;
unsigned long btnActLastTriggerMs = 0;
bool btnActLongTriggered = false;

// ============================================================================
// HAM HO TRO PARSE JSON GIAN LUOC (KHONG DUNG ArduinoJson DE TIET KIEM RAM)
// ============================================================================

// Tim vi tri sau dau ':' cua key dang "key":
const char* findJsonKey(const char* json, const char* key) {
  size_t keyLen = strlen(key);
  const char* p = json;
  while (*p) {
    if (*p == '"') {
      p++;
      if (strncmp(p, key, keyLen) == 0 && p[keyLen] == '"') {
        const char* afterKey = p + keyLen + 1;
        while (*afterKey == ' ' || *afterKey == '\t') afterKey++;
        if (*afterKey == ':') {
          afterKey++;
          while (*afterKey == ' ' || *afterKey == '\t') afterKey++;
          return afterKey;
        }
      }
      // Bo qua het chuoi trong ngoac kep (ho tro escape)
      while (*p && *p != '"') {
        if (*p == '\\' && *(p + 1)) p++;
        p++;
      }
      if (*p == '"') p++;
    } else {
      p++;
    }
  }
  return NULL;
}

bool parseJsonInt(const char* json, const char* key, int &outVal) {
  const char* valPtr = findJsonKey(json, key);
  if (!valPtr) return false;
  if (*valPtr == 't' || *valPtr == 'T') {
    outVal = 1;
    return true;
  }
  if (*valPtr == 'f' || *valPtr == 'F') {
    outVal = 0;
    return true;
  }
  if (*valPtr != '-' && (*valPtr < '0' || *valPtr > '9')) return false;
  outVal = atoi(valPtr);
  return true;
}

bool parseJsonString(const char* json, const char* key, char* outBuf, size_t maxLen) {
  const char* valPtr = findJsonKey(json, key);
  if (!valPtr || *valPtr != '"') return false;
  valPtr++; // Bo qua dau '"' mo
  size_t idx = 0;
  while (*valPtr && *valPtr != '"') {
    char c = *valPtr;
    if (c == '\\' && *(valPtr + 1)) {
      valPtr++;
      c = *valPtr;
    }
    // Chi nhan ky tu ASCII in duoc (32..126)
    if (idx < maxLen && c >= 32 && c <= 126) {
      outBuf[idx++] = c;
    }
    valPtr++;
  }
  outBuf[idx] = '\0';
  return true;
}

// ============================================================================
// CAP NHAT HIEN THI LED MAX7219
// ============================================================================

uint16_t speedToParolaDelay(uint8_t s) {
  if (s < 1) s = 1;
  if (s > 100) s = 100;
  return (uint16_t)map(s, 1, 100, 200, 15);
}

void applyDisplay() {
  P.setIntensity(currentBrightness);

  if (!isPowered) {
    P.displayClear();
    P.displayShutdown(true);
    return;
  }

  P.displayShutdown(false);
  uint16_t speedMs = speedToParolaDelay(currentSpeed);
  P.setSpeed(speedMs);

  textPosition_t align = PA_CENTER;
  textEffect_t effectIn = PA_SCROLL_LEFT;
  textEffect_t effectOut = PA_SCROLL_LEFT;
  uint16_t pauseMs = 0;

  if (strcmp(currentEffect, "SL") == 0) {
    align = PA_LEFT;
    effectIn = PA_SCROLL_LEFT;
    effectOut = PA_SCROLL_LEFT;
    pauseMs = 0;
  } else if (strcmp(currentEffect, "SR") == 0) {
    align = PA_RIGHT;
    effectIn = PA_SCROLL_RIGHT;
    effectOut = PA_SCROLL_RIGHT;
    pauseMs = 0;
  } else if (strcmp(currentEffect, "ST") == 0) {
    align = PA_CENTER;
    effectIn = PA_PRINT;
    effectOut = PA_NO_EFFECT;
    pauseMs = 0;
  } else if (strcmp(currentEffect, "FD") == 0) {
    align = PA_CENTER;
    effectIn = PA_FADE;
    effectOut = PA_FADE;
    pauseMs = 1500;
  } else if (strcmp(currentEffect, "WP") == 0) {
    align = PA_CENTER;
    effectIn = PA_WIPE;
    effectOut = PA_WIPE;
    pauseMs = 1500;
  } else if (strcmp(currentEffect, "OP") == 0) {
    align = PA_CENTER;
    effectIn = PA_OPENING;
    effectOut = PA_CLOSING;
    pauseMs = 1500;
  } else {
    // Mac dinh quay ve SL neu hieu ung la
    strcpy(currentEffect, "SL");
    align = PA_LEFT;
    effectIn = PA_SCROLL_LEFT;
    effectOut = PA_SCROLL_LEFT;
    pauseMs = 0;
  }

  P.displayText(displayText, align, speedMs, pauseMs, effectIn, effectOut);
  P.displayReset();
}

void processCommandLine(const char* rawLine) {
  if (!rawLine) return;
  // Bo qua ky tu nhieu dau dong (neu co) va bat dau tu dau '{'
  const char* line = strchr(rawLine, '{');
  if (!line) return;

  Serial.print(F("[UNO] RX: "));
  Serial.println(line);

  bool needReapply = false;
  bool brightnessOnly = false;
  int intVal = 0;
  char strBuf[MAX_TEXT_LEN + 1];

  if (parseJsonInt(line, "p", intVal)) {
    bool newPower = (intVal != 0);
    if (newPower != isPowered) {
      isPowered = newPower;
      needReapply = true;
    }
  }

  if (parseJsonString(line, "t", strBuf, MAX_TEXT_LEN)) {
    strncpy(displayText, strBuf, MAX_TEXT_LEN);
    displayText[MAX_TEXT_LEN] = '\0';
    needReapply = true;
  }

  if (parseJsonString(line, "e", strBuf, 2)) {
    // Ho tro ca ma PR->ST va BL->FD de tuong thich truc tiep
    if (strcmp(strBuf, "PR") == 0) strcpy(strBuf, "ST");
    else if (strcmp(strBuf, "BL") == 0) strcpy(strBuf, "FD");

    if (strcmp(strBuf, "SL") == 0 || strcmp(strBuf, "SR") == 0 ||
        strcmp(strBuf, "ST") == 0 || strcmp(strBuf, "FD") == 0 ||
        strcmp(strBuf, "WP") == 0 || strcmp(strBuf, "OP") == 0) {
      strcpy(currentEffect, strBuf);
      needReapply = true;
    }
  }

  if (parseJsonInt(line, "s", intVal)) {
    if (intVal < 1) intVal = 1;
    if (intVal > 100) intVal = 100;
    currentSpeed = (uint8_t)intVal;
    P.setSpeed(speedToParolaDelay(currentSpeed));
    needReapply = true;
  }

  if (parseJsonInt(line, "b", intVal)) {
    if (intVal < 0) intVal = 0;
    if (intVal > 15) intVal = 15;
    currentBrightness = (uint8_t)intVal;
    P.setIntensity(currentBrightness);
    brightnessOnly = true;
  }

  if (needReapply) {
    applyDisplay();
  } else if (brightnessOnly && isPowered) {
    P.setIntensity(currentBrightness);
  }
}

// ============================================================================
// DOC UART LIEN TUC (TRANG TRAN BUFFER 64 BYTE CUA SoftwareSerial)
// ============================================================================

void pollUart() {
  while (espSerial.available() > 0) {
    char c = (char)espSerial.read();
    if (c == '\r') continue;

    if (c == '\n') {
      if (!rxOverflow && rxIdx > 0) {
        rxBuf[rxIdx] = '\0';
        processCommandLine(rxBuf);
      }
      rxIdx = 0;
      rxOverflow = false;
    } else {
      // Chi bat dau ghi vao bo dem khi gap '{' de tranh nhieu khi ESP32 khoi dong
      if (rxIdx == 0 && c != '{') {
        continue;
      }
      if (rxIdx < RX_BUF_SIZE - 1) {
        rxBuf[rxIdx++] = c;
      } else {
        rxOverflow = true;
      }
    }
  }
}

// ============================================================================
// GUI DU LIEU NUT BAM & CAM BIEN LEN ESP32-S3
// ============================================================================

void sendButtonEvent(const __FlashStringHelper* action) {
  espSerial.print(F("{\"type\":\"button\",\"action\":\""));
  espSerial.print(action);
  espSerial.println(F("\"}"));
}

void pollButtons(unsigned long now) {
  // --- Nut D5: TOGGLE_MODE ---
  bool rawMode = digitalRead(BTN_MODE_PIN);
  if (rawMode != btnModeLastRaw) {
    btnModeLastRaw = rawMode;
    btnModeChangeMs = now;
  }
  if ((now - btnModeChangeMs) >= 30UL && rawMode != btnModeStable) {
    btnModeStable = rawMode;
    if (btnModeStable == LOW && (now - btnModeLastTriggerMs) >= DEBOUNCE_MS) {
      btnModeLastTriggerMs = now;
      sendButtonEvent(F("TOGGLE_MODE"));
    }
  }

  // --- Nut D6: Bam ngan -> NEXT_SCENARIO; Giu >= 1.5s -> TOGGLE_POWER ---
  bool rawAct = digitalRead(BTN_ACT_PIN);
  if (rawAct != btnActLastRaw) {
    btnActLastRaw = rawAct;
    btnActChangeMs = now;
  }
  if ((now - btnActChangeMs) >= 30UL && rawAct != btnActStable) {
    btnActStable = rawAct;
    if (btnActStable == LOW) {
      // Bat dau nhan
      btnActPressStartMs = now;
      btnActLongTriggered = false;
    } else {
      // Tha nut -> neu chua kich hoat nhan giu thi gui bam ngan
      if (!btnActLongTriggered && (now - btnActLastTriggerMs) >= DEBOUNCE_MS) {
        btnActLastTriggerMs = now;
        sendButtonEvent(F("NEXT_SCENARIO"));
      }
    }
  }

  // Kiem tra giu nut >= 1.5 giay
  if (btnActStable == LOW && !btnActLongTriggered && (now - btnActPressStartMs) >= LONG_PRESS_MS) {
    btnActLongTriggered = true;
    btnActLastTriggerMs = now;
    sendButtonEvent(F("TOGGLE_POWER"));
  }
}

void pollSensor(unsigned long now) {
  if ((now - lastSensorMs) < SENSOR_PERIOD_MS) return;
  lastSensorMs = now;

  float h = dht.readHumidity();
  float t = dht.readTemperature();

  if (isnan(h) || isnan(t)) {
    Serial.println(F("[UNO] DHT11 doc loi (NaN)"));
    return; // Bo qua neu doc loi
  }

  espSerial.print(F("{\"type\":\"sensor\",\"temp\":"));
  espSerial.print(t, 1);
  espSerial.print(F(",\"hum\":"));
  espSerial.print(h, 1);
  espSerial.println(F("}"));

  Serial.print(F("[UNO] TX sensor T="));
  Serial.print(t, 1);
  Serial.print(F(" H="));
  Serial.println(h, 1);
}

// ============================================================================
// SETUP & LOOP
// ============================================================================

void setup() {
  Serial.begin(115200);
  pinMode(BTN_MODE_PIN, INPUT_PULLUP);
  pinMode(BTN_ACT_PIN, INPUT_PULLUP);

  espSerial.begin(UART_BAUD);
  dht.begin();

  P.begin();
  P.setIntensity(currentBrightness);
  P.displayClear();
  applyDisplay();

  Serial.println(F("=== ARDUINO UNO LED 8x32 SAN SANG ==="));
}

void loop() {
  // 1. Luon doc UART truoc de khong mat du lieu
  pollUart();

  // 2. Cap nhat hieu ung LED lien tuc (non-blocking)
  if (isPowered) {
    if (P.displayAnimate()) {
      // Voi che do dung yen ST thi giu nguyen khung hinh, cac che do khac lap lai
      if (strcmp(currentEffect, "ST") != 0) {
        P.displayReset();
      }
    }
  }

  // 3. Doc lai UART ngay sau displayAnimate() de giu buffer 64 byte luon rong
  pollUart();

  // 4. Kiem tra nut bam & doc cam bien theo millis()
  unsigned long now = millis();
  pollButtons(now);
  pollSensor(now);
}
