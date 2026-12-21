const path = require('path');
const http = require('http');
const express = require('express');
const cors = require('cors');
const mqtt = require('mqtt');
const { Server } = require('socket.io');
const {
  khoiTaoCoSoDuLieu,
  luuMauCamBienSql,
  luuLichSuLenhSql,
  layDanhSachLichSuSql,
  layThongKeBaoCaoSql,
} = require('./database/db');

const CONG_CHAY = Number(process.env.PORT || 3000);
const DIA_CHI_LANG_NGHE = '0.0.0.0';
const DIA_CHI_MQTT = process.env.MQTT_BROKER_URL || 'mqtt://broker.hivemq.com:1883';
const TIEN_TO_TOPIC = (process.env.MQTT_TOPIC_PREFIX || 'quangbao_esp32s3_duongphu/').replace(/\/?$/, '/');
const CHU_DE_MQTT = {
  lenh: `${TIEN_TO_TOPIC}command`,
  trangThai: `${TIEN_TO_TOPIC}status`,
  camBien: `${TIEN_TO_TOPIC}sensor`,
  nutBam: `${TIEN_TO_TOPIC}button`,
};
const SO_LICH_SU_HIEN_THI = 20;
const SO_LICH_SU_LAY_SQL = 500;
const SO_MAU_BIEU_DO = 30;
const NGUONG_CANH_BAO_NHIET_DO = 35;
const THOI_GIAN_MAT_KET_NOI_MS = 35000;
const CHU_KY_GIA_VANG_MS = 15 * 60 * 1000;
const DANH_SACH_NGUON_VANG = [
  process.env.GOLD_API_PRIMARY_URL || 'https://www.vang.today/api/prices?type=SJL1L10',
  process.env.GOLD_API_SECONDARY_URL || 'https://www.vang.today/api/prices?type=DOHNL',
];
const CHE_DO_HOP_LE = ['custom', 'temp', 'hum', 'gold'];
const HIEU_UNG_HOP_LE = ['SL', 'SR', 'PR', 'ST', 'BL', 'FD', 'WP', 'OP'];
const KICH_BAN_NHANH = [
  'XIN CHAO QUANG BAO LED 8X32',
  'KHUYEN MAI GIAM GIA 30% HOM NAY',
  'HE THONG HOAT DONG BINH THUONG',
  'CHUC MOT NGAY TOT LANH',
];

const trangThai = {
  mode: 'custom',
  power: 1,
  text: 'XIN CHAO QUANG BAO LED 8X32',
  displayText: 'XIN CHAO QUANG BAO LED 8X32',
  effect: 'SL',
  speed: 55,
  brightness: 8,
  viTriKichBan: 0,
};
const thietBi = {
  online: false,
  mqttConnected: false,
  lastSeenAt: null,
  lastSensorAt: null,
  offlineReason: 'Chưa nhận tín hiệu từ ESP32-S3',
};
const camBien = { temp: null, hum: null, updatedAt: null };
let giaVang = {
  brand: 'SJC 9999',
  buy: 134000000,
  sell: 138000000,
  displayText: 'SJC 134.0/138.0TR',
  source: 'Dữ liệu dự phòng',
  stale: true,
  updatedAt: null,
};
let danhSachLichSu = [];
let lenhCuoiCung = null;

function chuyenChuKhongDau(chuoiVao, doDaiToiDa = 100) {
  if (chuoiVao === null || chuoiVao === undefined) return '';
  return String(chuoiVao)
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, doDaiToiDa);
}

function gioiHanSoNguyen(giaTri, nhoNhat, lonNhat, macDinh) {
  const so = Number(giaTri);
  return Number.isFinite(so) ? Math.max(nhoNhat, Math.min(lonNhat, Math.round(so))) : macDinh;
}

function chuyenMaHieuUngUno(hieuUng) {
  const ma = String(hieuUng || 'SL').toUpperCase();
  if (ma === 'PR') return 'ST';
  if (ma === 'BL') return 'FD';
  return ['SL', 'SR', 'ST', 'FD', 'WP', 'OP'].includes(ma) ? ma : 'SL';
}

