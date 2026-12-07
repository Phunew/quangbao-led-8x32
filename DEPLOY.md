# Hướng dẫn Deploy gộp Frontend + Backend lên duy nhất 1 Web Service trên Render

Dự án đã được gộp để **1 Web Service duy nhất trên Render** chạy đồng thời Backend (`Express + Socket.IO + SQLite + MQTT HiveMQ`) và phục vụ giao diện Frontend đã build (`frontend/dist`) trên cùng một domain (không cần deploy Vercel riêng và không cần biến `VITE_API_URL`).

---

## Bước 1: Đẩy mã nguồn lên GitHub

Mở PowerShell tại thư mục gốc dự án và đẩy code (`.gitignore` đã bỏ qua `node_modules/`, `backend/database.sqlite`, `backend/.env`, `frontend/dist/`):

```powershell
cd "D:\Hoc Ki 1_2026-2027\IOT\BTL"
git init
git add .
git commit -m "Unified Render Web Service for Quang Bao LED 8x32"
git branch -M main
git remote add origin https://github.com/<ten-tai-khoan>/<ten-repo>.git
git push -u origin main
```

---

## Bước 2: Tạo 1 Web Service duy nhất trên Render (Free)

1. Đăng nhập [https://render.com](https://render.com) → chọn **New +** → **Web Service**.
2. Kết nối GitHub và chọn repository vừa đẩy lên.
3. Điền cấu hình:
   - **Name**: ví dụ `quangbao-led-8x32`
   - **Region**: Singapore
   - **Root Directory**: *(để trống — dùng thư mục gốc chứa `package.json`)*
   - **Runtime**: `Node` (tự nhận Node `>=22.14.0` để dùng `node:sqlite`)
   - **Build Command**: `npm run build`
   - **Start Command**: `npm start`
   - **Instance Type**: `Free`
4. Trong mục **Environment Variables**, thêm các biến sau (Render tự cấp `PORT`):

| Key | Value |
|---|---|
| `MQTT_BROKER_URL` | `mqtt://broker.hivemq.com:1883` |
| `MQTT_TOPIC_PREFIX` | `quangbao_esp32s3_duongphu/` |
| `TIMEZONE` | `Asia/Ho_Chi_Minh` |
| `GOLD_API_PRIMARY_URL` | `https://www.vang.today/api/prices?type=SJL1L10` |
| `GOLD_API_SECONDARY_URL` | `https://www.vang.today/api/prices?type=DOHNL` |
| `GOLD_API_TERTIARY_URL` | `https://sjc.com.vn/xml/tygiavang.xml` |

5. Nhấn **Create Web Service**. Render sẽ tự chạy `npm run build` (build `frontend/dist` và cài `backend`) rồi khởi chạy `backend/src/server.js`.

---

## Bước 3: Kiểm tra sau khi Deploy

- Mở thẳng link Render: `https://<ten-service>.onrender.com` → thấy ngay giao diện điều khiển + mô phỏng LED 8×32 + **Realtime OK**.
- Kiểm tra API: `https://<ten-service>.onrender.com/api/health` → trả về `{"ok":true,"mqttConnected":true,...}`.
- Cấp nguồn mạch ESP32-S3 + Arduino Uno (hoặc chạy `npm run simulate` tại máy local): mọi dữ liệu cảm biến DHT11, nút cứng và lệnh LED đều đồng bộ hai chiều qua `broker.hivemq.com`.
