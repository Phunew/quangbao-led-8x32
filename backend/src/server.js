const fs = require('fs');
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const http = require('http');
const express = require('express');
const cors = require('cors');
const { Server } = require('socket.io');

const { initDatabase, DB_PATH } = require('./db');
const { QuangBaoController } = require('./services/controller');
const { createApiRouter } = require('./routes/api');

const PORT = Number(process.env.PORT || 3000);
const HOST = '0.0.0.0';
const RAW_FRONTEND_URL = (process.env.FRONTEND_URL || process.env.FRONTEND_ORIGIN || '*').trim();
const FRONTEND_DIST = path.join(__dirname, '..', '..', 'frontend', 'dist');

function buildCorsOrigin(rawOrigin) {
  if (!rawOrigin || rawOrigin === '*') {
    return true;
  }
  const allowedList = rawOrigin
    .split(',')
    .map((item) => item.trim().replace(/\/+$/, ''))
    .filter(Boolean);

  if (allowedList.length === 0 || allowedList.includes('*')) {
    return true;
  }

  return (origin, callback) => {
    if (!origin) return callback(null, true);
    const normalized = origin.replace(/\/+$/, '');
    if (allowedList.includes(normalized)) {
      return callback(null, true);
    }
    return callback(new Error(`Origin khong duoc phep CORS: ${origin}`));
  };
}

const corsOrigin = buildCorsOrigin(RAW_FRONTEND_URL);

// Khoi tao SQLite (node:sqlite)
initDatabase();
console.log(`[DB] SQLite san sang tai: ${DB_PATH}`);

const app = express();
app.use(
  cors({
    origin: corsOrigin,
    credentials: true,
  })
);
app.use(express.json({ limit: '1mb' }));

const server = http.createServer(app);
const io = new Server(server, {
  cors: {
    origin: corsOrigin,
    methods: ['GET', 'POST', 'PUT', 'DELETE'],
    credentials: true,
  },
});

const controller = new QuangBaoController(io);

io.on('connection', (socket) => {
  console.log(`[WS] Client ket noi: ${socket.id}`);
  socket.emit('state', controller.getFullState());
  socket.emit('device', controller.device);
  if (controller.sensor.temp !== null) {
    socket.emit('sensor', controller.sensor);
  }

  socket.on('disconnect', () => {
    console.log(`[WS] Client ngat ket noi: ${socket.id}`);
  });
});

// 1. REST API
app.use('/api', createApiRouter(controller));

// 2. Phuc vu Frontend static da build tu ../frontend/dist
if (fs.existsSync(FRONTEND_DIST)) {
  app.use(express.static(FRONTEND_DIST));
  console.log(`[STATIC] Dang phuc vu Frontend tu: ${FRONTEND_DIST}`);
} else {
  console.warn(`[STATIC] Chua thay thu muc build Frontend tai: ${FRONTEND_DIST}`);
}

// 3. Fallback SPA -> tra ve index.html cho moi request khong bat dau bang /api hoac /socket.io
app.get('*', (req, res, next) => {
  if (req.path.startsWith('/api') || req.path.startsWith('/socket.io')) {
    return next();
  }
  const indexHtml = path.join(FRONTEND_DIST, 'index.html');
  if (fs.existsSync(indexHtml)) {
    return res.sendFile(indexHtml);
  }
  return res
    .status(503)
    .send('Frontend chua duoc build. Hay chay "npm run build" trong thu muc frontend.');
});

// Xu ly loi chung
app.use((err, req, res, _next) => {
  const status = err.statusCode || 500;
  console.error(`[API ERR] ${req.method} ${req.url} ->`, err.message);
  res.status(status).json({
    ok: false,
    error: err.message || 'Lỗi máy chủ nội bộ',
  });
});

server.listen(PORT, HOST, () => {
  console.log(`========================================================`);
  console.log(`  HE THONG QUANG BAO LED 8x32 DANG CHAY TAI ${HOST}:${PORT}`);
  console.log(`  Web UI : http://localhost:${PORT}`);
  console.log(`  API    : http://localhost:${PORT}/api/health`);
  console.log(`========================================================`);
  controller.start();
});

process.on('SIGINT', () => {
  console.log('\n[SERVER] Dang dung he thong...');
  controller.stop();
  server.close(() => process.exit(0));
});
