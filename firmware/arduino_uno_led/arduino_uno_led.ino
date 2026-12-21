#include <MD_Parola.h>
#include <MD_MAX72XX.h>
#include <DHT.h>
#include <SoftwareSerial.h>
#include <avr/pgmspace.h>

#define LOAI_PHAN_CUNG MD_MAX72XX::FC16_HW
#define SO_MODULE_LED 4
#define CHAN_DIN 8
#define CHAN_CS 9
#define CHAN_CLK 10
#define CHAN_DHT 2
#define LOAI_DHT DHT11
#define CHAN_UART_RX 4
#define CHAN_UART_TX 3
#define CHAN_NUT_NGUON 5
#define CHAN_NUT_CHE_DO 6
#define TOC_DO_UART 9600
#define CHU_KY_CAM_BIEN_MS 5000UL
#define CHONG_DOI_NUT_MS 230UL
#define GIU_NUT_KICH_BAN_MS 1500UL
#define KICH_THUOC_DEM_UART 220
#define DO_DAI_CHU_TOI_DA 100

MD_Parola manHinhLed(LOAI_PHAN_CUNG, CHAN_DIN, CHAN_CLK, CHAN_CS, SO_MODULE_LED);
DHT camBienDht(CHAN_DHT, LOAI_DHT);
SoftwareSerial congEsp32(CHAN_UART_RX, CHAN_UART_TX);

char noiDungHienThi[DO_DAI_CHU_TOI_DA + 1] = "CHO KET NOI...";
char hieuUngHienTai[3] = "SL";
bool nguonLed = true;
uint8_t tocDoChay = 50;
uint8_t doSangLed = 6;

char boDemNhan[KICH_THUOC_DEM_UART];
uint8_t viTriNhan = 0;
bool biTranBoDem = false;
unsigned long mocDocCamBienMs = 0;

float nhietDoGanNhat = 0.0f;
float doAmGanNhat = 0.0f;
bool daCoCamBien = false;

uint8_t cheDoCucBo = 0;
uint8_t viTriKichBanCucBo = 0;
bool trangThaiTruocD5 = HIGH;
unsigned long mocChongDoiD5Ms = 0;
bool dangNhanD6 = false;
bool daGiuD6 = false;
unsigned long mocNhanD6Ms = 0;
unsigned long mocChongDoiD6Ms = 0;

const char KB_0[] PROGMEM = "XIN CHAO QUANG BAO LED 8X32";
const char KB_1[] PROGMEM = "KHUYEN MAI GIAM GIA 30% HOM NAY";
const char KB_2[] PROGMEM = "HE THONG HOAT DONG BINH THUONG";
const char KB_3[] PROGMEM = "CHUC MOT NGAY TOT LANH";
const char* const BANG_KICH_BAN[] PROGMEM = {KB_0, KB_1, KB_2, KB_3};

struct CauHinhHieuUng {
  const char* ma;
  textPosition_t canLe;
  textEffect_t hieuUngVao;
  textEffect_t hieuUngRa;
  uint16_t thoiGianDungMs;
};

const CauHinhHieuUng BANG_HIEU_UNG[] = {
  {"SL", PA_LEFT, PA_SCROLL_LEFT, PA_SCROLL_LEFT, 0},
  {"SR", PA_RIGHT, PA_SCROLL_RIGHT, PA_SCROLL_RIGHT, 0},
  {"ST", PA_CENTER, PA_PRINT, PA_NO_EFFECT, 0},
  {"FD", PA_CENTER, PA_FADE, PA_FADE, 1500},
  {"WP", PA_CENTER, PA_WIPE, PA_WIPE, 1500},
  {"OP", PA_CENTER, PA_OPENING, PA_CLOSING, 1500}
};

