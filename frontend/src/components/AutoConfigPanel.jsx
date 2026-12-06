import React, { useEffect, useState } from 'react';
import { RefreshCw, Save, AlertTriangle, CheckCircle2, Clock } from 'lucide-react';
import { EFFECTS, formatTimeVN, formatVnd, apiRequest } from '../utils/format';

const SLOT_LABELS = [
  { key: 'morning', label: 'Buổi sáng' },
  { key: 'noon', label: 'Buổi trưa' },
  { key: 'afternoon', label: 'Buổi chiều' },
  { key: 'evening', label: 'Buổi tối' },
];

export default function AutoConfigPanel({ state, onNotify }) {
  const [config, setConfig] = useState(state?.autoConfig || null);
  const [saving, setSaving] = useState(false);
  const [refreshingGold, setRefreshingGold] = useState(false);

  useEffect(() => {
    if (state?.autoConfig) {
      setConfig(state.autoConfig);
    }
  }, [state?.autoConfig]);

  if (!config) {
    return <div className="card">Đang tải cấu hình chế độ Tự động...</div>;
  }

  const updateGreeting = (slot, field, value) => {
    setConfig((prev) => ({
      ...prev,
      greetings: {
        ...prev.greetings,
        [slot]: {
          ...prev.greetings[slot],
          [field]: value,
        },
      },
    }));
  };

  const handleSave = async (activate = false) => {
    setSaving(true);
    try {
      await apiRequest('/api/auto-config', {
        method: 'POST',
        body: JSON.stringify({ ...config, activate }),
      });
      onNotify?.(
        activate ? 'Đã lưu cấu hình và kích hoạt chế độ Auto' : 'Đã lưu cấu hình chế độ Auto',
        'success'
      );
    } catch (err) {
      onNotify?.(err.message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleRefreshGold = async () => {
    setRefreshingGold(true);
    try {
      const res = await apiRequest('/api/gold/refresh', { method: 'POST' });
      if (res.ok) {
        onNotify?.(`Đã cập nhật giá vàng: ${res.gold.displayText} (${res.gold.source})`, 'success');
      } else {
        onNotify?.('Không thể kết nối nguồn giá vàng trực tuyến — đang dùng dữ liệu dự phòng', 'warning');
      }
    } catch (err) {
      onNotify?.(err.message, 'error');
    } finally {
      setRefreshingGold(false);
    }
  };

  const gold = state?.gold;
  const preview = state?.autoPreview;

  return (
    <div className="auto-layout">
      {/* Hang tren: Xem truoc + Gia vang */}
      <div className="panel-grid-2">
        <div className="card">
          <div className="card-header">
            <div>
              <h2>
                <Clock size={18} className="inline-icon" /> Thành phần hiển thị Tự động
              </h2>
              <p className="subtitle">Hệ thống tự động kiểm tra mỗi phút (giờ HH:MM theo múi giờ Việt Nam)</p>
            </div>
          </div>

          <div className="toggle-grid">
            <label className="checkbox-card">
              <input
                type="checkbox"
                checked={Boolean(config.showGreeting)}
                onChange={(e) => setConfig({ ...config, showGreeting: e.target.checked })}
              />
              <div>
                <strong>Lời chào theo khung giờ</strong>
                <span>Tự chọn theo 4 khung Sáng/Trưa/Chiều/Tối</span>
              </div>
            </label>

            <label className="checkbox-card">
              <input
                type="checkbox"
                checked={Boolean(config.showTime)}
                onChange={(e) => setConfig({ ...config, showTime: e.target.checked })}
              />
              <div>
                <strong>Đồng hồ (HH:MM)</strong>
                <span>Hiển thị giờ và phút, không hiển thị giây</span>
              </div>
            </label>

            <label className="checkbox-card">
              <input
                type="checkbox"
                checked={Boolean(config.showEnv)}
                onChange={(e) => setConfig({ ...config, showEnv: e.target.checked })}
              />
              <div>
                <strong>Nhiệt độ &amp; Độ ẩm (DHT11)</strong>
                <span>Cập nhật trực tiếp từ cảm biến trên mạch</span>
              </div>
            </label>

            <label className="checkbox-card">
              <input
                type="checkbox"
                checked={Boolean(config.showGold)}
                onChange={(e) => setConfig({ ...config, showGold: e.target.checked })}
              />
              <div>
                <strong>Giá vàng SJC / DOJI</strong>
                <span>Tự động cập nhật mỗi 15 phút</span>
              </div>
            </label>
          </div>

          <div className="ascii-preview" style={{ marginTop: 14 }}>
            <span className="ascii-preview-label">Chuỗi Auto dự kiến hiện tại:</span>
            <code>{preview?.text || '--'}</code>
          </div>
        </div>

        {/* The thong tin gia vang */}
        <div className="card">
          <div className="card-header">
            <div>
              <h2>Giá vàng Việt Nam (SJC / DOJI)</h2>
              <p className="subtitle">Nguồn hiện dùng: {gold?.source || 'Đang tải...'}</p>
            </div>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={handleRefreshGold}
              disabled={refreshingGold}
            >
              <RefreshCw size={15} className={refreshingGold ? 'spin' : ''} />
              {refreshingGold ? 'Đang cập nhật...' : 'Cập nhật ngay'}
            </button>
          </div>

          {gold?.stale ? (
            <div className="alert-banner alert-warning">
              <AlertTriangle size={16} />
              <span>
                Đang sử dụng <strong>dữ liệu dự phòng (stale)</strong> do không truy cập được nguồn trực tuyến.
              </span>
            </div>
          ) : (
            <div className="alert-banner alert-ok">
              <CheckCircle2 size={16} />
              <span>Dữ liệu giá vàng trực tuyến hợp lệ ({gold?.brand})</span>
            </div>
          )}

          <div className="gold-stats-row">
            <div className="gold-box">
              <span className="gold-label">Mua vào (VNĐ/lượng)</span>
              <strong className="gold-val">{formatVnd(gold?.buy)}</strong>
              <span className="gold-sub">{gold?.buyTrieu} triệu</span>
            </div>
            <div className="gold-box">
              <span className="gold-label">Bán ra (VNĐ/lượng)</span>
              <strong className="gold-val">{formatVnd(gold?.sell)}</strong>
              <span className="gold-sub">{gold?.sellTrieu} triệu</span>
            </div>
          </div>

          <div className="gold-meta">
            <span>Hiển thị trên LED: <code>{gold?.displayText || '--'}</code></span>
            <span>Cập nhật lúc: <strong>{formatTimeVN(gold?.updatedAt)}</strong></span>
          </div>
        </div>
      </div>

      {/* Hang duoi: 4 khung gio + Canh bao nhiet do + Hieu ung Auto */}
      <div className="panel-grid-2">
        <div className="card">
          <div className="card-header">
            <div>
              <h2>Lời chào 4 khung giờ</h2>
              <p className="subtitle">Cấu hình giờ bắt đầu, giờ kết thúc (0–23h) và câu chào tương ứng</p>
            </div>
          </div>

          <div className="greeting-list">
            {SLOT_LABELS.map(({ key, label }) => {
              const slot = config.greetings?.[key] || { startHour: 0, endHour: 6, text: '' };
              return (
                <div key={key} className="greeting-row">
                  <span className="greeting-slot-name">{label}</span>
                  <div className="hour-pair">
                    <input
                      type="number"
                      min={0}
                      max={23}
                      value={slot.startHour}
                      onChange={(e) => updateGreeting(key, 'startHour', Number(e.target.value))}
                      title="Giờ bắt đầu"
                    />
                    <span>→</span>
                    <input
                      type="number"
                      min={0}
                      max={23}
                      value={slot.endHour}
                      onChange={(e) => updateGreeting(key, 'endHour', Number(e.target.value))}
                      title="Giờ kết thúc"
                    />
                  </div>
                  <input
                    type="text"
                    className="greeting-text-input"
                    value={slot.text}
                    maxLength={40}
                    onChange={(e) => updateGreeting(key, 'text', e.target.value)}
                    placeholder="Nhập lời chào..."
                  />
                </div>
              );
            })}
          </div>
        </div>

        <div className="card">
          <div className="card-header">
            <div>
              <h2>Hiệu ứng Auto &amp; Cảnh báo nhiệt độ</h2>
              <p className="subtitle">Tự động đổi hiệu ứng và phát cảnh báo khi nhiệt độ vượt ngưỡng</p>
            </div>
          </div>

          <div className="form-row-3">
            <div className="form-group">
              <label>Hiệu ứng Auto</label>
              <select
                value={config.effect}
                onChange={(e) => setConfig({ ...config, effect: e.target.value })}
              >
                {EFFECTS.map((ef) => (
                  <option key={ef.code} value={ef.code}>
                    {ef.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="form-group">
              <label>Tốc độ Auto: <strong>{config.speed}</strong></label>
              <input
                type="range"
                min={1}
                max={100}
                value={config.speed}
                onChange={(e) => setConfig({ ...config, speed: Number(e.target.value) })}
              />
            </div>

            <div className="form-group">
              <label>Độ sáng Auto: <strong>{config.brightness}</strong></label>
              <input
                type="range"
                min={0}
                max={15}
                value={config.brightness}
                onChange={(e) => setConfig({ ...config, brightness: Number(e.target.value) })}
              />
            </div>
          </div>

          <hr className="divider" />

          <div className="form-row-2">
            <div className="form-group">
              <label>Ngưỡng nhiệt độ cảnh báo (°C)</label>
              <input
                type="number"
                step="0.5"
                min={0}
                max={80}
                value={config.tempThreshold}
                onChange={(e) => setConfig({ ...config, tempThreshold: Number(e.target.value) })}
              />
            </div>
            <div className="form-group">
              <label>Câu cảnh báo nhiệt độ cao</label>
              <input
                type="text"
                maxLength={45}
                value={config.alertText}
                onChange={(e) => setConfig({ ...config, alertText: e.target.value })}
              />
            </div>
          </div>

          <div className="form-row-2">
            <div className="form-group">
              <label>Hiệu ứng khi cảnh báo</label>
              <select
                value={config.alertEffect}
                onChange={(e) => setConfig({ ...config, alertEffect: e.target.value })}
              >
                {EFFECTS.map((ef) => (
                  <option key={ef.code} value={ef.code}>
                    {ef.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="form-group">
              <label>Tốc độ cảnh báo: <strong>{config.alertSpeed}</strong></label>
              <input
                type="range"
                min={1}
                max={100}
                value={config.alertSpeed}
                onChange={(e) => setConfig({ ...config, alertSpeed: Number(e.target.value) })}
              />
            </div>
          </div>

          <div className="card-actions">
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => handleSave(false)}
              disabled={saving}
            >
              <Save size={15} /> Lưu cấu hình
            </button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => handleSave(true)}
              disabled={saving}
            >
              Lưu &amp; Bật chế độ Auto
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
