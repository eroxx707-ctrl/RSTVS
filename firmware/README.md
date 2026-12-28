# RSTVS ESP32-CAM Firmware & Hardware Guide (Phase 5)

This directory contains the production firmware for the **AI-Thinker ESP32-CAM** edge node (`firmware/esp32-cam/esp32-cam.ino`) and a standalone diagnostic web UI (`firmware/web-ui/index.html`).

---

## 1. Quick Setup for Flashing (No `secrets.h` Required)

Default Wi-Fi credentials are defined directly at the top of `firmware/esp32-cam/esp32-cam.ino` (`WIFI_SSID` and `WIFI_PASSWORD`, wrapped in `#ifndef` guards so they can also be overridden via compiler `-D` flags). You do **not** need to create a separate `secrets.h` file.

1. Open `firmware/esp32-cam/esp32-cam.ino` and update if needed:
   - `WIFI_SSID` and `WIFI_PASSWORD` (must be a **2.4 GHz** Wi-Fi network).
   - `RSTVS_BACKEND_UPLOAD_URL`: e.g. `"http://<YOUR_PC_LAN_IP>:3000/api/camera/upload"` (leave `""` to disable push uploads and use direct IP pull only).
   - `RSTVS_CAMERA_UPLOAD_TOKEN`: must match `CAMERA_UPLOAD_TOKEN` in `railway-system/.env` when server token auth is enabled. **Never commit a real token to Git** — pass it at compile time via `-DRSTVS_CAMERA_UPLOAD_TOKEN=\"...\"` (see `arduino-cli` example below) or set it only locally before flashing.
   - `RSTVS_DEVICE_ID`: optional identifier (default `"ESP32-CAM-01"`).

---

## 2. Flashing Instructions (AI-Thinker ESP32-CAM)

### Using Arduino IDE (2.x)
1. Install the **ESP32 by Espressif Systems** board package via **Boards Manager** (`https://espressif.github.io/arduino-esp32/package_esp32_index.json`).
2. Open `firmware/esp32-cam/esp32-cam.ino` in Arduino IDE.
3. Select **Tools -> Board -> esp32 -> AI Thinker ESP32-CAM**.
4. Recommended Board Settings:
   - **Flash Frequency**: `80MHz` (or `40MHz` if unstable)
   - **Partition Scheme**: `Huge APP (3MB No OTA/1MB SPIFFS)`
   - **PSRAM**: `Enabled` (if option is shown)
5. Wire the USB-to-TTL (FTDI / CP2102) programmer at **3.3V logic**:
   - Programmer `TX` -> ESP32-CAM `U0R` (`GPIO 3`)
   - Programmer `RX` -> ESP32-CAM `U0T` (`GPIO 1`)
   - Programmer `GND` -> ESP32-CAM `GND`
   - Power ESP32-CAM `5V` pin from a stable **5V / 2A** supply (do not power via `3V3` during Wi-Fi/camera operation).
   - **Enter Bootloader / Flash Mode**: Jumper **`GPIO 0` to `GND`**, then press the ESP32-CAM **RST** button (or power cycle).
6. Select the COM port and click **Upload**.
7. **Exit Flash Mode**: Remove the **`GPIO 0` to `GND`** jumper and press **RST**.
8. Open **Serial Monitor** at `115200` baud to read the assigned IPv4 address (`ESP32-CAM IP Address: ...`).

### Using `arduino-cli`
```powershell
arduino-cli core update-index --additional-urls https://espressif.github.io/arduino-esp32/package_esp32_index.json
arduino-cli core install esp32:esp32 --additional-urls https://espressif.github.io/arduino-esp32/package_esp32_index.json
arduino-cli compile --fqbn esp32:esp32:esp32cam firmware/esp32-cam
# Optional: pass backend URL / token securely at compile time without hardcoding in source:
# arduino-cli compile --fqbn esp32:esp32:esp32cam --build-property 'compiler.cpp.extra_flags=-DRSTVS_BACKEND_UPLOAD_URL="http://192.168.1.50:3000/api/camera/upload" -DRSTVS_CAMERA_UPLOAD_TOKEN="your-token"' firmware/esp32-cam
arduino-cli upload -p COMx --fqbn esp32:esp32:esp32cam firmware/esp32-cam
```

