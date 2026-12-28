#ifndef RSTVS_SECRETS_H
#define RSTVS_SECRETS_H

// ==========================================================
// RSTVS ESP32-CAM Configuration Template
// ==========================================================
// Setup Instructions:
//   1. Copy this file to "secrets.h" in the same directory:
//        firmware/esp32-cam/secrets.h
//   2. Replace WIFI_SSID and WIFI_PASSWORD with your 2.4 GHz Wi-Fi.
//   3. Set RSTVS_BACKEND_UPLOAD_URL to your Next.js server IP/port
//      (or set to "" to disable direct backend push and use local pull only).
//   4. Ensure RSTVS_CAMERA_UPLOAD_TOKEN matches CAMERA_UPLOAD_TOKEN
//      in railway-system/.env (if configured on the server).
//
// Note: firmware/esp32-cam/secrets.h is listed in .gitignore.
// ==========================================================

// 2.4 GHz Wi-Fi Credentials (ESP32 does not support 5 GHz Wi-Fi)
#define WIFI_SSID "YOUR_WIFI_SSID"
#define WIFI_PASSWORD "YOUR_WIFI_PASSWORD"

// RSTVS Next.js Backend Upload Endpoint (HTTP POST raw JPEG)
// Example: "http://192.168.1.50:3000/api/camera/upload"
#define RSTVS_BACKEND_UPLOAD_URL "http://192.168.1.50:3000/api/camera/upload"

// Shared device token matching CAMERA_UPLOAD_TOKEN in railway-system/.env
// Sent in HTTP header "x-camera-token". Leave "" if server token is disabled.
#define RSTVS_CAMERA_UPLOAD_TOKEN "YOUR_CAMERA_UPLOAD_TOKEN"

// Device identifier sent in "x-device-id" header and /health output
#define RSTVS_DEVICE_ID "ESP32-CAM-01"

#endif // RSTVS_SECRETS_H
