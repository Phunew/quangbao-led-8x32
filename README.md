# Hệ thống hiển thị ma trận đèn quang báo 8×32 (IoT Full-Stack)

Dự án điều khiển và giám sát bảng đèn quang báo LED ma trận 8×32 (4 module MAX7219 nối tiếp) theo thời gian thực qua MQTT, hỗ trợ cảm biến môi trường DHT11, nút bấm vật lý, chế độ tự động (lời chào theo khung giờ, đồng hồ HH:MM, nhiệt độ/độ ẩm, giá vàng SJC/DOJI, cảnh báo quá nhiệt) và giao diện Web quản trị tiếng Việt kèm bộ mô phỏng LED 8×32.

---

## 1. Kiến trúc hệ thống

```text
Arduino Uno (MAX7219 8x32 + DHT11 + 2 nút bấm)
        ▲
        │ UART 9600 bps (SoftwareSerial D4/D3 <-> ESP32 GPIO9/GPIO8)
        ▼
ESP32-S3 Gateway (Wi-Fi + MQTT Client + LWT)
        ▲
        │ MQTT (broker.hivemq.com:1883, prefix: quangbao_esp32s3_duongphu/)
        ▼
Backend Node.js (Express + mqtt + socket.io + node-cron + SQLite)
        ▲
        │ HTTP REST API + WebSocket (Socket.IO)
        ▼
Frontend React + Vite (Mô phỏng LED 8x32 + Manual + Auto + Dashboard)
```

### Cấu trúc thư mục

```text
D:\Hoc Ki 1_2026-2027\IOT\BTL\
├── firmware/
│   ├── arduino_uno_led/
│   │   └── arduino_uno_led.ino          # Firmware Arduino Uno (LED 8x32, DHT11, 2 nút bấm)
│   └── esp32_s3_gateway/
│       ├── config.h                     # Cấu hình Wi-Fi, MQTT broker, topic prefix, chân UART
│       └── esp32_s3_gateway.ino         # Firmware ESP32-S3 chuyển tiếp 2 chiều MQTT <-> UART
├── backend/
│   ├── src/
│   │   ├── server.js                    # Điểm khởi chạy Express + Socket.IO
│   │   ├── db.js                        # SQLite (node:sqlite) -> backend/database.sqlite
│   │   ├── routes/api.js                # REST API (manual, auto, scenarios, gold, logs, stats)
│   │   ├── services/controller.js       # Bộ điều phối MQTT, Auto cron, nút cứng, đồng bộ trạng thái
│   │   ├── services/goldService.js      # Lấy giá vàng VN (SJC/DOJI) + cơ chế dự phòng stale
│   │   └── utils/text.js                # Bỏ dấu tiếng Việt -> ASCII IN HOA, múi giờ VN
│   ├── tools/
│   │   └── simulate-device.js           # Công cụ giả lập ESP32 + Arduino + DHT11 + nút bấm
│   ├── .env / .env.example              # Biến môi trường Backend
│   └── database.sqlite                  # Cơ sở dữ liệu SQLite (tự tạo khi chạy)
├── frontend/                            # Ứng dụng React + Vite (giao diện tiếng Việt)
├── start.bat                            # Script nhấp đúp khởi chạy nhanh trên Windows
└── README.md
```

---

## 2. Sơ đồ nối dây phần cứng

### A. Arduino Uno ↔ LED MAX7219 4-in-1 (FC16_HW)

| Chân trên MAX7219 4-in-1 | Chân trên Arduino Uno | Ghi chú |
|---|---|---|
| `VCC` | `5V` (hoặc nguồn ngoài 5V ≥ 2A) | **Khuyến nghị cấp nguồn 5V riêng** nếu bật độ sáng cao (`b >= 10`) để tránh sụt áp làm treo Arduino |
| `GND` | `GND` | Phải **nối chung GND** giữa nguồn ngoài, MAX7219, Arduino Uno và ESP32-S3 |
| `DIN` | `D8` | Software SPI Data (`MD_Parola`) |
| `CS / LOAD` | `D9` | Software SPI Chip Select |
| `CLK` | `D10` | Software SPI Clock |

### B. Arduino Uno ↔ DHT11 & 2 nút bấm vật lý

