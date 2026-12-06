const express = require('express');
const {
  listScenarios,
  getScenarioById,
  createScenario,
  updateScenario,
  deleteScenario,
  queryLogs,
  getStats,
} = require('../db');
const {
  VALID_EFFECTS,
  EFFECT_LABELS,
  toAsciiUpper,
  clampInt,
  normalizeEffect,
  getVietnamTimeParts,
} = require('../utils/text');

function createApiRouter(controller) {
  const router = express.Router();

  // --- Kiem tra suc khoe he thong ---
  router.get('/health', (req, res) => {
    const st = controller.getFullState();
    res.json({
      ok: true,
      time: getVietnamTimeParts().isoLocal,
      mqttConnected: st.device.mqttConnected,
      deviceOnline: st.device.online,
      mode: st.mode,
    });
  });

  // --- Trang thai tong the ---
  router.get('/state', (req, res) => {
    res.json({
      ...controller.getFullState(),
      effects: VALID_EFFECTS.map((code) => ({ code, label: EFFECT_LABELS[code] })),
    });
  });

  // --- Chuyen che do MANUAL / AUTO ---
  router.post('/mode', (req, res, next) => {
    try {
      const { mode } = req.body || {};
      const result = controller.switchMode(mode, 'WEB');
      res.json({ ok: true, ...result });
    } catch (err) {
      next(err);
    }
  });

  // --- Dieu khien Manual ---
  router.post('/manual', (req, res, next) => {
    try {
      const result = controller.applyManualControl(req.body || {});
      res.json({ ok: true, ...result });
    } catch (err) {
      next(err);
    }
  });

  // --- Cau hinh Auto ---
  router.get('/auto-config', (req, res) => {
    const st = controller.getFullState();
    res.json({
      autoConfig: st.autoConfig,
      preview: st.autoPreview,
    });
  });

  router.post('/auto-config', (req, res, next) => {
    try {
      const result = controller.updateAutoConfig(req.body || {});
      res.json({ ok: true, ...result });
    } catch (err) {
      next(err);
    }
  });

  // --- Cap nhat gia vang thu cong ---
  router.post('/gold/refresh', async (req, res, next) => {
    try {
      const result = await controller.refreshGold(true);
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  // --- CRUD Kich ban (scenarios) ---
  router.get('/scenarios', (req, res) => {
    res.json({ items: listScenarios() });
  });

  router.post('/scenarios', (req, res, next) => {
    try {
      const { name, text, effect, speed, brightness } = req.body || {};
      const cleanName = String(name || '').trim();
      const cleanText = toAsciiUpper(text || '', 100);
      if (!cleanName) {
        const err = new Error('Tên kịch bản không được để trống');
        err.statusCode = 400;
        throw err;
      }
      if (!cleanText) {
        const err = new Error('Nội dung hiển thị không được để trống');
        err.statusCode = 400;
        throw err;
      }
      const created = createScenario({
        name: cleanName.slice(0, 60),
        text: cleanText,
        effect: normalizeEffect(effect, 'SL'),
        speed: clampInt(speed, 1, 100, 50),
        brightness: clampInt(brightness, 0, 15, 8),
      });
      controller.emitState();
      res.status(201).json({ ok: true, item: created });
    } catch (err) {
      next(err);
    }
  });

  router.put('/scenarios/:id', (req, res, next) => {
    try {
      const existing = getScenarioById(req.params.id);
      if (!existing) {
        const err = new Error('Không tìm thấy kịch bản');
        err.statusCode = 404;
        throw err;
      }
      const { name, text, effect, speed, brightness } = req.body || {};
      const cleanName = String(name ?? existing.name).trim();
      const cleanText = toAsciiUpper(text ?? existing.text, 100);
      if (!cleanName || !cleanText) {
        const err = new Error('Tên và nội dung kịch bản không được rỗng');
        err.statusCode = 400;
        throw err;
      }
      const updated = updateScenario(req.params.id, {
        name: cleanName.slice(0, 60),
        text: cleanText,
        effect: normalizeEffect(effect ?? existing.effect, existing.effect),
        speed: clampInt(speed ?? existing.speed, 1, 100, existing.speed),
        brightness: clampInt(brightness ?? existing.brightness, 0, 15, existing.brightness),
      });
      controller.emitState();
      res.json({ ok: true, item: updated });
    } catch (err) {
      next(err);
    }
  });

  router.delete('/scenarios/:id', (req, res, next) => {
    try {
      const ok = deleteScenario(req.params.id);
      if (!ok) {
        const err = new Error('Không tìm thấy kịch bản để xóa');
        err.statusCode = 404;
        throw err;
      }
      controller.emitState();
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  // --- Lich su hoat dong (loc + phan trang) ---
  router.get('/logs', (req, res) => {
    const { source, mode, from, to, page, limit } = req.query;
    const result = queryLogs({ source, mode, from, to, page, limit });
    res.json(result);
  });

  // --- Thong ke theo nguon & theo ngay ---
  router.get('/stats', (req, res) => {
    res.json(getStats());
  });

  return router;
}

module.exports = { createApiRouter };