const char* timKhoaJson(const char* chuoiJson, const char* tenKhoa) {
  size_t doDaiKhoa = strlen(tenKhoa);
  const char* conTro = chuoiJson;
  while (*conTro) {
    if (*conTro == '"') {
      conTro++;
      if (strncmp(conTro, tenKhoa, doDaiKhoa) == 0 && conTro[doDaiKhoa] == '"') {
        const char* sauKhoa = conTro + doDaiKhoa + 1;
        while (*sauKhoa == ' ' || *sauKhoa == '\t') sauKhoa++;
        if (*sauKhoa == ':') {
          sauKhoa++;
          while (*sauKhoa == ' ' || *sauKhoa == '\t') sauKhoa++;
          return sauKhoa;
        }
      }
      while (*conTro && *conTro != '"') {
        if (*conTro == '\\' && *(conTro + 1)) conTro++;
        conTro++;
      }
      if (*conTro == '"') conTro++;
    } else conTro++;
  }
  return NULL;
}

bool docSoNguyenJson(const char* chuoiJson, const char* tenKhoa, int& giaTriRa) {
  const char* giaTri = timKhoaJson(chuoiJson, tenKhoa);
  if (!giaTri) return false;
  if (*giaTri == 't' || *giaTri == 'T') { giaTriRa = 1; return true; }
  if (*giaTri == 'f' || *giaTri == 'F') { giaTriRa = 0; return true; }
  if (*giaTri != '-' && (*giaTri < '0' || *giaTri > '9')) return false;
  giaTriRa = atoi(giaTri);
  return true;
}

bool docChuoiJson(const char* chuoiJson, const char* tenKhoa, char* boDemRa, size_t doDaiToiDa) {
  const char* giaTri = timKhoaJson(chuoiJson, tenKhoa);
  if (!giaTri || *giaTri != '"') return false;
  giaTri++;
  size_t viTri = 0;
  while (*giaTri && *giaTri != '"') {
    char kyTu = *giaTri;
    if (kyTu == '\\' && *(giaTri + 1)) { giaTri++; kyTu = *giaTri; }
    if (viTri < doDaiToiDa && kyTu >= 32 && kyTu <= 126) boDemRa[viTri++] = kyTu;
    giaTri++;
  }
  boDemRa[viTri] = '\0';
  return true;
}

uint16_t tinhDoTreHieuUng(uint8_t tocDo) {
  return (uint16_t)map(constrain(tocDo, 1, 100), 1, 100, 200, 15);
}

void capNhatManHinhLed() {
  manHinhLed.setIntensity(doSangLed);
  if (!nguonLed) {
    manHinhLed.displayClear();
    manHinhLed.displayReset();
    manHinhLed.displayShutdown(true);
    return;
  }
  manHinhLed.displayShutdown(false);
  uint16_t doTreMs = tinhDoTreHieuUng(tocDoChay);
  manHinhLed.setSpeed(doTreMs);
  const CauHinhHieuUng* cauHinh = &BANG_HIEU_UNG[0];
  bool daKhop = false;
  for (uint8_t i = 0; i < sizeof(BANG_HIEU_UNG) / sizeof(BANG_HIEU_UNG[0]); i++) {
    if (strcmp(hieuUngHienTai, BANG_HIEU_UNG[i].ma) == 0) {
      cauHinh = &BANG_HIEU_UNG[i];
      daKhop = true;
      break;
    }
  }
  if (!daKhop) strcpy(hieuUngHienTai, "SL");
  manHinhLed.displayClear();
  manHinhLed.displayReset();
  manHinhLed.displayText(noiDungHienThi, cauHinh->canLe, doTreMs, cauHinh->thoiGianDungMs, cauHinh->hieuUngVao, cauHinh->hieuUngRa);
  manHinhLed.displayReset();
}

void napKichBanProgmem(uint8_t chiSo) {
  const char* diaChi = (const char*)pgm_read_word(&(BANG_KICH_BAN[chiSo % 4]));
  strncpy_P(noiDungHienThi, diaChi, DO_DAI_CHU_TOI_DA);
  noiDungHienThi[DO_DAI_CHU_TOI_DA] = '\0';
}