| Linh kiện | Chân linh kiện | Chân trên Arduino Uno | Ghi chú |
|---|---|---|---|
| Cảm biến `DHT11` | `VCC` | `5V` | Nguồn 5V |
| Cảm biến `DHT11` | `GND` | `GND` | Mass chung |
| Cảm biến `DHT11` | `DATA` | `D2` | Đọc chu kỳ 5 giây (không chặn vòng lặp) |
| Nút bấm 1 (`MODE`) | 1 chân nút | `D5` | Dùng `INPUT_PULLUP` (nhấn nối GND) -> `TOGGLE_MODE` |
| Nút bấm 1 (`MODE`) | Chân còn lại | `GND` | Chống dội 200ms |
| Nút bấm 2 (`ACTION`) | 1 chân nút | `D6` | Dùng `INPUT_PULLUP`: bấm ngắn -> `NEXT_SCENARIO`, giữ ≥ 1.5s -> `TOGGLE_POWER` |
| Nút bấm 2 (`ACTION`) | Chân còn lại | `GND` | Chống dội 200ms |

### C. Arduino Uno ↔ ESP32-S3 (UART 9600 bps)

| Arduino Uno (mức logic 5V) | Mạch chuyển mức | ESP32-S3 (mức logic 3.3V) | Ghi chú |
|---|---|---|---|
| `D3` (SoftwareSerial `TX`, 5V) | **QUA CẦU PHÂN ÁP 1kΩ / 2kΩ** | `GPIO8` (`Serial1 RX`, 3.3V) | **BẮT BUỘC dùng cầu phân áp** để hạ 5V xuống ~3.33V, tránh cháy chân GPIO8 của ESP32-S3 |
| `D4` (SoftwareSerial `RX`) | Nối trực tiếp | `GPIO9` (`Serial1 TX`, 3.3V) | Mức HIGH 3.3V đủ ngưỡng nhận logic HIGH của Arduino Uno |
| `GND` | Nối trực tiếp | `GND` | **BẮT BUỘC nối chung GND** để truyền UART ổn định |

> **Cách đấu cầu phân áp 1kΩ / 2kΩ cho đường `Arduino D3 -> ESP32 GPIO8`:**
> ```text
> Arduino D3 (5V) ──[ 1kΩ ]──┬──> ESP32-S3 GPIO8 (~3.33V)
>                            │
>                         [ 2kΩ ]
>                            │
>                           GND (chung)
> ```

---

## 3. Thư viện & nạp Firmware (Arduino IDE)

### Danh sách thư viện cần cài trong Library Manager

| Bo mạch | Thư viện cần cài | Tác giả / Ghi chú |
|---|---|---|
| Arduino Uno | `MD_Parola` | MajicDesigns |
| Arduino Uno | `MD_MAX72XX` | MajicDesigns (dùng `FC16_HW`) |
| Arduino Uno | `DHT sensor library` | Adafruit |
| Arduino Uno | `Adafruit Unified Sensor` | Adafruit (phụ thuộc của DHT) |
| ESP32-S3 | `PubSubClient` | Nick O'Leary (đã gọi `setBufferSize(512)`) |
| ESP32-S3 | `ArduinoJson` | Benoit Blanchon (tương thích cả v6 và v7) |

### Chọn Board khi nạp
- **Arduino Uno**: `Tools -> Board -> Arduino AVR Boards -> Arduino Uno`, mở file `firmware/arduino_uno_led/arduino_uno_led.ino`.
- **ESP32-S3**: Cài gói board `esp32 by Espressif Systems`, chọn `Tools -> Board -> esp32 -> ESP32S3 Dev Module`, mở file `firmware/esp32_s3_gateway/esp32_s3_gateway.ino`.

### Đổi thông tin Wi-Fi / MQTT Broker
Mở file `firmware/esp32_s3_gateway/config.h` và chỉnh các hằng số:
```cpp
#define WIFI_SSID           "Duong Phu"
#define WIFI_PASS           "12356789"
#define MQTT_BROKER         "broker.hivemq.com"
#define MQTT_PORT           1883
#define MQTT_TOPIC_PREFIX   "quangbao_esp32s3_duongphu/"
```
Nếu đổi `MQTT_TOPIC_PREFIX` hoặc broker, hãy cập nhật tương ứng trong file `backend/.env`.

---

## 4. Hướng dẫn cài đặt và chạy hệ thống

### Cách 1: Khởi động nhanh bằng `start.bat` (Khuyến nghị trên Windows)
1. Nhấp đúp chuột vào file `start.bat` ở thư mục gốc dự án.
2. Script sẽ tự động:
   - Tạo `D:\tmp` và `D:\npm-cache`, chuyển toàn bộ `TEMP`, `TMP`, `npm_config_cache` sang ổ D.
   - Cài đặt `node_modules` cho `backend` và `frontend` (nếu chưa có).
   - Mở 2 cửa sổ chạy song song Backend (`http://localhost:3001`) và Frontend (`http://localhost:5173`).
   - Tự động mở trình duyệt web vào `http://localhost:5173`.