function layGioVietNam() {
  return new Date().toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour12: false });
}

function chuanHoaBanGhiLichSu(banGhi, duPhong = {}) {
  const nguonHopLe = banGhi && typeof banGhi === 'object' ? banGhi : {};
  return {
    id: nguonHopLe.id ?? duPhong.id ?? duPhong.ts ?? Date.now(),
    time: nguonHopLe.time || duPhong.time || layGioVietNam(),
    source: nguonHopLe.source || duPhong.source || 'SYSTEM',
    mode: nguonHopLe.mode || duPhong.mode || trangThai.mode,
    power: nguonHopLe.power !== undefined ? nguonHopLe.power : (duPhong.power ?? trangThai.power),
    text: nguonHopLe.text ?? duPhong.text ?? trangThai.displayText,
    effect: nguonHopLe.effect || duPhong.effect || trangThai.effect,
    speed: nguonHopLe.speed ?? duPhong.speed ?? trangThai.speed,
    brightness: nguonHopLe.brightness ?? duPhong.brightness ?? trangThai.brightness,
    temp: nguonHopLe.temp !== undefined ? nguonHopLe.temp : (duPhong.temp ?? null),
    hum: nguonHopLe.hum !== undefined ? nguonHopLe.hum : (duPhong.hum ?? null),
    note: nguonHopLe.note ?? duPhong.note ?? '',
    ts: nguonHopLe.ts ?? duPhong.ts ?? Date.now(),
  };
}

async function luuThemLichSu(nguon, ghiChu) {
  const banGhi = {
    time: layGioVietNam(),
    source: nguon || 'WEB',
    mode: trangThai.mode,
    power: trangThai.power,
    text: trangThai.displayText,
    effect: trangThai.effect,
    speed: trangThai.speed,
    brightness: trangThai.brightness,
    temp: camBien.temp,
    hum: camBien.hum,
    note: ghiChu,
    ts: Date.now(),
  };
  let banGhiDaLuu = chuanHoaBanGhiLichSu(null, banGhi);
  try {
    const ketQuaSql = await luuLichSuLenhSql(banGhi);
    banGhiDaLuu = chuanHoaBanGhiLichSu(ketQuaSql, banGhi);
  } catch (loi) {
    console.error('Loi luu lich su Supabase:', loi.message);
  }
  danhSachLichSu = [banGhiDaLuu, ...danhSachLichSu.filter((item) => item && typeof item === 'object')].slice(0, SO_LICH_SU_HIEN_THI);
  return banGhiDaLuu;
}

function taoChuoiHienThi(cheDo = trangThai.mode, chuTuyChinh = trangThai.text) {
  if (cheDo === 'temp') {
    const nhietDo = Number(camBien.temp);
    return camBien.temp !== null && camBien.temp !== undefined && Number.isFinite(nhietDo)
      ? `${nhietDo.toFixed(1)} C`
      : 'CHO ND';
  }
  if (cheDo === 'hum') {
    const doAm = Number(camBien.hum);
    return camBien.hum !== null && camBien.hum !== undefined && Number.isFinite(doAm)
      ? `${doAm.toFixed(1)} %`
      : 'CHO DA';
  }
  if (cheDo === 'gold') return chuyenChuKhongDau(`GIA VANG ${giaVang.displayText}`, 100);
  return chuyenChuKhongDau(chuTuyChinh, 100) || 'XIN CHAO';
}

const ungDung = express();
ungDung.use(cors());
ungDung.use(express.json());
ungDung.use(express.static(path.join(__dirname, 'public')));

const mayChuHttp = http.createServer(ungDung);
const kenhSocket = new Server(mayChuHttp, { cors: { origin: '*' } });
const khachMqtt = mqtt.connect(DIA_CHI_MQTT, {
  clientId: `quangbao-srv-${Math.random().toString(16).slice(2, 10)}`,
  clean: true,
  reconnectPeriod: 5000,
});

function taoGoiLenhUno() {
  return {
    p: trangThai.power ? 1 : 0,
    t: chuyenChuKhongDau(trangThai.displayText, 100),
    e: chuyenMaHieuUngUno(trangThai.effect),
    s: gioiHanSoNguyen(trangThai.speed, 1, 100, 55),
    b: gioiHanSoNguyen(trangThai.brightness, 0, 15, 8),
  };
}

