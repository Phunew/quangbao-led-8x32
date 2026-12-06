import React, { useEffect, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import {
  Wifi,
  WifiOff,
  Thermometer,
  Droplets,
  Coins,
  Sliders,
  Sparkles,
  BarChart3,
  AlertTriangle,
  Cpu,
} from 'lucide-react';
import LedMatrixSimulator from './components/LedMatrixSimulator';
import ManualControlPanel from './components/ManualControlPanel';
import AutoConfigPanel from './components/AutoConfigPanel';
import DashboardPanel from './components/DashboardPanel';
import { API_BASE_URL, apiRequest, formatTimeVN } from './utils/format';

export default function App() {
  const [state, setState] = useState(null);
  const [wsConnected, setWsConnected] = useState(false);
  const [activeTab, setActiveTab] = useState('manual');
  const [latestLog, setLatestLog] = useState(null);
  const [toast, setToast] = useState(null);
  const [switchingMode, setSwitchingMode] = useState(false);
  const toastTimerRef = useRef(null);

  const showToast = (message, type = 'info') => {
    setToast({ message, type });
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToast(null), 4000);
  };

  useEffect(() => {
    // Nap trang thai ban dau qua HTTP
    apiRequest('/api/state')
      .then((data) => setState(data))
      .catch((err) => showToast(`Không kết nối được Backend: ${err.message}`, 'error'));

    // Ket noi WebSocket realtime: dung VITE_API_URL khi deploy (Vercel -> Render) hoac proxy local khi de trong
    const socket = API_BASE_URL
      ? io(API_BASE_URL, {
          path: '/socket.io',
          transports: ['websocket', 'polling'],
        })
      : io({ path: '/socket.io' });

    socket.on('connect', () => setWsConnected(true));
    socket.on('disconnect', () => setWsConnected(false));

    socket.on('state', (fullState) => {
      setState(fullState);
    });

    socket.on('sensor', (sensor) => {
      setState((prev) => (prev ? { ...prev, sensor } : prev));
    });

    socket.on('device', (device) => {
      setState((prev) => (prev ? { ...prev, device } : prev));
    });

    socket.on('log', (logEntry) => {
      setLatestLog(logEntry);
    });

    return () => {
      socket.disconnect();
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  const handleModeSwitch = async (targetMode) => {
    if (!state || state.mode === targetMode) return;
    setSwitchingMode(true);
    try {
      await apiRequest('/api/mode', {
        method: 'POST',
        body: JSON.stringify({ mode: targetMode }),
      });
      showToast(
        targetMode === 'AUTO' ? 'Đã chuyển sang chế độ Tự động (Auto)' : 'Đã chuyển sang chế độ Thủ công (Manual)',
        'success'
      );
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setSwitchingMode(false);
    }
  };

  const deviceOnline = Boolean(state?.device?.online);
  const sensor = state?.sensor || {};
  const gold = state?.gold || {};
  const cmdJson = state?.lastCommand ? JSON.stringify(state.lastCommand) : '';

  return (
    <div className="app-shell">
      {/* Header */}
      <header className="top-header">
        <div className="brand-block">
          <div className="brand-icon">
            <Cpu size={22} />
          </div>
          <div>
            <h1>Hệ thống hiển thị ma trận đèn quang báo 8×32</h1>
            <p>Arduino Uno · MAX7219 4-in-1 · DHT11 · ESP32-S3 Gateway · MQTT Realtime</p>
          </div>
        </div>

        <div className="header-right">
          <div className="mode-switcher" role="group" aria-label="Chuyển chế độ hoạt động">
            <button
              type="button"
              className={`mode-btn ${state?.mode === 'MANUAL' ? 'active' : ''}`}
              onClick={() => handleModeSwitch('MANUAL')}
              disabled={switchingMode}
            >
              Manual
            </button>
            <button
              type="button"
              className={`mode-btn ${state?.mode === 'AUTO' ? 'active' : ''}`}
              onClick={() => handleModeSwitch('AUTO')}
              disabled={switchingMode}
            >
              Auto
            </button>
          </div>

          <span className={`ws-chip ${wsConnected ? 'ws-ok' : 'ws-err'}`}>
            <span className="dot" />
            {wsConnected ? 'Realtime OK' : 'Mất WebSocket'}
          </span>
        </div>
      </header>

      {/* Thanh trang thai realtime */}
      <section className="status-strip">
        <div className={`status-item ${deviceOnline ? 'status-online' : 'status-offline'}`}>
          <div className="status-icon">{deviceOnline ? <Wifi size={20} /> : <WifiOff size={20} />}</div>
          <div>
            <span className="status-label">Trạng thái mạch LED</span>
            <strong className="status-value">{deviceOnline ? 'Trực tuyến (Online)' : 'Ngoại tuyến (Offline)'}</strong>
            <span className="status-sub">
              {deviceOnline
                ? 'Đã đồng bộ qua MQTT'
                : state?.device?.offlineReason || 'Chưa nhận tín hiệu thiết bị'}
            </span>
          </div>
        </div>

        <div className="status-item">
          <div className="status-icon icon-orange">
            <Thermometer size={20} />
          </div>
          <div>
            <span className="status-label">Nhiệt độ môi trường</span>
            <strong className="status-value">
              {sensor.temp !== null && sensor.temp !== undefined ? `${sensor.temp.toFixed(1)} °C` : '-- °C'}
            </strong>
            <span className="status-sub">
              Ngưỡng cảnh báo: {state?.autoConfig?.tempThreshold ?? 35}°C
            </span>
          </div>
        </div>

        <div className="status-item">
          <div className="status-icon icon-blue">
            <Droplets size={20} />
          </div>
          <div>
            <span className="status-label">Độ ẩm không khí</span>
            <strong className="status-value">
              {sensor.hum !== null && sensor.hum !== undefined ? `${sensor.hum.toFixed(1)} %` : '-- %'}
            </strong>
            <span className="status-sub">
              {sensor.updatedAt ? `Đọc lúc ${formatTimeVN(sensor.updatedAt)}` : 'Chờ dữ liệu DHT11'}
            </span>
          </div>
        </div>

        <div className="status-item">
          <div className="status-icon icon-gold">
            <Coins size={20} />
          </div>
          <div>
            <span className="status-label">
              Giá vàng {gold.brand || 'SJC'}
              {gold.stale && (
                <span className="stale-badge" title="Đang dùng dữ liệu dự phòng">
                  <AlertTriangle size={11} /> Dự phòng
                </span>
              )}
            </span>
            <strong className="status-value">{gold.displayText || '--'}</strong>
            <span className="status-sub">
              {gold.updatedAt ? `Cập nhật ${formatTimeVN(gold.updatedAt)}` : 'Chưa cập nhật'}
            </span>
          </div>
        </div>
      </section>

      {/* Khung mo phong LED 8x32 */}
      <section className="simulator-section">
        <LedMatrixSimulator
          power={state?.power ?? 1}
          text={state?.displayText || 'CHO KET NOI...'}
          effect={state?.effect || 'SL'}
          speed={state?.speed ?? 50}
          brightness={state?.brightness ?? 8}
          commandJson={cmdJson}
        />
      </section>

      {/* Dieu huong 3 khu vuc chuc nang */}
      <nav className="tabs-nav">
        <button
          type="button"
          className={`tab-btn ${activeTab === 'manual' ? 'tab-active' : ''}`}
          onClick={() => setActiveTab('manual')}
        >
          <Sliders size={16} /> Điều khiển Manual &amp; Kịch bản
        </button>
        <button
          type="button"
          className={`tab-btn ${activeTab === 'auto' ? 'tab-active' : ''}`}
          onClick={() => setActiveTab('auto')}
        >
          <Sparkles size={16} /> Cấu hình Tự động (Auto)
        </button>
        <button
          type="button"
          className={`tab-btn ${activeTab === 'dashboard' ? 'tab-active' : ''}`}
          onClick={() => setActiveTab('dashboard')}
        >
          <BarChart3 size={16} /> Thống kê &amp; Lịch sử hoạt động
        </button>
      </nav>

      {/* Noi dung tab */}
      <main className="main-content">
        {activeTab === 'manual' && <ManualControlPanel state={state} onNotify={showToast} />}
        {activeTab === 'auto' && <AutoConfigPanel state={state} onNotify={showToast} />}
        {activeTab === 'dashboard' && <DashboardPanel latestLog={latestLog} />}
      </main>

      {toast && <div className={`toast toast-${toast.type}`}>{toast.message}</div>}
    </div>
  );
}
