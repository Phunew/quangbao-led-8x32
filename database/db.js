const fs = require('fs');
const path = require('path');
const sqlite3 = require('sqlite3');

const THU_MUC_CSDL = __dirname;
const DUONG_DAN_CSDL = path.join(THU_MUC_CSDL, 'iot.db');

let ketNoiCsdl = null;
let tienTrinhKhoiTao = null;

function chayCauLenhSql(cauLenh, thamSo = []) {
  return new Promise((hoanThanh, tuChoi) => {
    ketNoiCsdl.run(cauLenh, thamSo, function (loi) {
      if (loi) return tuChoi(loi);
      hoanThanh({ lastID: this.lastID, changes: this.changes });
    });
  });
}

function layMotDongSql(cauLenh, thamSo = []) {
  return new Promise((hoanThanh, tuChoi) => {
    ketNoiCsdl.get(cauLenh, thamSo, (loi, dong) => {
      if (loi) return tuChoi(loi);
      hoanThanh(dong || null);
    });
  });
}

function layNhieuDongSql(cauLenh, thamSo = []) {
  return new Promise((hoanThanh, tuChoi) => {
    ketNoiCsdl.all(cauLenh, thamSo, (loi, danhSach) => {
      if (loi) return tuChoi(loi);
      hoanThanh(danhSach || []);
    });
  });
}

function lamTronMotChuSo(giaTri) {
  return giaTri !== null && giaTri !== undefined && Number.isFinite(Number(giaTri))
    ? Math.round(Number(giaTri) * 10) / 10
    : null;
}

function khoiTaoCoSoDuLieu() {
  if (tienTrinhKhoiTao) return tienTrinhKhoiTao;
  tienTrinhKhoiTao = new Promise((hoanThanh, tuChoi) => {
    try {
      if (!fs.existsSync(THU_MUC_CSDL)) fs.mkdirSync(THU_MUC_CSDL, { recursive: true });
      ketNoiCsdl = new sqlite3.Database(DUONG_DAN_CSDL, async (loiMo) => {
        if (loiMo) {
          tienTrinhKhoiTao = null;
          return tuChoi(loiMo);
        }
        try {
          await chayCauLenhSql(
            `CREATE TABLE IF NOT EXISTS cam_bien (
              id INTEGER PRIMARY KEY AUTOINCREMENT,
              temp REAL NOT NULL,
              hum REAL NOT NULL,
              time TEXT NOT NULL,
              ts INTEGER NOT NULL
            )`
          );
          await chayCauLenhSql(
            `CREATE TABLE IF NOT EXISTS lich_su_lenh (
              id INTEGER PRIMARY KEY AUTOINCREMENT,
              time TEXT NOT NULL,
              source TEXT NOT NULL,
              mode TEXT NOT NULL,
              power INTEGER NOT NULL,
              text TEXT NOT NULL,
              effect TEXT NOT NULL,
              speed INTEGER NOT NULL,
              brightness INTEGER NOT NULL,
              temp REAL,
              hum REAL,
              note TEXT,
              ts INTEGER NOT NULL
            )`
          );
          hoanThanh(ketNoiCsdl);
        } catch (loiTaoBang) {
          tienTrinhKhoiTao = null;
          tuChoi(loiTaoBang);
        }
      });
    } catch (loi) {
      tienTrinhKhoiTao = null;
      tuChoi(loi);
    }
  });
  return tienTrinhKhoiTao;
}

async function luuMauCamBienSql(nhietDo, doAm, thoiGian, mocThoiGian = Date.now()) {
  await khoiTaoCoSoDuLieu();
  const ketQua = await chayCauLenhSql(
    'INSERT INTO cam_bien (temp, hum, time, ts) VALUES (?, ?, ?, ?)',
    [nhietDo, doAm, thoiGian, mocThoiGian]
  );
  return { id: ketQua.lastID, temp: nhietDo, hum: doAm, time: thoiGian, ts: mocThoiGian };
}