---

## 3. Pin Configuration (AI-Thinker ESP32-CAM)

| Function | GPIO / Pin | Direction / Mode | Notes |
| :--- | :--- | :--- | :--- |
| **Push-Button Trigger** | `GPIO 12` | `INPUT_PULLUP` + `FALLING` ISR | Connect momentary switch between `GPIO 12` and `GND`. **Do not hold button pressed during power-on/reset** (`GPIO 12` is MTDI flash voltage strapping pin). |
| **Status LED (Red)** | `GPIO 33` | `OUTPUT` (Active **LOW**) | Onboard red LED on back of AI-Thinker board (`LOW` = ON, `HIGH` = OFF). |
| **Flash LED (White)** | `GPIO 4` | `OUTPUT` (Active **HIGH**) | Kept OFF by default (`ENABLE_FLASH_ON_CAPTURE 0`). |
| **Power Supply** | `5V` / `GND` | Power Input | Requires stable 5V, 2A+ supply (recommended `>=1000uF` capacitor across `5V` and `GND` to prevent brownout resets). |
| **OV2640 Camera Bus** | `PWDN=32`, `XCLK=0`, `SIOD=26`, `SIOC=27`, `Y9=35`, `Y8=34`, `Y7=39`, `Y6=36`, `Y5=21`, `Y4=19`, `Y3=18`, `Y2=5`, `VSYNC=25`, `HREF=23`, `PCLK=22` | Internal Camera | Standard AI-Thinker OV2640 pin mapping. `RESET` is `-1` (unused). |

### Status LED Indications
- **Solid ON during boot**: Initializing camera and connecting to Wi-Fi.
- **Slow toggle (~400ms) on boot**: Connecting to Wi-Fi (`WIFI_CONNECT_TIMEOUT_MS = 20s`).
- **2 short blinks after boot**: Camera initialized and Wi-Fi connected; ready.
- **OFF (idle)**: Ready and waiting for button press or HTTP request.
- **Solid ON during capture + 2 quick blinks**: Capture succeeded and backend upload returned `2xx`.
- **Solid ON during capture + 3 medium blinks**: Local capture succeeded, but backend upload failed or timed out (direct `/latest` pull still works).
- **3 rapid blinks repeating every 1.5s**: Camera initialization error (check ribbon cable seating and 5V power supply).

---

## 4. ESP32-CAM HTTP & Streaming API

### Control Server (`http://<ESP32_IP>:80`)
- `GET /` — Built-in HTML diagnostic UI (live stream preview, capture & upload, latest image, health).
- `GET /health` — Full JSON diagnostics:
  ```json
  {
    "status": "ok",
    "device_id": "ESP32-CAM-01",
    "camera_ready": true,
    "wifi_connected": true,
    "ip": "192.168.1.42",
    "rssi": -54,
    "psram": true,
    "free_heap": 248320,
    "free_psram": 4012040,
    "uptime_ms": 18240,
    "last_capture": 15210,
    "last_capture_bytes": 28412,
    "upload_configured": true,
    "last_upload_code": 200,
    "last_upload_ok": true
  }
  ```
  Returns HTTP `503` if `camera_ready` is `false`.
- `GET /status` — Compact JSON status polled by the RSTVS TTR Dashboard (`last_capture` timestamp, `camera_ready`, `wifi_connected`, `last_capture_bytes`, `last_upload_code`, `last_upload_ok`, `uptime_ms`).
- `GET /latest` — Returns the most recent captured JPEG (`Content-Type: image/jpeg`, `Cache-Control: no-store`), or HTTP `404` JSON `{"error":"No capture available yet"}` before the first capture.
- `GET /capture` / `POST /capture` — Acquires `sensor_mutex`, captures a JPEG frame, stores it in PSRAM/heap under `capture_mutex`, uploads to `RSTVS_BACKEND_UPLOAD_URL` (if configured), and returns:
  - **JPEG** (`image/jpeg`) for standard `GET /capture`, or
  - **JSON** (`{"status":"success","last_capture":...,"size":...,"upload_status":200,"upload_ok":true}`) when called via `POST /capture`, `GET /capture?format=json`, or `Accept: application/json`.