function guiLenhXuongEsp32() {
  const goiLenh = taoGoiLenhUno();
  lenhCuoiCung = goiLenh;
  if (khachMqtt.connected) khachMqtt.publish(CHU_DE_MQTT.lenh, JSON.stringify(goiLenh));
  return goiLenh;
}

function layTrangThaiDayDu() {
  return {
    mode: trangThai.mode,
    power: trangThai.power,
    text: trangThai.text,
    displayText: trangThai.displayText,
    effect: trangThai.effect,
    speed: trangThai.speed,
    brightness: trangThai.brightness,
    device: thietBi,
    sensor: camBien,
    gold: giaVang,
    logs: danhSachLichSu,
    lastCommand: lenhCuoiCung || taoGoiLenhUno(),
  };
}

function phatTrangThaiChoWeb() {
  kenhSocket.emit('state', layTrangThaiDayDu());
}

async function layGiaVangSjc(capNhatNeuDangHienThi = true) {
  for (const duongDan of DANH_SACH_NGUON_VANG) {
    try {
      const phanHoi = await fetch(duongDan, {
        signal: AbortSignal.timeout(7000),
        headers: { Accept: 'application/json', 'User-Agent': 'QuangBaoLED/1.0' },
      });
      if (!phanHoi.ok) throw new Error(`HTTP ${phanHoi.status}`);
      const duLieu = await phanHoi.json();
      if (duLieu?.success && Number(duLieu.buy) > 0 && Number(duLieu.sell) > 0) {
        const giaMua = Number(duLieu.buy);
        const giaBan = Number(duLieu.sell);
        const thuongHieu = duLieu.name || 'SJC 9999';
        const tenNgan = /DOJI/i.test(thuongHieu) ? 'DOJI' : 'SJC';
        giaVang = {
          brand: thuongHieu,
          buy: giaMua,
          sell: giaBan,
          displayText: `${tenNgan} ${(giaMua >= 1e6 ? giaMua / 1e6 : giaMua).toFixed(1)}/${(giaBan >= 1e6 ? giaBan / 1e6 : giaBan).toFixed(1)}TR`,
          source: `vang.today (${thuongHieu})`,
          stale: false,
          updatedAt: layGioVietNam(),
        };
        if (capNhatNeuDangHienThi && trangThai.mode === 'gold') {
          const chuoiMoi = taoChuoiHienThi('gold');
          if (chuoiMoi !== trangThai.displayText) {
            trangThai.displayText = chuoiMoi;
            guiLenhXuongEsp32();
            await luuThemLichSu('AUTO', `Cập nhật giá vàng (${giaVang.displayText})`);
          }
        }
        phatTrangThaiChoWeb();
        return { ok: true, gold: giaVang };
      }
    } catch { }
  }
  giaVang = {
    ...giaVang,
    stale: true,
    source: giaVang.source.includes('Dự phòng') ? giaVang.source : `${giaVang.source} (Dự phòng)`,
    updatedAt: giaVang.updatedAt || layGioVietNam(),
  };
  phatTrangThaiChoWeb();
  return { ok: false, gold: giaVang };
}

async function capNhatHienThi(duLieuVao = {}, nguon = 'WEB', ghiChu = '') {
  const cheDoVao = String(duLieuVao.mode || '').toLowerCase();
  const hieuUngVao = String(duLieuVao.effect || '').toUpperCase();
  trangThai.mode = CHE_DO_HOP_LE.includes(cheDoVao) ? cheDoVao : trangThai.mode;
  trangThai.power = duLieuVao.power !== undefined ? (Number(duLieuVao.power) ? 1 : 0) : trangThai.power;
  trangThai.text = duLieuVao.text !== undefined ? chuyenChuKhongDau(duLieuVao.text, 100) || 'XIN CHAO' : trangThai.text;
  trangThai.effect = HIEU_UNG_HOP_LE.includes(hieuUngVao) ? hieuUngVao : trangThai.effect;
  trangThai.speed = duLieuVao.speed !== undefined ? gioiHanSoNguyen(duLieuVao.speed, 1, 100, trangThai.speed) : trangThai.speed;
  trangThai.brightness = duLieuVao.brightness !== undefined ? gioiHanSoNguyen(duLieuVao.brightness, 0, 15, trangThai.brightness) : trangThai.brightness;
  trangThai.displayText = taoChuoiHienThi(trangThai.mode, trangThai.text);

  const command = guiLenhXuongEsp32();
  const log = await luuThemLichSu(
    nguon,
    ghiChu || (trangThai.power ? `Chế độ ${trangThai.mode} (${trangThai.effect}, S:${trangThai.speed}, B:${trangThai.brightness})` : 'Tắt màn hình LED')
  );
  phatTrangThaiChoWeb();
  return { command, log, state: layTrangThaiDayDu() };
}