### Cách 2: Chạy thủ công qua PowerShell (toàn bộ cache trên ổ D)
```powershell
New-Item -ItemType Directory -Force -Path "D:\tmp", "D:\npm-cache" | Out-Null
$env:TEMP = "D:\tmp"
$env:TMP = "D:\tmp"
$env:npm_config_cache = "D:\npm-cache"

# Cài đặt và chạy Backend
cd "D:\Hoc Ki 1_2026-2027\IOT\BTL\backend"
npm install --cache "D:\npm-cache"
npm start

# Mở cửa sổ mới - Cài đặt và chạy Frontend
cd "D:\Hoc Ki 1_2026-2027\IOT\BTL\frontend"
npm install --cache "D:\npm-cache"
npm run dev
```

### Chạy công cụ giả lập thiết bị (khi chưa có phần cứng)
```powershell
cd "D:\Hoc Ki 1_2026-2027\IOT\BTL\backend"
npm run simulate
```
Trong cửa sổ giả lập, gõ phím rồi nhấn `Enter` để mô phỏng phần cứng:
- `1`: Nút D5 (`TOGGLE_MODE`)
- `2`: Nút D6 bấm ngắn (`NEXT_SCENARIO`)
- `3`: Nút D6 giữ ≥ 1.5s (`TOGGLE_POWER`)
- `h`: Giả lập nhiệt độ cao `38.5°C` để kiểm thử cảnh báo quá nhiệt
- `n`: Đưa nhiệt độ về `28.5°C`
- `q`: Thoát (gửi LWT offline)

---

## 5. Giao thức MQTT & Danh sách API

### Giao thức JSON 1 dòng (kết thúc `\n` trên UART)
- **Lệnh hiển thị** (`quangbao_esp32s3_duongphu/command`):
  ```json
  {"p":1,"t":"XIN CHAO","e":"SL","s":50,"b":8}
  ```
  - `p`: `1` (bật) / `0` (tắt)
  - `t`: chuỗi ASCII IN HOA, tối đa 100 ký tự
  - `e`: hiệu ứng (`SL`, `SR`, `ST`, `FD`, `WP`, `OP`)
  - `s`: tốc độ `1..100`
  - `b`: độ sáng `0..15`
- **Trạng thái thiết bị** (`quangbao_esp32s3_duongphu/status`, retained + LWT `{"online":false}`): `{"online":true}` / `{"online":true,"ack":true}`
- **Cảm biến DHT11** (`quangbao_esp32s3_duongphu/sensor`): `{"type":"sensor","temp":28.5,"hum":65.0}`
- **Nút bấm vật lý** (`quangbao_esp32s3_duongphu/button`): `{"type":"button","action":"TOGGLE_MODE"|"NEXT_SCENARIO"|"TOGGLE_POWER"}`

### REST API Backend (`http://localhost:3001/api`)

| Phương thức | Endpoint | Mô tả |
|---|---|---|
| `GET` | `/api/health` | Kiểm tra tình trạng Backend, kết nối MQTT và thiết bị |
| `GET` | `/api/state` | Lấy toàn bộ trạng thái hệ thống, cảm biến, giá vàng, kịch bản |
| `POST` | `/api/mode` | Chuyển chế độ `MANUAL` hoặc `AUTO` |
| `POST` | `/api/manual` | Gửi lệnh Manual (hoặc áp dụng `scenario_id`) |
| `GET` / `POST` | `/api/auto-config` | Đọc / lưu cấu hình chế độ Tự động (4 khung giờ, ngưỡng nhiệt, hiệu ứng) |
| `POST` | `/api/gold/refresh` | Cập nhật ngay giá vàng Việt Nam từ các nguồn cấu hình trong `.env` |
| `GET`/`POST`/`PUT`/`DELETE` | `/api/scenarios`, `/api/scenarios/:id` | Quản lý danh sách kịch bản hiển thị |
| `GET` | `/api/logs` | Truy vấn `activity_logs` (hỗ trợ lọc `source`, `mode`, `from`, `to` và phân trang `page`, `limit`) |
| `GET` | `/api/stats` | Thống kê số lượt thay đổi theo nguồn (`WEB`, `HARDWARE_BUTTON`, `AUTO`) và theo ngày |

### Sự kiện WebSocket (Socket.IO)
- `state`: trạng thái đầy đủ mỗi khi có thay đổi
- `sensor`: nhiệt độ & độ ẩm cập nhật realtime mỗi 5 giây
- `device`: trạng thái kết nối Online / Offline của thiết bị
- `log`: bản ghi `activity_logs` mới nhất vừa được ghi vào SQLite
