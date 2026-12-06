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

// --- Chu ky thu ket noi lai (non-blocking) ---
#define RECONNECT_INTERVAL_MS 5000UL

#endif // CONFIG_H