- `OPTIONS /*` — CORS preflight support (`204 No Content`).

### MJPEG Stream Server (`http://<ESP32_IP>:81`)
- `GET /stream` — Continuous `multipart/x-mixed-replace;boundary=123456789000000000000987654321` JPEG stream (~10 FPS paced with `100ms` delay) with CORS headers. Yields `sensor_mutex` cleanly when `/capture` or the physical button runs.

---

## 5. RSTVS Next.js Backend Camera Contract

- **Upload Endpoint**: `POST /api/camera/upload` (alias rewrite: `POST /train1/upload_only.php`)
  - **Auth**: `x-camera-token: <CAMERA_UPLOAD_TOKEN>` header (or `Authorization: Bearer <token>`, or an authenticated TTR session cookie).
  - **Body**: Raw JPEG binary payload (`Content-Type: image/jpeg` or `application/octet-stream`), validated for JPEG magic bytes (`FF D8 FF`) and `<= 2 MB`.
  - **Persistence**: Atomically saved to protected private storage (`private_uploads/camera/esp32_latest.jpg` + monotonic `.meta.json` sidecar) — **never exposed in `public/`**.
- **Latest Capture Metadata Endpoint**: `GET /api/camera/latest` (TTR session required)
  - Returns `{ success: true, imageUrl: "/api/camera/latest/image?t=<timestamp>", timestamp, capturedAt, sizeBytes, deviceId, ageMs, stale, defaultCameraIp }`.
- **Latest Capture Image Endpoint**: `GET /api/camera/latest/image` (TTR session required)
  - Streams `image/jpeg` from protected storage with `Cache-Control: private, no-store` and `X-Content-Type-Options: nosniff`.
- **TTR Dashboard Modes** (`app/dashboard/ttr/page.tsx`):
  - **Direct ESP32-CAM IP**: Streams `:81/stream`, triggers `:80/capture`, polls `:80/status` (with reboot & disconnect/reconnect detection), pulls `:80/latest`.
  - **Backend Uplink**: Polls `/api/camera/latest` (ignoring stale or pre-existing captures) and fetches `/api/camera/latest/image` for frames pushed by the physical ESP32-CAM push-button via `/api/camera/upload`.

---

## 6. Known Limitations

- **2.4 GHz Wi-Fi Only**: ESP32 hardware does not support 5 GHz Wi-Fi networks.
- **Browser Mixed-Content Rule**: Direct browser access to `http://<ESP32_IP>:80` / `:81` works when the RSTVS Next.js app is served over `http://` (e.g., `npm run dev` on `http://localhost:3000`). When the Next.js app is served over `https://` (`https-server.mjs`), browsers block plain `http://` requests to LAN IPs; in HTTPS deployments, use **Backend Uplink (`/api/camera/latest`)** mode or set `RSTVS_BACKEND_UPLOAD_URL` to the backend endpoint.
- **Self-Signed HTTPS Certificates**: If `RSTVS_BACKEND_UPLOAD_URL` uses `https://` with a self-signed dev certificate, the firmware uses `WiFiClientSecure::setInsecure()`; for production HTTPS, pin the server CA certificate.
- **Physical Hardware Verification**: Compilation is verified via `arduino-cli` (`esp32:esp32:esp32cam`), and RSTVS backend/dashboard contracts are verified via integration tests; physical OV2640 sensor capture, Wi-Fi RF throughput, brownout immunity, and tactile button bounce behavior must be validated on actual AI-Thinker ESP32-CAM hardware.
