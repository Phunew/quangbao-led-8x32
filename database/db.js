const { createClient } = require('@supabase/supabase-js');

const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_KEY = process.env.SUPABASE_KEY;

let supabase = null;

function getClient() {
  if (!SUPABASE_URL || !SUPABASE_KEY) {
    throw new Error('Thieu bien moi truong SUPABASE_URL hoac SUPABASE_KEY');
  }
  if (!supabase) {
    supabase = createClient(SUPABASE_URL, SUPABASE_KEY, {
      auth: { persistSession: false }
    });
  }
  return supabase;
}

async function khoiTaoCoSoDuLieu() {
  const client = getClient();
  const { error } = await client.from('cam_bien').select('id').limit(1);
  if (error) {
    throw new Error(`Loi ket noi bang cam_bien tren Supabase: ${error.message}`);
  }
}

async function luuMauCamBienSql(sample) {
  const client = getClient();
  const row = {
    temp: Number(sample.temp),
    hum: Number(sample.hum),
    time: String(sample.time || ''),
    ts: Number(sample.ts || Date.now())
  };
  const { error } = await client.from('cam_bien').insert(row);
  if (error) {
    throw new Error(`Loi ghi cam_bien: ${error.message}`);
  }
}

async function luuLichSuLenhSql(entry) {
  const client = getClient();
  const row = {
    time: String(entry.time || ''),
    source: String(entry.source || 'WEB'),
    mode: String(entry.mode || 'custom'),
    power: Number(entry.power ? 1 : 0),
    text: String(entry.text || ''),
    effect: String(entry.effect || 'SL'),
    speed: Number(entry.speed ?? 55),
    brightness: Number(entry.brightness ?? 8),
    temp: entry.temp === null || entry.temp === undefined ? null : Number(entry.temp),
    hum: entry.hum === null || entry.hum === undefined ? null : Number(entry.hum),
    note: entry.note ? String(entry.note) : null,
    ts: Number(entry.ts || Date.now())
  };
  const { data, error } = await client.from('lich_su_lenh').insert(row).select().maybeSingle();
  if (error) {
    const { error: insertErr } = await client.from('lich_su_lenh').insert(row);
    if (insertErr) {
      throw new Error(`Loi ghi lich_su_lenh: ${insertErr.message}`);
    }
    return { id: row.ts, ...row };
  }
  return data || { id: row.ts, ...row };
}

async function layDanhSachLichSuSql(limit = 50) {
  const client = getClient();
  const safeLimit = Math.max(1, Math.min(Number(limit) || 50, 500));
  const { data, error } = await client
    .from('lich_su_lenh')
    .select('*')
    .order('ts', { ascending: false })
    .limit(safeLimit);
  if (error) {
    throw new Error(`Loi doc lich_su_lenh: ${error.message}`);
  }
  return data || [];
}

async function layThongKeBaoCaoSql(hours = 24) {
  const client = getClient();
  const safeHours = Math.max(1, Math.min(Number(hours) || 24, 720));
  const sinceTs = Date.now() - safeHours * 3600 * 1000;

  const [sensorRes, historyRes] = await Promise.all([
    client.from('cam_bien').select('*').gte('ts', sinceTs).order('ts', { ascending: true }),
    client.from('lich_su_lenh').select('*').gte('ts', sinceTs).order('ts', { ascending: false })
  ]);

  if (sensorRes.error) {
    throw new Error(`Loi thong ke cam_bien: ${sensorRes.error.message}`);
  }
  if (historyRes.error) {
    throw new Error(`Loi thong ke lich_su_lenh: ${historyRes.error.message}`);
  }

  return {
    sensors: sensorRes.data || [],
    history: historyRes.data || []
  };
}

module.exports = {
  khoiTaoCoSoDuLieu,
  luuMauCamBienSql,
  luuLichSuLenhSql,
  layDanhSachLichSuSql,
  layThongKeBaoCaoSql
};