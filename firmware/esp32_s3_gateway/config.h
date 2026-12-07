/*
 * Cau hinh Wi-Fi, MQTT va chan UART cho ESP32-S3 Gateway
 * Thay doi thong tin Wi-Fi / MQTT tai day truoc khi nap code.
 */

#ifndef CONFIG_H
#define CONFIG_H

// --- Cau hinh Wi-Fi ---
#define WIFI_SSID           "Duong Phu"
#define WIFI_PASS           "12356789"

// --- Cau hinh MQTT Broker ---
#define MQTT_BROKER         "broker.hivemq.com"
#define MQTT_PORT           1883
#define MQTT_TOPIC_PREFIX   "quangbao_esp32s3_duongphu/"

// --- Cau hinh UART1 ket noi Arduino Uno ---
#define UART_RX_PIN         8     // Nhan tu Arduino D3 (TX 5V) QUA CAU PHAN AP 1k/2k!
#define UART_TX_PIN         9     // Noi truc tiep vao Arduino D4 (RX)
#define UART_BAUD           9600

// --- Chu ky thu ket noi lai & heartbeat (non-blocking) ---
#define RECONNECT_INTERVAL_MS   5000UL   // Thu ket noi lai MQTT moi 5 giay
#define WIFI_RETRY_INTERVAL_MS  15000UL  // Thu goi lai WiFi.begin moi 15 giay (tranh cat ngang DHCP)
#define HEARTBEAT_INTERVAL_MS   15000UL  // Gui heartbeat len MQTT moi 15 giay de giu trang thai Online

#endif // CONFIG_H