khachMqtt.on('connect', () => {
  thietBi.mqttConnected = true;
  khachMqtt.subscribe([CHU_DE_MQTT.trangThai, CHU_DE_MQTT.camBien, CHU_DE_MQTT.nutBam]);
  kenhSocket.emit('device', thietBi);
});

khachMqtt.on('close', () => {
  thietBi.mqttConnected = false;
  kenhSocket.emit('device', thietBi);
});

khachMqtt.on('error', (loi) => {
  console.error('Loi MQTT:', loi.message);
});

khachMqtt.on('message', async (chuDe, boDem) => {
  let duLieu;
  try {
    duLieu = JSON.parse(boDem.toString('utf8').trim());
  } catch {
    return;
  }

  if (chuDe === CHU_DE_MQTT.trangThai) {
    const truocDoOnline = thietBi.online;
    if (duLieu.online === false) {
      thietBi.online = false;
      thietBi.offlineReason = 'ESP32 mất kết nối (LWT)';
      kenhSocket.emit('device', thietBi);
      phatTrangThaiChoWeb();
    } else if (duLieu.online === true) {
      thietBi.online = true;
      thietBi.lastSeenAt = Date.now();
      thietBi.offlineReason = null;
      if (!duLieu.ack && !duLieu.hb) guiLenhXuongEsp32();
      kenhSocket.emit('device', thietBi);
      if (!truocDoOnline || (!duLieu.ack && !duLieu.hb)) phatTrangThaiChoWeb();
    }
    return;
  }

  if (chuDe === CHU_DE_MQTT.camBien) {
    const nhietDo = Number(duLieu.temp);
    const doAm = Number(duLieu.hum);
    if (!Number.isFinite(nhietDo) || !Number.isFinite(doAm)) return;
    camBien.temp = Math.round(nhietDo * 10) / 10;
    camBien.hum = Math.round(doAm * 10) / 10;
    camBien.updatedAt = layGioVietNam();
    try {
      await luuMauCamBienSql({
        temp: camBien.temp,
        hum: camBien.hum,
        time: camBien.updatedAt,
        ts: Date.now(),
      });
    } catch (loi) {
      console.error('Loi luu cam bien Supabase:', loi.message);
    }
    thietBi.online = true;
    thietBi.lastSeenAt = Date.now();
    thietBi.lastSensorAt = Date.now();
    thietBi.offlineReason = null;
    kenhSocket.emit('sensor', camBien);
    kenhSocket.emit('device', thietBi);
    if (trangThai.mode === 'temp' || trangThai.mode === 'hum') {
      const chuoiMoi = taoChuoiHienThi(trangThai.mode);
      const daDoi = chuoiMoi !== trangThai.displayText;
      trangThai.displayText = chuoiMoi;
      guiLenhXuongEsp32();
      if (daDoi) await luuThemLichSu('AUTO', `DHT11 cập nhật ${trangThai.mode === 'temp' ? `${camBien.temp}°C` : `${camBien.hum}%`}`);
      phatTrangThaiChoWeb();
    }
    return;
  }

  if (chuDe === CHU_DE_MQTT.nutBam) {
    const hanhDong = String(duLieu.action || '').toUpperCase();
    thietBi.online = true;
    thietBi.lastSeenAt = Date.now();
    thietBi.offlineReason = null;
    if (hanhDong === 'TOGGLE_POWER') {
      const nguonMoi = duLieu.power !== undefined ? (Number(duLieu.power) ? 1 : 0) : (trangThai.power ? 0 : 1);
      await capNhatHienThi(
        { power: nguonMoi },
        'HARDWARE_BUTTON',
        nguonMoi ? 'Nút D5 -> Bật LED' : 'Nút D5 -> Tắt LED'
      );
    } else if (hanhDong === 'TOGGLE_MODE') {
      const cheDoKe = CHE_DO_HOP_LE[(CHE_DO_HOP_LE.indexOf(trangThai.mode) + 1) % CHE_DO_HOP_LE.length];
      await capNhatHienThi({ mode: cheDoKe, power: 1 }, 'HARDWARE_BUTTON', `Nút D6 -> chế độ ${cheDoKe}`);
    } else if (hanhDong === 'NEXT_SCENARIO') {
      trangThai.viTriKichBan = (trangThai.viTriKichBan + 1) % KICH_BAN_NHANH.length;
      await capNhatHienThi(
        { mode: 'custom', text: KICH_BAN_NHANH[trangThai.viTriKichBan], power: 1 },
        'HARDWARE_BUTTON',
        `Nút D6 (giữ) -> kịch bản #${trangThai.viTriKichBan + 1}`
      );
    }
  }
});

