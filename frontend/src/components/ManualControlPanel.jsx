import React, { useEffect, useState } from 'react';
import { Power, Send, Save, Trash2, Play, Sparkles } from 'lucide-react';
import { EFFECTS, toAsciiUpper, apiRequest } from '../utils/format';

export default function ManualControlPanel({ state, onNotify }) {
  const [power, setPower] = useState(state?.power ?? 1);
  const [text, setText] = useState(state?.manual?.text || state?.displayText || '');
  const [effect, setEffect] = useState(state?.manual?.effect || state?.effect || 'SL');
  const [speed, setSpeed] = useState(state?.manual?.speed ?? state?.speed ?? 50);
  const [brightness, setBrightness] = useState(state?.manual?.brightness ?? state?.brightness ?? 8);
  const [scenarioName, setScenarioName] = useState('');
  const [busy, setBusy] = useState(false);

  // Dong bo form khi trang thai backend thay doi (vi du bam nut cung)
  useEffect(() => {
    if (!state) return;
    setPower(state.power);
    if (state.manual) {
      setText(state.manual.text);
      setEffect(state.manual.effect);
      setSpeed(state.manual.speed);
      setBrightness(state.manual.brightness);
    }
  }, [
    state?.power,
    state?.manual?.text,
    state?.manual?.effect,
    state?.manual?.speed,
    state?.manual?.brightness,
  ]);

  const previewAscii = toAsciiUpper(text, 100);
  const scenarios = state?.scenarios || [];

  const sendManual = async (override = {}) => {
    setBusy(true);
    try {
      await apiRequest('/api/manual', {
        method: 'POST',
        body: JSON.stringify({
          power,
          text,
          effect,
          speed: Number(speed),
          brightness: Number(brightness),
          ...override,
        }),
      });
      onNotify?.('Đã gửi lệnh hiển thị Manual xuống mạch LED', 'success');
    } catch (err) {
      onNotify?.(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleTogglePower = async () => {
    const nextPower = power ? 0 : 1;
    setPower(nextPower);
    await sendManual({ power: nextPower });
  };

  const handleApplyScenario = async (sc) => {
    setBusy(true);
    try {
      await apiRequest('/api/manual', {
        method: 'POST',
        body: JSON.stringify({ scenario_id: sc.id, power: 1 }),
      });
      onNotify?.(`Đã áp dụng kịch bản "${sc.name}"`, 'success');
    } catch (err) {
      onNotify?.(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveScenario = async (e) => {
    e.preventDefault();
    if (!scenarioName.trim()) {
      onNotify?.('Vui lòng nhập tên kịch bản trước khi lưu', 'error');
      return;
    }
    if (!previewAscii) {
      onNotify?.('Nội dung hiển thị không được trống', 'error');
      return;
    }
    setBusy(true);
    try {
      await apiRequest('/api/scenarios', {
        method: 'POST',
        body: JSON.stringify({
          name: scenarioName.trim(),
          text: previewAscii,
          effect,
          speed: Number(speed),
          brightness: Number(brightness),
        }),
      });
      setScenarioName('');
      onNotify?.('Đã lưu kịch bản mới thành công', 'success');
    } catch (err) {
      onNotify?.(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteScenario = async (sc) => {
    setBusy(true);
    try {
      await apiRequest(`/api/scenarios/${sc.id}`, { method: 'DELETE' });
      onNotify?.(`Đã xóa kịch bản "${sc.name}"`, 'success');
    } catch (err) {
      onNotify?.(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="panel-grid-2">
      {/* Cot trai: Dieu khien truc tiep */}
      <div className="card">
        <div className="card-header">
          <div>
            <h2>Điều khiển thủ công (Manual)</h2>
            <p className="subtitle">Gửi trực tiếp nội dung, hiệu ứng, tốc độ và độ sáng xuống bảng LED 8×32</p>
          </div>
          <button
            type="button"
            className={`btn ${power ? 'btn-danger-outline' : 'btn-success'}`}
            onClick={handleTogglePower}
            disabled={busy}
          >
            <Power size={16} />
            {power ? 'Tắt màn hình' : 'Bật màn hình'}
          </button>
        </div>

        <div className="form-group">
          <label htmlFor="manual-text">Nội dung hiển thị (hỗ trợ gõ tiếng Việt, tự động bỏ dấu IN HOA)</label>
          <textarea
            id="manual-text"
            rows={2}
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Nhập nội dung cần hiển thị trên bảng đèn..."
          />
          <div className="ascii-preview">
            <span className="ascii-preview-label">Bản gửi mạch LED ({previewAscii.length}/100):</span>
            <code>{previewAscii || '(Trống)'}</code>
          </div>
        </div>

        <div className="form-row-3">
          <div className="form-group">
            <label htmlFor="manual-effect">Hiệu ứng</label>
            <select
              id="manual-effect"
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
            <label htmlFor="manual-speed">
              Tốc độ: <strong>{speed}</strong> (1–100)
            </label>
            <input
              id="manual-speed"
              type="range"
              min={1}
              max={100}
              value={speed}
              onChange={(e) => setSpeed(Number(e.target.value))}
            />
          </div>

          <div className="form-group">
            <label htmlFor="manual-brightness">
              Độ sáng: <strong>{brightness}</strong> (0–15)
            </label>
            <input
              id="manual-brightness"
              type="range"
              min={0}
              max={15}
              value={brightness}
              onChange={(e) => setBrightness(Number(e.target.value))}
            />
          </div>
        </div>

        <div className="card-actions">
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => sendManual()}
            disabled={busy}
          >
            <Send size={16} />
            Gửi lệnh hiển thị
          </button>
        </div>
      </div>

      {/* Cot phai: Quan ly kich ban */}
      <div className="card">
        <div className="card-header">
          <div>
            <h2>
              <Sparkles size={18} className="inline-icon" /> Kịch bản hiển thị nhanh
            </h2>
            <p className="subtitle">Nút cứng D6 (bấm ngắn) cũng sẽ chuyển vòng tròn qua danh sách này</p>
          </div>
        </div>

        <form className="save-scenario-row" onSubmit={handleSaveScenario}>
          <input
            type="text"
            placeholder="Tên kịch bản mới (VD: Khuyến mãi cuối tuần)..."
            value={scenarioName}
            onChange={(e) => setScenarioName(e.target.value)}
            maxLength={60}
          />
          <button type="submit" className="btn btn-secondary" disabled={busy}>
            <Save size={15} />
            Lưu hiện tại
          </button>
        </form>

        <div className="scenario-list">
          {scenarios.length === 0 && (
            <div className="empty-box">Chưa có kịch bản nào. Hãy tạo kịch bản mới ở trên.</div>
          )}
          {scenarios.map((sc) => {
            const isActive = state?.mode === 'MANUAL' && state?.manual?.activeScenarioId === sc.id;
            return (
              <div key={sc.id} className={`scenario-item ${isActive ? 'scenario-active' : ''}`}>
                <div className="scenario-info">
                  <div className="scenario-title">
                    <strong>{sc.name}</strong>
                    <span className="tag">{sc.effect}</span>
                    <span className="tag">Tốc độ {sc.speed}</span>
                    <span className="tag">Sáng {sc.brightness}</span>
                  </div>
                  <div className="scenario-text">{sc.text}</div>
                </div>
                <div className="scenario-actions">
                  <button
                    type="button"
                    className="btn btn-sm btn-primary-outline"
                    onClick={() => handleApplyScenario(sc)}
                    disabled={busy}
                    title="Áp dụng kịch bản"
                  >
                    <Play size={14} /> Chọn
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm btn-ghost-danger"
                    onClick={() => handleDeleteScenario(sc)}
                    disabled={busy}
                    title="Xóa kịch bản"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