void apDungCheDoCucBo() {
  if (cheDoCucBo == 0) {
    napKichBanProgmem(0);
  } else if (cheDoCucBo == 1) {
    if (daCoCamBien) {
      char chuoiSo[10];
      dtostrf(nhietDoGanNhat, 1, 1, chuoiSo);
      snprintf(noiDungHienThi, sizeof(noiDungHienThi), "%s C", chuoiSo);
    } else {
      strcpy_P(noiDungHienThi, PSTR("CHO ND"));
    }
  } else if (cheDoCucBo == 2) {
    if (daCoCamBien) {
      char chuoiSo[10];
      dtostrf(doAmGanNhat, 1, 1, chuoiSo);
      snprintf(noiDungHienThi, sizeof(noiDungHienThi), "%s %%", chuoiSo);
    } else {
      strcpy_P(noiDungHienThi, PSTR("CHO DA"));
    }
  } else {
    napKichBanProgmem(1);
  }
  nguonLed = true;
  capNhatManHinhLed();
}

void docHaiNutCung(unsigned long hienTaiMs) {
  bool mucD5 = digitalRead(CHAN_NUT_NGUON);
  if (trangThaiTruocD5 == HIGH && mucD5 == LOW && (hienTaiMs - mocChongDoiD5Ms >= CHONG_DOI_NUT_MS)) {
    mocChongDoiD5Ms = hienTaiMs;
    nguonLed = !nguonLed;
    capNhatManHinhLed();
    if (nguonLed) {
      congEsp32.println(F("{\"type\":\"button\",\"action\":\"TOGGLE_POWER\",\"power\":1}"));
      Serial.println(F("[UNO->BTN] D5 power=1"));
    } else {
      congEsp32.println(F("{\"type\":\"button\",\"action\":\"TOGGLE_POWER\",\"power\":0}"));
      Serial.println(F("[UNO->BTN] D5 power=0"));
    }
  }
  trangThaiTruocD5 = mucD5;

  bool mucD6 = digitalRead(CHAN_NUT_CHE_DO);
  if (!dangNhanD6 && mucD6 == LOW && (hienTaiMs - mocChongDoiD6Ms >= CHONG_DOI_NUT_MS)) {
    dangNhanD6 = true;
    daGiuD6 = false;
    mocNhanD6Ms = hienTaiMs;
  } else if (dangNhanD6 && mucD6 == LOW) {
    if (!daGiuD6 && (hienTaiMs - mocNhanD6Ms >= GIU_NUT_KICH_BAN_MS)) {
      daGiuD6 = true;
      mocChongDoiD6Ms = hienTaiMs;
      viTriKichBanCucBo = (viTriKichBanCucBo + 1) % 4;
      napKichBanProgmem(viTriKichBanCucBo);
      nguonLed = true;
      capNhatManHinhLed();
      congEsp32.println(F("{\"type\":\"button\",\"action\":\"NEXT_SCENARIO\"}"));
      Serial.println(F("[UNO->BTN] D6 hold NEXT_SCENARIO"));
    }
  } else if (dangNhanD6 && mucD6 == HIGH) {
    dangNhanD6 = false;
    mocChongDoiD6Ms = hienTaiMs;
    if (!daGiuD6) {
      cheDoCucBo = (cheDoCucBo + 1) % 4;
      apDungCheDoCucBo();
      congEsp32.println(F("{\"type\":\"button\",\"action\":\"TOGGLE_MODE\"}"));
      Serial.println(F("[UNO->BTN] D6 TOGGLE_MODE"));
    }
  }
}

