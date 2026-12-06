import React, { useCallback, useEffect, useState } from 'react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  Cell,
} from 'recharts';
import { BarChart3, Filter, RefreshCw, ChevronLeft, ChevronRight } from 'lucide-react';
import { SOURCE_LABELS, formatTimeVN, apiRequest } from '../utils/format';

const SOURCE_COLORS = {
  WEB: '#2563eb',
  HARDWARE_BUTTON: '#d97706',
  AUTO: '#059669',
};

export default function DashboardPanel({ latestLog }) {
  const [stats, setStats] = useState({ total: 0, bySource: [], byDay: [] });
  const [logsData, setLogsData] = useState({ items: [], total: 0, page: 1, limit: 10, totalPages: 1 });
  const [filters, setFilters] = useState({
    source: '',
    mode: '',
    from: '',
    to: '',
    page: 1,
    limit: 10,
  });
  const [loading, setLoading] = useState(false);

  const loadStats = useCallback(async () => {
    try {
      const data = await apiRequest('/api/stats');
      setStats(data);
    } catch (err) {
      console.error('Loi tai thong ke:', err);
    }
  }, []);

  const loadLogs = useCallback(async (activeFilters) => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (activeFilters.source) qs.set('source', activeFilters.source);
      if (activeFilters.mode) qs.set('mode', activeFilters.mode);
      if (activeFilters.from) qs.set('from', activeFilters.from);
      if (activeFilters.to) qs.set('to', activeFilters.to);
      qs.set('page', String(activeFilters.page));
      qs.set('limit', String(activeFilters.limit));

      const data = await apiRequest(`/api/logs?${qs.toString()}`);
      setLogsData(data);
    } catch (err) {
      console.error('Loi tai lich su:', err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadStats();
  }, [loadStats]);

  useEffect(() => {
    loadLogs(filters);
  }, [filters, loadLogs]);

  // Tu dong lam moi khi co log moi tu WebSocket
  useEffect(() => {
    if (!latestLog) return;
    loadStats();
    loadLogs(filters);
  }, [latestLog]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleFilterChange = (field, value) => {
    setFilters((prev) => ({ ...prev, [field]: value, page: 1 }));
  };

  const resetFilters = () => {
    setFilters({ source: '', mode: '', from: '', to: '', page: 1, limit: 10 });
  };

  const sourceMap = Object.fromEntries((stats.bySource || []).map((s) => [s.source, s.count]));

  return (
    <div className="dashboard-layout">
      {/* The tong quan */}
      <div className="kpi-grid">
        <div className="kpi-card">
          <span className="kpi-label">Tổng lượt thay đổi</span>
          <strong className="kpi-value">{stats.total || 0}</strong>
        </div>
        <div className="kpi-card kpi-blue">
          <span className="kpi-label">Từ giao diện Web</span>
          <strong className="kpi-value">{sourceMap.WEB || 0}</strong>
        </div>
        <div className="kpi-card kpi-amber">
          <span className="kpi-label">Từ nút bấm cứng</span>
          <strong className="kpi-value">{sourceMap.HARDWARE_BUTTON || 0}</strong>
        </div>
        <div className="kpi-card kpi-green">
          <span className="kpi-label">Từ chế độ Tự động</span>
          <strong className="kpi-value">{sourceMap.AUTO || 0}</strong>
        </div>
      </div>

      {/* Bieu do Recharts */}
      <div className="panel-grid-2">
        <div className="card">
          <div className="card-header">
            <div>
              <h2>
                <BarChart3 size={18} className="inline-icon" /> Số lần thay đổi theo nguồn
              </h2>
              <p className="subtitle">Phân bổ giữa điều khiển Web, Nút cứng trên mạch và Tự động</p>
            </div>
          </div>
          <div className="chart-box">
            <ResponsiveContainer width="100%" height={250}>
              <BarChart data={stats.bySource || []} margin={{ top: 10, right: 16, left: -10, bottom: 5 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="label" tick={{ fontSize: 13 }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 12 }} />
                <Tooltip />
                <Bar dataKey="count" name="Số lần" radius={[6, 6, 0, 0]} maxBarSize={64}>
                  {(stats.bySource || []).map((entry) => (
                    <Cell key={entry.source} fill={SOURCE_COLORS[entry.source] || '#64748b'} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="card">
          <div className="card-header">
            <div>
              <h2>Biến động theo ngày (14 ngày gần nhất)</h2>
              <p className="subtitle">Thống kê lượt cập nhật hiển thị theo từng nguồn mỗi ngày</p>
            </div>
          </div>
          <div className="chart-box">
            <ResponsiveContainer width="100%" height={250}>
              <BarChart data={stats.byDay || []} margin={{ top: 10, right: 16, left: -10, bottom: 5 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="date" tick={{ fontSize: 11 }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 12 }} />
                <Tooltip />
                <Legend />
                <Bar dataKey="WEB" name="Web" stackId="a" fill={SOURCE_COLORS.WEB} />
                <Bar dataKey="HARDWARE_BUTTON" name="Nút cứng" stackId="a" fill={SOURCE_COLORS.HARDWARE_BUTTON} />
                <Bar dataKey="AUTO" name="Tự động" stackId="a" fill={SOURCE_COLORS.AUTO} radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Bang lich su activity_logs */}
      <div className="card">
        <div className="card-header">
          <div>
            <h2>
              <Filter size={18} className="inline-icon" /> Nhật ký hoạt động (activity_logs)
            </h2>
            <p className="subtitle">
              Hiển thị {logsData.items.length} / {logsData.total} bản ghi lịch sử thay đổi hệ thống
            </p>
          </div>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => {
              loadStats();
              loadLogs(filters);
            }}
          >
            <RefreshCw size={14} className={loading ? 'spin' : ''} /> Làm mới
          </button>
        </div>

        <div className="filter-bar">
          <select
            value={filters.source}
            onChange={(e) => handleFilterChange('source', e.target.value)}
            aria-label="Lọc theo nguồn"
          >
            <option value="">Tất cả nguồn</option>
            <option value="WEB">Web</option>
            <option value="HARDWARE_BUTTON">Nút cứng</option>
            <option value="AUTO">Tự động</option>
          </select>

          <select
            value={filters.mode}
            onChange={(e) => handleFilterChange('mode', e.target.value)}
            aria-label="Lọc theo chế độ"
          >
            <option value="">Tất cả chế độ</option>
            <option value="MANUAL">Manual</option>
            <option value="AUTO">Auto</option>
          </select>

          <div className="date-filter">
            <span>Từ:</span>
            <input
              type="date"
              value={filters.from}
              onChange={(e) => handleFilterChange('from', e.target.value)}
            />
          </div>

          <div className="date-filter">
            <span>Đến:</span>
            <input
              type="date"
              value={filters.to}
              onChange={(e) => handleFilterChange('to', e.target.value)}
            />
          </div>

          <button type="button" className="btn btn-ghost btn-sm" onClick={resetFilters}>
            Xóa lọc
          </button>
        </div>

        <div className="table-wrap">
          <table className="logs-table">
            <thead>
              <tr>
                <th>ID</th>
                <th>Thời gian</th>
                <th>Nguồn</th>
                <th>Chế độ</th>
                <th>Nguồn LED</th>
                <th>Nội dung hiển thị</th>
                <th>Hiệu ứng / S / B</th>
                <th>Môi trường</th>
                <th>Ghi chú</th>
              </tr>
            </thead>
            <tbody>
              {logsData.items.length === 0 ? (
                <tr>
                  <td colSpan={9} className="empty-cell">
                    Không có dữ liệu phù hợp với bộ lọc hiện tại.
                  </td>
                </tr>
              ) : (
                logsData.items.map((row) => (
                  <tr key={row.id}>
                    <td>#{row.id}</td>
                    <td className="nowrap">{formatTimeVN(row.timestamp)}</td>
                    <td>
                      <span className={`badge badge-src-${row.source.toLowerCase()}`}>
                        {SOURCE_LABELS[row.source] || row.source}
                      </span>
                    </td>
                    <td>
                      <span className={`badge ${row.mode === 'AUTO' ? 'badge-auto' : 'badge-manual'}`}>
                        {row.mode}
                      </span>
                    </td>
                    <td>{row.power ? 'BẬT' : 'TẮT'}</td>
                    <td className="log-text-cell">
                      <code>{row.display_text}</code>
                    </td>
                    <td className="nowrap">
                      {row.effect} / {row.speed} / {row.brightness}
                    </td>
                    <td className="nowrap">
                      {row.temp !== null && row.temp !== undefined ? `${row.temp}°C / ${row.hum}%` : '--'}
                    </td>
                    <td className="log-note-cell">{row.note || '--'}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="pagination-bar">
          <span className="pagination-info">
            Trang <strong>{logsData.page}</strong> / <strong>{logsData.totalPages}</strong> (Tổng {logsData.total} bản ghi)
          </span>
          <div className="pagination-controls">
            <select
              value={filters.limit}
              onChange={(e) => handleFilterChange('limit', Number(e.target.value))}
            >
              <option value={10}>10 dòng/trang</option>
              <option value={20}>20 dòng/trang</option>
              <option value={50}>50 dòng/trang</option>
            </select>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={logsData.page <= 1}
              onClick={() => setFilters((p) => ({ ...p, page: Math.max(1, p.page - 1) }))}
            >
              <ChevronLeft size={15} /> Trước
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={logsData.page >= logsData.totalPages}
              onClick={() => setFilters((p) => ({ ...p, page: Math.min(logsData.totalPages, p.page + 1) }))}
            >
              Sau <ChevronRight size={15} />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
