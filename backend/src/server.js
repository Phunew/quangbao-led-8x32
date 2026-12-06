const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const http = require('http');
const express = require('express');
const cors = require('cors');
const { Server } = require('socket.io');

const { initDatabase, DB_PATH } = require('./db');
const { QuangBaoController } = require('./services/controller');
const { createApiRouter } = require('./routes/api');

const PORT = Number(process.env.PORT || 3001);
const HOST = '0.0.0.0';
const RAW_FRONTEND_URL = (process.env.FRONTEND_URL || process.env.FRONTEND_ORIGIN || '*').trim();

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
    // Cho phep request khong co Origin (curl, healthcheck, server-to-server)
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
  // Gui trang thai day du ngay khi client ket noi
  socket.emit('state', controller.getFullState());
  socket.emit('device', controller.device);
  if (controller.sensor.temp !== null) {
    socket.emit('sensor', controller.sensor);
  }

  socket.on('disconnect', () => {
    console.log(`[WS] Client ngat ket noi: ${socket.id}`);
  });
});

app.use('/api', createApiRouter(controller));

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
  console.log(`  BACKEND QUANG BAO LED 8x32 DANG CHAY TAI ${HOST}:${PORT}`);
  console.log(`  CORS FRONTEND_URL: ${RAW_FRONTEND_URL}`);
  console.log(`  API: http://localhost:${PORT}/api/health`);
  console.log(`========================================================`);
  controller.start();
});

process.on('SIGINT', () => {
  console.log('\n[SERVER] Dang dung he thong...');
  controller.stop();
  server.close(() => process.exit(0));
});