void xuLyDongLenh(const char* dongTho) {
  if (!dongTho) return;
  const char* dongJson = strchr(dongTho, '{');
  if (!dongJson) return;

  Serial.print(F("[UNO<-UART] "));
  Serial.println(dongJson);

  bool canVeLai = false, chiDoiDoSang = false;
  int giaTriSo = 0;
  char boDemChu[DO_DAI_CHU_TOI_DA + 1];

  if (docSoNguyenJson(dongJson, "p", giaTriSo)) {
    bool nguonMoi = (giaTriSo != 0);
    if (nguonMoi != nguonLed) {
      nguonLed = nguonMoi;
      canVeLai = true;
    }
  }
  if (docChuoiJson(dongJson, "t", boDemChu, DO_DAI_CHU_TOI_DA)) {
    if (strcmp(noiDungHienThi, boDemChu) != 0) {
      strncpy(noiDungHienThi, boDemChu, DO_DAI_CHU_TOI_DA);
      noiDungHienThi[DO_DAI_CHU_TOI_DA] = '\0';
      canVeLai = true;
    }
  }
  if (docChuoiJson(dongJson, "e", boDemChu, 2)) {
    if (strcmp(boDemChu, "PR") == 0) strcpy(boDemChu, "ST");
    else if (strcmp(boDemChu, "BL") == 0) strcpy(boDemChu, "FD");
    for (uint8_t i = 0; i < sizeof(BANG_HIEU_UNG) / sizeof(BANG_HIEU_UNG[0]); i++) {
      if (strcmp(boDemChu, BANG_HIEU_UNG[i].ma) == 0 && strcmp(hieuUngHienTai, boDemChu) != 0) {
        strcpy(hieuUngHienTai, boDemChu);
        canVeLai = true;
        break;
      }
    }
  }
  if (docSoNguyenJson(dongJson, "s", giaTriSo)) {
    uint8_t tocDoMoi = (uint8_t)constrain(giaTriSo, 1, 100);
    if (tocDoMoi != tocDoChay) {
      tocDoChay = tocDoMoi;
      canVeLai = true;
    }
  }
  if (docSoNguyenJson(dongJson, "b", giaTriSo)) {
    uint8_t doSangMoi = (uint8_t)constrain(giaTriSo, 0, 15);
    if (doSangMoi != doSangLed) {
      doSangLed = doSangMoi;
      manHinhLed.setIntensity(doSangLed);
      chiDoiDoSang = true;
    }
  }
  if (canVeLai) capNhatManHinhLed();
  else if (chiDoiDoSang && nguonLed) manHinhLed.setIntensity(doSangLed);
}

void docLienTucUart() {
  congEsp32.listen();
  while (congEsp32.available() > 0) {
    char kyTu = (char)congEsp32.read();
    if (kyTu == '\r') continue;
    if (kyTu == '\n') {
      if (!biTranBoDem && viTriNhan > 0) {
        boDemNhan[viTriNhan] = '\0';
        xuLyDongLenh(boDemNhan);
      }
      viTriNhan = 0;
      biTranBoDem = false;
    } else {
      if (viTriNhan == 0 && kyTu != '{') continue;
      if (viTriNhan < KICH_THUOC_DEM_UART - 1) boDemNhan[viTriNhan++] = kyTu;
      else biTranBoDem = true;
    }
  }
}

void docCamBienDht(unsigned long hienTaiMs) {
  if ((hienTaiMs - mocDocCamBienMs) < CHU_KY_CAM_BIEN_MS) return;
  mocDocCamBienMs = hienTaiMs;
  float doAm = camBienDht.readHumidity(), nhietDo = camBienDht.readTemperature();
  if (isnan(doAm) || isnan(nhietDo)) return;
  nhietDoGanNhat = nhietDo;
  doAmGanNhat = doAm;
  daCoCamBien = true;
  char chuoiNhiet[10], chuoiAm[10], goiCamBien[64];
  dtostrf(nhietDo, 1, 1, chuoiNhiet);
  dtostrf(doAm, 1, 1, chuoiAm);
  snprintf(goiCamBien, sizeof(goiCamBien), "{\"type\":\"sensor\",\"temp\":%s,\"hum\":%s}", chuoiNhiet, chuoiAm);
  congEsp32.println(goiCamBien);
}

void setup() {
  Serial.begin(115200);
  pinMode(CHAN_NUT_NGUON, INPUT_PULLUP);
  pinMode(CHAN_NUT_CHE_DO, INPUT_PULLUP);
  congEsp32.begin(TOC_DO_UART);
  congEsp32.listen();
  camBienDht.begin();
  manHinhLed.begin();
  manHinhLed.setIntensity(doSangLed);
  manHinhLed.displayClear();
  capNhatManHinhLed();
  Serial.println(F("[UNO] Ready RX=4 TX=3 D5=PWR D6=MODE"));
}

void loop() {
  unsigned long hienTaiMs = millis();
  docLienTucUart();
  docHaiNutCung(hienTaiMs);
  if (nguonLed && manHinhLed.displayAnimate() && strcmp(hieuUngHienTai, "ST") != 0) manHinhLed.displayReset();
  docLienTucUart();
  docCamBienDht(hienTaiMs);
}