async function luuLichSuLenhSql(banGhi) {
  await khoiTaoCoSoDuLieu();
  const mocThoiGian = banGhi.ts || Date.now();
  const ketQua = await chayCauLenhSql(
    `INSERT INTO lich_su_lenh
      (time, source, mode, power, text, effect, speed, brightness, temp, hum, note, ts)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      banGhi.time,
      banGhi.source,
      banGhi.mode,
      banGhi.power ? 1 : 0,
      banGhi.text,
      banGhi.effect,
      banGhi.speed,
      banGhi.brightness,
      banGhi.temp ?? null,
      banGhi.hum ?? null,
      banGhi.note || '',
      mocThoiGian,
    ]
  );
  return {
    id: ketQua.lastID,
    time: banGhi.time,
    source: banGhi.source,
    mode: banGhi.mode,
    power: banGhi.power ? 1 : 0,
    text: banGhi.text,
    effect: banGhi.effect,
    speed: banGhi.speed,
    brightness: banGhi.brightness,
    temp: banGhi.temp ?? null,
    hum: banGhi.hum ?? null,
    note: banGhi.note || '',
  };
}

async function layDanhSachLichSuSql(gioiHan = 20) {
  await khoiTaoCoSoDuLieu();
  const [items, dongDem] = await Promise.all([
    layNhieuDongSql(
      `SELECT id, time, source, mode, power, text, effect, speed, brightness, temp, hum, note
       FROM lich_su_lenh
       ORDER BY id DESC
       LIMIT ?`,
      [gioiHan]
    ),
    layMotDongSql('SELECT COUNT(*) AS tong FROM lich_su_lenh'),
  ]);
  return { items, total: dongDem ? Number(dongDem.tong) : items.length };
}

async function layThongKeBaoCaoSql(thoiGianTao, nguongCanhBao = 35, soMauBieuDo = 30, soLichSuToiDa = 20) {
  await khoiTaoCoSoDuLieu();
  const [thongKeHang, cacMauMoiNhat, lichSu] = await Promise.all([
    layMotDongSql(
      `SELECT
        COUNT(*) AS tongSoMau,
        AVG(temp) AS nhietDoTrungBinh,
        MAX(temp) AS nhietDoCaoNhat,
        MIN(temp) AS nhietDoThapNhat,
        AVG(hum) AS doAmTrungBinh,
        MAX(hum) AS doAmCaoNhat,
        MIN(hum) AS doAmThapNhat,
        SUM(CASE WHEN temp > ? THEN 1 ELSE 0 END) AS soLanVuot35Do
       FROM cam_bien`,
      [nguongCanhBao]
    ),
    layNhieuDongSql(
      `SELECT temp, hum, time, ts
       FROM cam_bien
       ORDER BY id DESC
       LIMIT ?`,
      [soMauBieuDo]
    ),
    layDanhSachLichSuSql(soLichSuToiDa),
  ]);

  const tongSoMauCamBien = thongKeHang ? Number(thongKeHang.tongSoMau) : 0;
  const thongKeCamBien = tongSoMauCamBien > 0
    ? {
        nhietDoTrungBinh: lamTronMotChuSo(thongKeHang.nhietDoTrungBinh),
        nhietDoCaoNhat: lamTronMotChuSo(thongKeHang.nhietDoCaoNhat),
        nhietDoThapNhat: lamTronMotChuSo(thongKeHang.nhietDoThapNhat),
        doAmTrungBinh: lamTronMotChuSo(thongKeHang.doAmTrungBinh),
        doAmCaoNhat: lamTronMotChuSo(thongKeHang.doAmCaoNhat),
        doAmThapNhat: lamTronMotChuSo(thongKeHang.doAmThapNhat),
        soLanVuot35Do: Number(thongKeHang.soLanVuot35Do || 0),
      }
    : {
        nhietDoTrungBinh: null,
        nhietDoCaoNhat: null,
        nhietDoThapNhat: null,
        doAmTrungBinh: null,
        doAmCaoNhat: null,
        doAmThapNhat: null,
        soLanVuot35Do: 0,
      };

  return {
    ok: true,
    thoiGianTao,
    tongSoLenh: lichSu.total,
    tongSoMauCamBien,
    thongKeCamBien,
    mauGanNhat: cacMauMoiNhat.reverse(),
    lichSuLenh: lichSu.items,
  };
}

module.exports = {
  DUONG_DAN_CSDL,
  khoiTaoCoSoDuLieu,
  luuMauCamBienSql,
  luuLichSuLenhSql,
  layDanhSachLichSuSql,
  layThongKeBaoCaoSql,
};