function kiemTraMatKetNoi() {
  if (!thietBi.online) return;
  const mocCuoi = Math.max(thietBi.lastSensorAt || 0, thietBi.lastSeenAt || 0);
  if (mocCuoi > 0 && Date.now() - mocCuoi > THOI_GIAN_MAT_KET_NOI_MS) {
    thietBi.online = false;
    thietBi.offlineReason = 'Quá 35 giây không nhận được tín hiệu từ ESP32-S3';
    kenhSocket.emit('device', thietBi);
    phatTrangThaiChoWeb();
  }
}

setInterval(kiemTraMatKetNoi, 5000);

ungDung.get('/api/health', (yeuCau, phanHoi) => {
  phanHoi.json({ ok: true, time: layGioVietNam(), mqttConnected: thietBi.mqttConnected, deviceOnline: thietBi.online, mode: trangThai.mode, power: trangThai.power });
});
ungDung.get('/api/state', (yeuCau, phanHoi) => phanHoi.json(layTrangThaiDayDu()));
ungDung.post('/api/display', async (yeuCau, phanHoi) => {
  try {
    const ketQua = await capNhatHienThi(yeuCau.body || {}, 'WEB');
    phanHoi.json({ ok: true, ...ketQua });
  } catch (loi) {
    console.error('Loi /api/display:', loi.message);
    phanHoi.status(500).json({ ok: false, error: 'Không thể cập nhật hiển thị' });
  }
});
ungDung.post('/api/gold/refresh', async (yeuCau, phanHoi) => phanHoi.json(await layGiaVangSjc(true)));
ungDung.get('/api/logs', async (yeuCau, phanHoi) => {
  try {
    const gioiHan = Math.max(1, Math.min(200, Number(yeuCau.query.limit) || SO_LICH_SU_HIEN_THI));
    const raw = await layDanhSachLichSuSql(gioiHan);
    const items = (Array.isArray(raw) ? raw : (raw?.items || []))
      .filter((item) => item && typeof item === 'object')
      .map((item) => chuanHoaBanGhiLichSu(item));
    phanHoi.json({ ok: true, items, total: items.length });
  } catch (loi) {
    console.error('Loi /api/logs:', loi.message);
    phanHoi.status(500).json({ ok: false, items: [], total: 0 });
  }
});
ungDung.get('/api/report', async (yeuCau, phanHoi) => {
  try {
    const hours = Number(yeuCau.query.hours) || 24;
    const baoCao = await layThongKeBaoCaoSql(hours);
    const sensors = Array.isArray(baoCao?.sensors) ? baoCao.sensors.filter((s) => s && typeof s === 'object') : [];
    const history = (Array.isArray(baoCao?.history) ? baoCao.history : [])
      .filter((h) => h && typeof h === 'object')
      .map((h) => chuanHoaBanGhiLichSu(h));

    const temps = sensors.map((s) => Number(s.temp)).filter(Number.isFinite);
    const hums = sensors.map((s) => Number(s.hum)).filter(Number.isFinite);
    const avg = (arr) => (arr.length ? Number((arr.reduce((a, b) => a + b, 0) / arr.length).toFixed(1)) : null);
    const thoiGianTao = layGioVietNam();
    const nhietDoTrungBinh = avg(temps);
    const nhietDoCaoNhat = temps.length ? Math.max(...temps) : null;
    const nhietDoThapNhat = temps.length ? Math.min(...temps) : null;
    const doAmTrungBinh = avg(hums);
    const doAmCaoNhat = hums.length ? Math.max(...hums) : null;
    const doAmThapNhat = hums.length ? Math.min(...hums) : null;
    const soLanVuot35Do = temps.filter((t) => t > NGUONG_CANH_BAO_NHIET_DO).length;

    const chart = sensors.slice(-SO_MAU_BIEU_DO).map((s) => ({
      time: s.time,
      temp: s.temp,
      hum: s.hum,
      ts: s.ts,
    }));
    const items = history.slice(0, SO_LICH_SU_HIEN_THI);

    phanHoi.json({
      ok: true,
      thoiGianTao,
      generatedAt: thoiGianTao,
      threshold: NGUONG_CANH_BAO_NHIET_DO,
      tongSoLenh: history.length,
      tongSoMauCamBien: sensors.length,
      thongKeCamBien: {
        nhietDoTrungBinh,
        nhietDoCaoNhat,
        nhietDoThapNhat,
        doAmTrungBinh,
        doAmCaoNhat,
        doAmThapNhat,
        soLanVuot35Do,
      },
      mauGanNhat: chart,
      lichSuLenh: items,
      summary: {
        sensorCount: sensors.length,
        avgTemp: nhietDoTrungBinh,
        maxTemp: nhietDoCaoNhat,
        minTemp: nhietDoThapNhat,
        avgHum: doAmTrungBinh,
        maxHum: doAmCaoNhat,
        minHum: doAmThapNhat,
        alertCount: soLanVuot35Do,
        commandCount: history.length,
      },
      chart,
      items,
      total: items.length,
    });
  } catch (loi) {
    console.error('Loi /api/report:', loi.message);
    phanHoi.status(500).json({ ok: false, items: [], total: 0 });
  }
});
ungDung.get('*', (yeuCau, phanHoi, tiepTheo) => {
  if (yeuCau.path.startsWith('/api') || yeuCau.path.startsWith('/socket.io')) return tiepTheo();
  phanHoi.sendFile(path.join(__dirname, 'public', 'index.html'));
});

