# Hướng dẫn Deploy miễn phí (Backend lên Render + Frontend lên Vercel)

Dự án vẫn chạy bình thường trên máy local bằng `start.bat` (nhờ Vite proxy khi `VITE_API_URL` để trống), đồng thời đã cấu hình sẵn để triển khai lên **Render** (Backend Node.js) và **Vercel** (Frontend React + Vite).

---

## Bước 1: Đẩy mã nguồn lên GitHub

1. Tạo một repository mới trên GitHub (ví dụ: `quangbao-led-8x32`).
2. Mở PowerShell tại thư mục gốc dự án và đẩy code (`.gitignore` đã tự bỏ qua `node_modules/`, `database.sqlite`, `.env`, `frontend/dist/`):

```powershell
cd "D:\Hoc Ki 1_2026-2027\IOT\BTL"
git init
git add .
git commit -m "Init Quang Bao LED 8x32 full-stack IoT project"
git branch -M main
git remote add origin https://github.com/<ten-tai-khoan>/<ten-repo>.git
git push -u origin main
```

---

## Bước 2: Deploy Backend lên Render (Web Service - Free)

1. Đăng nhập [https://render.com](https://render.com) → chọn **New +** → **Web Service**.
2. Kết nối tài khoản GitHub và chọn repository vừa đẩy lên.
3. Điền cấu hình dịch vụ:
   - **Name**: ví dụ `quangbao-led-backend`
   - **Region**: Singapore (gần Việt Nam nhất)
   - **Root Directory**: `backend`
   - **Runtime**: `Node` (tự nhận Node `>=22.14.0` từ `package.json` để dùng `node:sqlite`)
   - **Build Command**: `npm install`
   - **Start Command**: `npm start`
   - **Instance Type**: `Free`
4. Trong mục **Environment Variables**, thêm các biến sau:

| Key | Value |
|---|---|
| `FRONTEND_URL` | `*` *(sau khi có link Vercel ở Bước 3 sẽ đổi thành `https://ten-app.vercel.app`)* |
| `MQTT_BROKER_URL` | `mqtt://broker.hivemq.com:1883` |
| `MQTT_TOPIC_PREFIX` | `quangbao_esp32s3_duongphu/` |
| `TIMEZONE` | `Asia/Ho_Chi_Minh` |
| `GOLD_API_PRIMARY_URL` | `https://www.vang.today/api/prices?type=SJL1L10` |
| `GOLD_API_SECONDARY_URL` | `https://www.vang.today/api/prices?type=DOHNL` |
| `GOLD_API_TERTIARY_URL` | `https://sjc.com.vn/xml/tygiavang.xml` |

*(Không cần tự đặt `PORT`, Render tự cấp biến `PORT` và Backend đã lắng nghe `0.0.0.0:PORT`.)*

5. Nhấn **Create Web Service** và đợi trạng thái chuyển sang **Live**.
6. Kiểm tra nhanh bằng cách mở: `https://<ten-backend-cua-ban>.onrender.com/api/health` → trả về `{"ok":true,"mqttConnected":true,...}` là thành công.

> **Lưu ý gói Free trên Render:** Instance miễn phí sẽ tự ngủ sau ~15 phút không có truy cập HTTP (lần mở lại đầu tiên có thể mất ~30–50 giây để khởi động) và ổ đĩa tạm sẽ reset file `database.sqlite` mỗi lần redeploy/restart.

---

## Bước 3: Deploy Frontend lên Vercel (Free)

1. Đăng nhập [https://vercel.com](https://vercel.com) → chọn **Add New...** → **Project**.
2. Import cùng repository GitHub ở Bước 1.
3. Cấu hình Project:
   - **Framework Preset**: `Vite`
   - **Root Directory**: nhấn **Edit** và chọn `frontend`
   - **Build Command**: `npm run build`
   - **Output Directory**: `dist`
4. Mở mục **Environment Variables** và thêm:

| Name | Value |
|---|---|
| `VITE_API_URL` | `https://<ten-backend-cua-ban>.onrender.com` *(không cần dấu `/` ở cuối)* |

5. Nhấn **Deploy** và đợi Vercel cấp đường dẫn (ví dụ: `https://quangbao-led-8x32.vercel.app`).

---

## Bước 4: Khóa CORS đúng domain Vercel & kiểm tra

1. Quay lại Render → chọn Web Service Backend → **Environment** → cập nhật `FRONTEND_URL` thành domain Vercel vừa nhận được (có thể ghi nhiều domain ngăn cách bằng dấu phẩy, ví dụ: `https://quangbao-led-8x32.vercel.app,http://localhost:5173`).
2. Render sẽ tự khởi động lại Backend với cấu hình mới.
3. Mở trang web trên Vercel:
   - Góc trên phải hiện **Realtime OK** (WebSocket kết nối thành công sang Render).
   - Thử gửi lệnh Manual hoặc chạy `npm run simulate` dưới máy local — mạch thật (ESP32-S3) hoặc máy giả lập vẫn dùng chung MQTT broker `broker.hivemq.com` nên đồng bộ trực tiếp với bản deploy trên Vercel + Render.
