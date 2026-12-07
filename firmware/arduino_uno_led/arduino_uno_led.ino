#include <MD_Parola.h>
#include <MD_MAX72XX.h>
#include <DHT.h>
#include <SoftwareSerial.h>

#define LOAI_PHAN_CUNG MD_MAX72XX::FC16_HW
#define SO_MODULE_LED 4
#define CHAN_DIN 8
#define CHAN_CS 9
#define CHAN_CLK 10
#define CHAN_DHT 2
#define LOAI_DHT DHT11
#define CHAN_UART_RX 4
#define CHAN_UART_TX 3
#define TOC_DO_UART 9600
#define CHAN_NUT_CHE_DO 5
#define CHAN_NUT_CHUC_NANG 6
#define CHONG_DOI_MS 200UL
#define GIU_NUT_MS 1500UL
#define CHU_KY_CAM_BIEN_MS 5000UL
#define KICH_THUOC_DEM_UART 200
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

bool nutCheDoTruoc = HIGH, nutCheDoOnDinh = HIGH;
unsigned long mocDoiCheDoMs = 0, mocBamCheDoMs = 0;
bool nutChucNangTruoc = HIGH, nutChucNangOnDinh = HIGH, daKichHoatGiuNut = false;
unsigned long mocDoiChucNangMs = 0, mocBatDauGiuMs = 0, mocBamChucNangMs = 0;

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
  manHinhLed.displayText(noiDungHienThi, cauHinh->canLe, doTreMs, cauHinh->thoiGianDungMs, cauHinh->hieuUngVao, cauHinh->hieuUngRa);
  manHinhLed.displayReset();
}

void xuLyDongLenh(const char* dongTho) {
  if (!dongTho) return;
  const char* dongJson = strchr(dongTho, '{');
  if (!dongJson) return;
  bool canVeLai = false, chiDoiDoSang = false;
  int giaTriSo = 0;
  char boDemChu[DO_DAI_CHU_TOI_DA + 1];

  if (docSoNguyenJson(dongJson, "p", giaTriSo) && ((giaTriSo != 0) != nguonLed)) {
    nguonLed = (giaTriSo != 0);
    canVeLai = true;
  }
  if (docChuoiJson(dongJson, "t", boDemChu, DO_DAI_CHU_TOI_DA)) {
    strncpy(noiDungHienThi, boDemChu, DO_DAI_CHU_TOI_DA);
    noiDungHienThi[DO_DAI_CHU_TOI_DA] = '\0';
    canVeLai = true;
  }
  if (docChuoiJson(dongJson, "e", boDemChu, 2)) {
    if (strcmp(boDemChu, "PR") == 0) strcpy(boDemChu, "ST");
    else if (strcmp(boDemChu, "BL") == 0) strcpy(boDemChu, "FD");
    for (uint8_t i = 0; i < sizeof(BANG_HIEU_UNG) / sizeof(BANG_HIEU_UNG[0]); i++) {
      if (strcmp(boDemChu, BANG_HIEU_UNG[i].ma) == 0) {
        strcpy(hieuUngHienTai, boDemChu);
        canVeLai = true;
        break;
      }
    }
  }
  if (docSoNguyenJson(dongJson, "s", giaTriSo)) {
    tocDoChay = (uint8_t)constrain(giaTriSo, 1, 100);
    manHinhLed.setSpeed(tinhDoTreHieuUng(tocDoChay));
    canVeLai = true;
  }
  if (docSoNguyenJson(dongJson, "b", giaTriSo)) {
    doSangLed = (uint8_t)constrain(giaTriSo, 0, 15);
    manHinhLed.setIntensity(doSangLed);
    chiDoiDoSang = true;
  }
  if (canVeLai) capNhatManHinhLed();
  else if (chiDoiDoSang && nguonLed) manHinhLed.setIntensity(doSangLed);
}

void docLienTucUart() {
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

void guiSuKienNutBam(const __FlashStringHelper* hanhDong) {
  congEsp32.print(F("{\"type\":\"button\",\"action\":\""));
  congEsp32.print(hanhDong);
  congEsp32.println(F("\"}"));
}

void kiemTraNutBam(unsigned long hienTaiMs) {
  bool trangThaiCheDo = digitalRead(CHAN_NUT_CHE_DO);
  if (trangThaiCheDo != nutCheDoTruoc) { nutCheDoTruoc = trangThaiCheDo; mocDoiCheDoMs = hienTaiMs; }
  if ((hienTaiMs - mocDoiCheDoMs) >= 30UL && trangThaiCheDo != nutCheDoOnDinh) {
    nutCheDoOnDinh = trangThaiCheDo;
    if (nutCheDoOnDinh == LOW && (hienTaiMs - mocBamCheDoMs) >= CHONG_DOI_MS) {
      mocBamCheDoMs = hienTaiMs;
      guiSuKienNutBam(F("TOGGLE_MODE"));
    }
  }

  bool trangThaiChucNang = digitalRead(CHAN_NUT_CHUC_NANG);
  if (trangThaiChucNang != nutChucNangTruoc) { nutChucNangTruoc = trangThaiChucNang; mocDoiChucNangMs = hienTaiMs; }
  if ((hienTaiMs - mocDoiChucNangMs) >= 30UL && trangThaiChucNang != nutChucNangOnDinh) {
    nutChucNangOnDinh = trangThaiChucNang;
    if (nutChucNangOnDinh == LOW) {
      mocBatDauGiuMs = hienTaiMs;
      daKichHoatGiuNut = false;
    } else if (!daKichHoatGiuNut && (hienTaiMs - mocBamChucNangMs) >= CHONG_DOI_MS) {
      mocBamChucNangMs = hienTaiMs;
      guiSuKienNutBam(F("NEXT_SCENARIO"));
    }
  }
  if (nutChucNangOnDinh == LOW && !daKichHoatGiuNut && (hienTaiMs - mocBatDauGiuMs) >= GIU_NUT_MS) {
    daKichHoatGiuNut = true;
    mocBamChucNangMs = hienTaiMs;
    guiSuKienNutBam(F("TOGGLE_POWER"));
  }
}

void docCamBienDht(unsigned long hienTaiMs) {
  if ((hienTaiMs - mocDocCamBienMs) < CHU_KY_CAM_BIEN_MS) return;
  mocDocCamBienMs = hienTaiMs;
  float doAm = camBienDht.readHumidity(), nhietDo = camBienDht.readTemperature();
  if (isnan(doAm) || isnan(nhietDo)) return;
  congEsp32.print(F("{\"type\":\"sensor\",\"temp\":"));
  congEsp32.print(nhietDo, 1);
  congEsp32.print(F(",\"hum\":"));
  congEsp32.print(doAm, 1);
  congEsp32.println(F("}"));
}

void setup() {
  Serial.begin(115200);
  pinMode(CHAN_NUT_CHE_DO, INPUT_PULLUP);
  pinMode(CHAN_NUT_CHUC_NANG, INPUT_PULLUP);
  congEsp32.begin(TOC_DO_UART);
  camBienDht.begin();
  manHinhLed.begin();
  manHinhLed.setIntensity(doSangLed);
  manHinhLed.displayClear();
  capNhatManHinhLed();
}

void loop() {
  docLienTucUart();
  if (nguonLed && manHinhLed.displayAnimate() && strcmp(hieuUngHienTai, "ST") != 0) manHinhLed.displayReset();
  docLienTucUart();
  unsigned long hienTaiMs = millis();
  kiemTraNutBam(hienTaiMs);
  docCamBienDht(hienTaiMs);
}