kenhSocket.on('connection', (ketNoi) => ketNoi.emit('state', layTrangThaiDayDu()));

async function khoiDongMayChu() {
  await khoiTaoCoSoDuLieu();
  try {
    const lichSuBanDau = await layDanhSachLichSuSql(SO_LICH_SU_LAY_SQL);
    const mangLichSu = Array.isArray(lichSuBanDau) ? lichSuBanDau : (lichSuBanDau?.items || []);
    danhSachLichSu = mangLichSu
      .filter((item) => item && typeof item === 'object')
      .map((item) => chuanHoaBanGhiLichSu(item))
      .slice(0, SO_LICH_SU_HIEN_THI);
  } catch (loi) {
    console.error('Loi tai lich su ban dau:', loi.message);
    danhSachLichSu = [];
  }
  trangThai.displayText = taoChuoiHienThi(trangThai.mode, trangThai.text);
  mayChuHttp.listen(CONG_CHAY, DIA_CHI_LANG_NGHE, () => {
    console.log(`Server chay tai http://localhost:${CONG_CHAY} | MQTT: ${TIEN_TO_TOPIC}`);
    layGiaVangSjc(true);
    setInterval(() => layGiaVangSjc(true), CHU_KY_GIA_VANG_MS);
  });
}

khoiDongMayChu().catch((loi) => {
  console.error('Loi khoi dong may chu:', loi);
  process.exit(1);
});