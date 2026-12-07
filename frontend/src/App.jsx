import React, { useCallback, useEffect, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import {
  Wifi,
  WifiOff,
  Thermometer,
  Droplets,
  Coins,
  Cpu,
  Power,
  Send,
  RefreshCw,
  Type,
  AlertTriangle,
  History,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import LedMatrixSimulator from './components/LedMatrixSimulator';
import {
  EFFECTS,
  MODE_OPTIONS,
  MODE_LABELS,
  SOURCE_LABELS,
  toAsciiUpper,
  formatTimeVN,
  apiRequest,
} from './utils/format';

const MODE_ICONS = {
  custom: Type,
  temp: Thermometer,
  hum: Droplets,
  gold: Coins,
};

export default function App() {
  const [state, setState] = useState(null);
  const [wsConnected, setWsConnected] = useState(false);

  // Trang thai form dieu khien tren 1 man hinh
  const [mode, setMode] = useState('custom');
  const [text, setText] = useState('XIN CHAO QUANG BAO LED 8X32');
  const [effect, setEffect] = useState('SL');
  const [speed, setSpeed] = useState(55);
  const [brightness, setBrightness] = useState(8);
  const [power, setPower] = useState(1);

  const [busy, setBusy] = useState(false);
  const [refreshingGold, setRefreshingGold] = useState(false);

  // Bang lich su gon
  const [logsData, setLogsData] = useState({ items: [], total: 0, page: 1, totalPages: 1 });
  const [sourceFilter, setSourceFilter] = useState('');
  const [logPage, setLogPage] = useState(1);

  const [toast, setToast] = useState(null);
  const toastTimerRef = useRef(null);

  const showToast = useCallback((message, type = 'info') => {
    setToast({ message, type });
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToast(null), 3500);
  }, []);

  const syncFormFromState = useCallback((st) => {
    if (!st) return;
    setMode(st.mode || 'custom');
    if (st.text !== undefined) setText(st.text);
    setEffect(['SL', 'SR', 'PR', 'BL'].includes(st.effect) ? st.effect : st.effect === 'ST' ? 'PR' : st.effect === 'FD' ? 'BL' : 'SL');
    if (st.speed !== undefined) setSpeed(Number(st.speed));
    if (st.brightness !== undefined) setBrightness(Number(st.brightness));
    if (st.power !== undefined) setPower(st.power ? 1 : 0);
  }, []);

  const fetchLogs = useCallback(async (page = 1, source = '') => {
    try {
      const qs = new URLSearchParams({ page: String(page), limit: '8' });
      if (source) qs.set('source', source);
      const data = await apiRequest(`/api/logs?${qs.toString()}`);
      setLogsData(data);
    } catch (err) {
      console.error('Loi tai lich su:', err);
    }
  }, []);

  useEffect(() => {
    apiRequest('/api/state')
      .then((data) => {
        setState(data);
        syncFormFromState(data);
      })
      .catch((err) => showToast(`Không kết nối được Backend: ${err.message}`, 'error'));

    // Ket noi Socket.io cung domain (khong can VITE_API_URL)
    const socket = io();

    socket.on('connect', () => setWsConnected(true));
    socket.on('disconnect', () => setWsConnected(false));

    socket.on('state', (fullState) => {
      setState(fullState);
      syncFormFromState(fullState);
    });

    socket.on('sensor', (sensor) => {
      setState((prev) => (prev ? { ...prev, sensor } : prev));
    });

    socket.on('device', (device) => {
      setState((prev) => (prev ? { ...prev, device } : prev));
    });

    socket.on('log', () => {
      fetchLogs(1, sourceFilter);
      setLogPage(1);
    });

    return () => {
      socket.disconnect();
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, [syncFormFromState, showToast]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    fetchLogs(logPage, sourceFilter);
  }, [logPage, sourceFilter, fetchLogs]);

  const sendDisplayCommand = async (override = {}, successMsg = 'Đã gửi lệnh xuống bảng LED 8×32') => {
    setBusy(true);
    try {
      const payload = {
        mode,
        text,
        effect,
        speed: Number(speed),
        brightness: Number(brightness),
        power: Number(power),
        ...override,
      };
      await apiRequest('/api/display', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      showToast(successMsg, 'success');
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleSelectMode = async (nextMode) => {
    setMode(nextMode);
    setPower(1);
    const label = MODE_OPTIONS.find((m) => m.code === nextMode)?.label || nextMode;
    await sendDisplayCommand(
      { mode: nextMode, power: 1 },
      `Đã chuyển nguồn hiển thị sang: ${label}`
    );
  };

  const handleTogglePower = async () => {
    const nextPower = power ? 0 : 1;
    setPower(nextPower);
    await sendDisplayCommand(
      { power: nextPower },
      nextPower ? 'Đã bật màn hình LED' : 'Đã tắt màn hình LED'
    );
  };

  const handleSubmitForm = async (e) => {
    e.preventDefault();
    await sendDisplayCommand({ mode, text, effect, speed, brightness, power });
  };

  const handleRefreshGold = async () => {
    setRefreshingGold(true);
    try {
      const res = await apiRequest('/api/gold/refresh', { method: 'POST' });
      if (res.ok) {
        showToast(`Đã cập nhật giá vàng: ${res.gold.displayText}`, 'success');
      } else {
        showToast('Đang dùng dữ liệu giá vàng dự phòng (stale)', 'warning');
      }
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setRefreshingGold(false);
    }
  };

  const deviceOnline = Boolean(state?.device?.online);
  const sensor = state?.sensor || {};
  const gold = state?.gold || {};
  const previewAscii = toAsciiUpper(text, 100);
  const cmdJson = state?.lastCommand ? JSON.stringify(state.lastCommand) : '';

  return (
    <div className="app-shell">
      {/* Header gon */}
      <header className="top-header">
        <div className="brand-block">
          <div className="brand-icon">
            <Cpu size={22} />
          </div>
          <div>
            <h1>Ma trận đèn quang báo LED 8×32</h1>
            <p>Arduino Uno · MAX7219 · DHT11 · ESP32-S3 · MQTT HiveMQ Realtime</p>
          </div>
        </div>

        <div className="header-right">
          <span className={`ws-chip ${wsConnected ? 'ws-ok' : 'ws-err'}`}>
            <span className="dot" />
            {wsConnected ? 'Realtime OK' : 'Mất kết nối WS'}
          </span>
        </div>
      </header>

      {/* Hang 4 the trang thai */}
      <section className="status-strip">
        <div className={`status-item ${deviceOnline ? 'status-online' : 'status-offline'}`}>
          <div className="status-icon">{deviceOnline ? <Wifi size={20} /> : <WifiOff size={20} />}</div>
          <div>
            <span className="status-label">Trạng thái mạch</span>
            <strong className="status-value">{deviceOnline ? 'Online' : 'Offline'}</strong>
            <span className="status-sub">
              {deviceOnline ? 'Đã đồng bộ qua MQTT' : state?.device?.offlineReason || 'Chờ ESP32-S3'}
            </span>
          </div>
        </div>

        <div className="status-item">
          <div className="status-icon icon-orange">
            <Thermometer size={20} />
          </div>
          <div>
            <span className="status-label">Nhiệt độ (DHT11)</span>
            <strong className="status-value">
              {sensor.temp !== null && sensor.temp !== undefined ? `${sensor.temp.toFixed(1)} °C` : '-- °C'}
            </strong>
            <span className="status-sub">
              {sensor.updatedAt ? `Lúc ${formatTimeVN(sensor.updatedAt)}` : 'Chờ cảm biến'}
            </span>
          </div>
        </div>

        <div className="status-item">
          <div className="status-icon icon-blue">
            <Droplets size={20} />
          </div>
          <div>
            <span className="status-label">Độ ẩm (DHT11)</span>
            <strong className="status-value">
              {sensor.hum !== null && sensor.hum !== undefined ? `${sensor.hum.toFixed(1)} %` : '-- %'}
            </strong>
            <span className="status-sub">
              {mode === 'temp' || mode === 'hum' ? 'Tự động gửi ESP32 khi thay đổi' : 'Cập nhật mỗi 5 giây'}
            </span>
          </div>
        </div>

        <div className="status-item">
          <div className="status-icon icon-gold">
            <Coins size={20} />
          </div>
          <div style={{ flex: 1 }}>
            <div className="status-label-row">
              <span className="status-label">
                Giá vàng {gold.brand || 'SJC'}
                {gold.stale && (
                  <span className="stale-badge" title="Dữ liệu dự phòng">
                    <AlertTriangle size={11} /> Dự phòng
                  </span>
                )}
              </span>
              <button
                type="button"
                className="icon-btn"
                onClick={handleRefreshGold}
                disabled={refreshingGold}
                title="Cập nhật giá vàng ngay"
              >
                <RefreshCw size={14} className={refreshingGold ? 'spin' : ''} />
              </button>
            </div>
            <strong className="status-value">{gold.displayText || '--'}</strong>
            <span className="status-sub">
              {gold.updatedAt ? `Cập nhật ${formatTimeVN(gold.updatedAt)}` : 'Đang lấy dữ liệu'}
            </span>
          </div>
        </div>
      </section>

      {/* Khung mo phong LED 8x32 */}
      <section className="simulator-section">
        <LedMatrixSimulator
          power={state?.power ?? power}
          text={state?.displayText || 'CHO KET NOI...'}
          effect={state?.effect || effect}
          speed={state?.speed ?? speed}
          brightness={state?.brightness ?? brightness}
          commandJson={cmdJson}
        />
      </section>

      {/* Bang dieu khien gon trong 1 man hinh */}
      <section className="card control-card">
        <div className="card-header">
          <div>
            <h2>Điều khiển hiển thị LED 8×32</h2>
            <p className="subtitle">
              Chọn 1 trong 4 nguồn hiển thị hoặc nhập văn bản rồi nhấn Gửi lệnh; khi chọn Nhiệt độ/Độ ẩm, hệ thống tự đẩy xuống ESP32 mỗi khi DHT11 cập nhật
            </p>
          </div>
          <button
            type="button"
            className={`btn ${power ? 'btn-danger-outline' : 'btn-success'}`}
            onClick={handleTogglePower}
            disabled={busy}
          >
            <Power size={16} />
            {power ? 'Tắt LED' : 'Bật LED'}
          </button>
        </div>

        {/* Menu 4 nut chon nguon hien thi */}
        <div className="mode-grid" role="group" aria-label="Chọn nguồn hiển thị">
          {MODE_OPTIONS.map((opt) => {
            const Icon = MODE_ICONS[opt.code] || Type;
            const active = mode === opt.code;
            return (
              <button
                key={opt.code}
                type="button"
                className={`mode-card-btn ${active ? 'mode-card-active' : ''}`}
                onClick={() => handleSelectMode(opt.code)}
                disabled={busy}
              >
                <Icon size={18} />
                <span>{opt.label}</span>
              </button>
            );
          })}
        </div>

        <form onSubmit={handleSubmitForm} className="control-form">
          {/* O nhap van ban */}
          <div className="form-group">
            <label htmlFor="led-text-input">
              Văn bản tự nhập {mode !== 'custom' && <span className="hint-inline">(sẽ áp dụng khi ở chế độ Văn bản tự nhập)</span>}
            </label>
            <div className="text-send-row">
              <input
                id="led-text-input"
                type="text"
                value={text}
                onChange={(e) => {
                  setText(e.target.value);
                  if (mode !== 'custom') setMode('custom');
                }}
                placeholder="Nhập chữ tiếng Việt hoặc ASCII (tối đa 100 ký tự)..."
                maxLength={120}
              />
              <button type="submit" className="btn btn-primary" disabled={busy}>
                <Send size={16} />
                Gửi lệnh
              </button>
            </div>
            <div className="ascii-preview-inline">
              <span>Bản gửi LED ({previewAscii.length}/100):</span>
              <code>{previewAscii || 'XIN CHAO'}</code>
            </div>
          </div>

          {/* Hieu ung + Toc do + Do sang */}
          <div className="form-row-3">
            <div className="form-group">
              <label htmlFor="led-effect">Hiệu ứng</label>
              <select
                id="led-effect"
                value={effect}
                onChange={(e) => setEffect(e.target.value)}
              >
                {EFFECTS.map((ef) => (
                  <option key={ef.code} value={ef.code}>
                    {ef.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="form-group">
              <label htmlFor="led-speed">
                Tốc độ: <strong>{speed}</strong> (1–100)
              </label>
              <input
                id="led-speed"
                type="range"
                min={1}
                max={100}
                value={speed}
                onChange={(e) => setSpeed(Number(e.target.value))}
              />
            </div>

            <div className="form-group">
              <label htmlFor="led-brightness">
                Độ sáng: <strong>{brightness}</strong> (0–15)
              </label>
              <input
                id="led-brightness"
                type="range"
                min={0}
                max={15}
                value={brightness}
                onChange={(e) => setBrightness(Number(e.target.value))}
              />
            </div>
          </div>
        </form>
      </section>

      {/* Bang lich su gon ben duoi */}
      <section className="card">
        <div className="card-header">
          <div>
            <h2>
              <History size={18} className="inline-icon" /> Lịch sử hoạt động gần đây
            </h2>
            <p className="subtitle">Tổng cộng {logsData.total || 0} lượt cập nhật hiển thị</p>
          </div>
          <div className="history-tools">
            <select
              value={sourceFilter}
              onChange={(e) => {
                setSourceFilter(e.target.value);
                setLogPage(1);
              }}
              aria-label="Lọc theo nguồn"
            >
              <option value="">Tất cả nguồn</option>
              <option value="WEB">Web</option>
              <option value="AUTO">Tự động (Cảm biến/Vàng)</option>
              <option value="HARDWARE_BUTTON">Nút cứng</option>
            </select>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => fetchLogs(logPage, sourceFilter)}
            >
              <RefreshCw size={14} /> Làm mới
            </button>
          </div>
        </div>

        <div className="table-wrap">
          <table className="logs-table">
            <thead>
              <tr>
                <th>#</th>
                <th>Thời gian</th>
                <th>Nguồn</th>
                <th>Chế độ</th>
                <th>Nội dung hiển thị</th>
                <th>Hiệu ứng / S / B</th>
                <th>Cảm biến</th>
              </tr>
            </thead>
            <tbody>
              {logsData.items.length === 0 ? (
                <tr>
                  <td colSpan={7} className="empty-cell">
                    Chưa có lịch sử hoạt động.
                  </td>
                </tr>
              ) : (
                logsData.items.map((row) => (
                  <tr key={row.id}>
                    <td>{row.id}</td>
                    <td className="nowrap">{formatTimeVN(row.timestamp)}</td>
                    <td>
                      <span className={`badge badge-src-${String(row.source || '').toLowerCase()}`}>
                        {SOURCE_LABELS[row.source] || row.source}
                      </span>
                    </td>
                    <td>
                      <span className="badge badge-manual">
                        {MODE_LABELS[row.mode] || row.mode}
                      </span>
                    </td>
                    <td className="log-text-cell">
                      <code>{row.power ? row.display_text : '(TẮT LED)'}</code>
                    </td>
                    <td className="nowrap">
                      {row.effect} / {row.speed} / {row.brightness}
                    </td>
                    <td className="nowrap">
                      {row.temp !== null && row.temp !== undefined ? `${row.temp}°C · ${row.hum}%` : '--'}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="pagination-bar">
          <span className="pagination-info">
            Trang <strong>{logsData.page}</strong> / <strong>{logsData.totalPages}</strong>
          </span>
          <div className="pagination-controls">
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={logsData.page <= 1}
              onClick={() => setLogPage((p) => Math.max(1, p - 1))}
            >
              <ChevronLeft size={15} /> Trước
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={logsData.page >= logsData.totalPages}
              onClick={() => setLogPage((p) => Math.min(logsData.totalPages, p + 1))}
            >
              Sau <ChevronRight size={15} />
            </button>
          </div>
        </div>
      </section>

      {toast && <div className={`toast toast-${toast.type}`}>{toast.message}</div>}
    </div>
  );
}
