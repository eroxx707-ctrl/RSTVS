#include "esp_camera.h"
#include "esp_http_server.h"
#include "esp_timer.h"
#include <HTTPClient.h>
#include <WiFi.h>
#include <WiFiClient.h>
#include <WiFiClientSecure.h>

// ==========================================
// NETWORK & BACKEND CONFIGURATION
// ==========================================
// 2.4 GHz Wi-Fi credentials (ESP32 does not support 5 GHz Wi-Fi)
#ifndef WIFI_SSID
#define WIFI_SSID "Jerry"
#endif
#ifndef WIFI_PASSWORD
#define WIFI_PASSWORD "12345678"
#endif

// Optional backend upload configuration (override here locally or via compiler -D flags)
// Example URL: "http://<YOUR_PC_LAN_IP>:3000/api/camera/upload"
#ifndef RSTVS_BACKEND_UPLOAD_URL
#define RSTVS_BACKEND_UPLOAD_URL ""
#endif
// Must match CAMERA_UPLOAD_TOKEN in railway-system/.env if enabled on the server.
// Do NOT commit a real token to source control.
#ifndef RSTVS_CAMERA_UPLOAD_TOKEN
#define RSTVS_CAMERA_UPLOAD_TOKEN ""
#endif
#ifndef RSTVS_DEVICE_ID
#define RSTVS_DEVICE_ID "ESP32-CAM-01"
#endif

// ==========================================
// HARDWARE PINOUT (AI-Thinker ESP32-CAM)
// ==========================================
// Note: GPIO 12 (MTDI) is a boot strapping pin. Keep the momentary button
// normally open (to GND) and unpressed during power-on/reset.
#define BUTTON_PIN 12
#define LED_PIN 33       // Onboard Red Status LED (Active LOW: LOW=ON, HIGH=OFF)
#define FLASH_LED_PIN 4  // Onboard White Flash LED (Active HIGH)
#define ENABLE_FLASH_ON_CAPTURE 0

// AI-Thinker Camera Module Pins
#define PWDN_GPIO_NUM 32
#define RESET_GPIO_NUM -1
#define XCLK_GPIO_NUM 0
#define SIOD_GPIO_NUM 26
#define SIOC_GPIO_NUM 27
#define Y9_GPIO_NUM 35
#define Y8_GPIO_NUM 34
#define Y7_GPIO_NUM 39
#define Y6_GPIO_NUM 36
#define Y5_GPIO_NUM 21
#define Y4_GPIO_NUM 19
#define Y3_GPIO_NUM 18
#define Y2_GPIO_NUM 5
#define VSYNC_GPIO_NUM 25
#define HREF_GPIO_NUM 23
#define PCLK_GPIO_NUM 22

// ==========================================
// TIMING & NETWORK CONSTANTS
// ==========================================
#define BUTTON_DEBOUNCE_MS 50
#define CAPTURE_COOLDOWN_MS 800
#define WIFI_CONNECT_TIMEOUT_MS 20000
#define WIFI_RECONNECT_INTERVAL_MS 10000
#define HTTP_CONNECT_TIMEOUT_MS 5000
#define HTTP_RESPONSE_TIMEOUT_MS 10000
#define STREAM_FRAME_DELAY_MS 100

#define PART_BOUNDARY "123456789000000000000987654321"
static const char *_STREAM_CONTENT_TYPE =
    "multipart/x-mixed-replace;boundary=" PART_BOUNDARY;
static const char *_STREAM_BOUNDARY = "\r\n--" PART_BOUNDARY "\r\n";
static const char *_STREAM_PART =
    "Content-Type: image/jpeg\r\nContent-Length: %u\r\n\r\n";

// ==========================================
// GLOBAL STATE & SYNCHRONIZATION
// ==========================================
httpd_handle_t camera_httpd = NULL;
httpd_handle_t stream_httpd = NULL;
SemaphoreHandle_t sensor_mutex = NULL;
SemaphoreHandle_t capture_mutex = NULL;

bool camera_ready = false;
uint8_t *last_capture_buf = NULL;
size_t last_capture_len = 0;
unsigned long last_capture_millis = 0;
int last_upload_http_code = 0;
bool last_upload_ok = false;
unsigned long last_capture_completed_ms = 0;
unsigned long last_wifi_retry_ms = 0;

volatile bool button_isr_flag = false;
volatile unsigned long button_isr_ms = 0;
bool button_waiting_release = false;

// ==========================================
// STANDALONE DIAGNOSTIC HTML UI
// ==========================================
const char INDEX_HTML[] = R"rawliteral(
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>RSTVS ESP32-CAM Node</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; text-align: center; background: #111827; color: #f9fafb; margin: 0; padding: 24px; }
    .card { max-width: 680px; margin: 0 auto; background: #1f2937; border-radius: 16px; padding: 24px; box-shadow: 0 12px 30px rgba(0,0,0,0.35); }
    h2 { margin: 0 0 6px; }
    .sub { color: #9ca3af; font-size: 13px; margin-bottom: 18px; }
    .actions { display: flex; flex-wrap: wrap; justify-content: center; gap: 10px; margin-bottom: 16px; }
    button { background: #2563eb; color: #fff; border: none; padding: 11px 18px; font-size: 14px; font-weight: 600; border-radius: 10px; cursor: pointer; }
    button.secondary { background: #374151; }
    button.success { background: #059669; }
    button:disabled { opacity: 0.55; cursor: not-allowed; }
    #status-text { font-size: 13px; color: #93c5fd; min-height: 20px; margin-bottom: 14px; }
    img { width: 100%; max-height: 460px; object-fit: contain; background: #000; border-radius: 12px; border: 1px solid #374151; display: none; }
  </style>
</head>
<body>
  <div class="card">
    <h2>RSTVS ESP32-CAM Edge Node</h2>
    <div class="sub">AI-Thinker OV2640 • Stream Port 81 • Control Port 80</div>
    <div class="actions">
      <button onclick="startStream()">Start Live Stream</button>
      <button class="success" onclick="takeCapture()">Capture &amp; Upload</button>
      <button class="secondary" onclick="loadLatest()">View Latest</button>
      <button class="secondary" onclick="checkHealth()">Health Check</button>
    </div>
    <div id="status-text">Ready</div>
    <img id="preview-img" alt="Camera Feed" />
  </div>
  <script>
    const imgEl = document.getElementById('preview-img');
    const statusEl = document.getElementById('status-text');
    function startStream() {
      imgEl.src = 'http://' + window.location.hostname + ':81/stream?t=' + Date.now();
      imgEl.style.display = 'block';
      statusEl.innerText = 'Streaming live MJPEG on port 81...';
    }
    async function takeCapture() {
      statusEl.innerText = 'Capturing frame and uploading...';
      try {
        const res = await fetch('/capture?format=json&t=' + Date.now(), { cache: 'no-store' });
        const data = await res.json();
        if (!res.ok || data.status !== 'success') throw new Error(data.error || 'Capture failed');
        imgEl.src = '/latest?t=' + Date.now();
        imgEl.style.display = 'block';
        statusEl.innerText = 'Captured ' + data.size + ' bytes (upload HTTP ' + data.upload_status + ')';
      } catch (err) {
        statusEl.innerText = 'Capture error: ' + err.message;
      }
    }
    function loadLatest() {
      imgEl.src = '/latest?t=' + Date.now();
      imgEl.style.display = 'block';
      statusEl.innerText = 'Loaded latest cached capture.';
    }
    async function checkHealth() {
      try {
        const res = await fetch('/health?t=' + Date.now(), { cache: 'no-store' });
        const data = await res.json();
        statusEl.innerText = 'IP: ' + data.ip + ' | RSSI: ' + data.rssi + ' dBm | PSRAM: ' + data.psram + ' | Heap: ' + data.free_heap;
      } catch (err) {
        statusEl.innerText = 'Health check failed';
      }
    }
  </script>
</body>
</html>
)rawliteral";

// ==========================================
// LED HELPERS (Active LOW on GPIO 33)
// ==========================================
static inline void setStatusLed(bool on) {
  digitalWrite(LED_PIN, on ? LOW : HIGH);
}

void blinkStatusLed(int count, int onMs, int offMs) {
  for (int i = 0; i < count; i++) {
    setStatusLed(true);
    vTaskDelay(pdMS_TO_TICKS(onMs));
    setStatusLed(false);
    if (i + 1 < count) {
      vTaskDelay(pdMS_TO_TICKS(offMs));
    }
  }
}

// ==========================================
// MEMORY & CORS HELPERS
// ==========================================
static uint8_t *allocImageBuffer(size_t len) {
  if (psramFound()) {
    uint8_t *ptr = (uint8_t *)ps_malloc(len);
    if (ptr) return ptr;
  }
  return (uint8_t *)malloc(len);
}

static void setCommonHeaders(httpd_req_t *req) {
  httpd_resp_set_hdr(req, "Access-Control-Allow-Origin", "*");
  httpd_resp_set_hdr(req, "Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  httpd_resp_set_hdr(req, "Access-Control-Allow-Headers",
                     "Content-Type, Authorization, X-Camera-Token, Accept");
  httpd_resp_set_hdr(req, "Cache-Control", "no-store, no-cache, must-revalidate");
}

static bool clientWantsJson(httpd_req_t *req) {
  if (req->method == HTTP_POST) {
    return true;
  }
  char query[64] = {0};
  if (httpd_req_get_url_query_str(req, query, sizeof(query)) == ESP_OK) {
    char fmt[16] = {0};
    if (httpd_query_key_value(query, "format", fmt, sizeof(fmt)) == ESP_OK &&
        strcmp(fmt, "json") == 0) {
      return true;
    }
  }
  size_t acceptLen = httpd_req_get_hdr_value_len(req, "Accept");
  if (acceptLen > 0 && acceptLen < 128) {
    char acceptBuf[128] = {0};
    if (httpd_req_get_hdr_value_str(req, "Accept", acceptBuf, sizeof(acceptBuf)) == ESP_OK) {
      if (strstr(acceptBuf, "application/json") != NULL) {
        return true;
      }
    }
  }
  return false;
}

// ==========================================
// CAMERA INITIALIZATION
// ==========================================
bool initCameraWithRetry() {
  camera_config_t config = {};
  config.ledc_channel = LEDC_CHANNEL_0;
  config.ledc_timer = LEDC_TIMER_0;
  config.pin_d0 = Y2_GPIO_NUM;
  config.pin_d1 = Y3_GPIO_NUM;
  config.pin_d2 = Y4_GPIO_NUM;
  config.pin_d3 = Y5_GPIO_NUM;
  config.pin_d4 = Y6_GPIO_NUM;
  config.pin_d5 = Y7_GPIO_NUM;
  config.pin_d6 = Y8_GPIO_NUM;
  config.pin_d7 = Y9_GPIO_NUM;
  config.pin_xclk = XCLK_GPIO_NUM;
  config.pin_pclk = PCLK_GPIO_NUM;
  config.pin_vsync = VSYNC_GPIO_NUM;
  config.pin_href = HREF_GPIO_NUM;
  config.pin_sccb_sda = SIOD_GPIO_NUM;
  config.pin_sccb_scl = SIOC_GPIO_NUM;
  config.pin_pwdn = PWDN_GPIO_NUM;
  config.pin_reset = RESET_GPIO_NUM;

  config.xclk_freq_hz = 10000000;
  config.pixel_format = PIXFORMAT_JPEG;

  if (psramFound()) {
    config.frame_size = FRAMESIZE_SVGA;
    config.jpeg_quality = 12;
    config.fb_count = 2;
    config.fb_location = CAMERA_FB_IN_PSRAM;
    config.grab_mode = CAMERA_GRAB_LATEST;
  } else {
    config.frame_size = FRAMESIZE_QVGA;
    config.jpeg_quality = 12;
    config.fb_count = 1;
    config.fb_location = CAMERA_FB_IN_DRAM;
    config.grab_mode = CAMERA_GRAB_WHEN_EMPTY;
  }

  for (int attempt = 1; attempt <= 3; attempt++) {
    esp_err_t err = esp_camera_init(&config);
    if (err == ESP_OK) {
      sensor_t *s = esp_camera_sensor_get();
      if (s != NULL) {
        s->set_brightness(s, 0);
        s->set_contrast(s, 0);
        s->set_saturation(s, 0);
        s->set_whitebal(s, 1);
        s->set_awb_gain(s, 1);
        s->set_exposure_ctrl(s, 1);
        s->set_gain_ctrl(s, 1);
      }
      Serial.printf("Camera initialized on attempt %d (PSRAM=%s)\n",
                    attempt, psramFound() ? "yes" : "no");
      return true;
    }

    Serial.printf("Camera init attempt %d failed: 0x%x\n", attempt, err);
    esp_camera_deinit();
    if (PWDN_GPIO_NUM >= 0) {
      pinMode(PWDN_GPIO_NUM, OUTPUT);
      digitalWrite(PWDN_GPIO_NUM, HIGH);
      delay(200);
      digitalWrite(PWDN_GPIO_NUM, LOW);
      delay(200);
    }
  }
  return false;
}

// ==========================================
// WIFI CONNECTION & RECONNECT
// ==========================================
void connectWiFiInitial() {
  WiFi.mode(WIFI_STA);
  WiFi.setSleep(false); // Prevent Wi-Fi power save latency spikes on MJPEG/HTTP
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);

  Serial.print("Connecting to Wi-Fi");
  unsigned long startMs = millis();
  bool ledState = false;

  while (WiFi.status() != WL_CONNECTED && (millis() - startMs) < WIFI_CONNECT_TIMEOUT_MS) {
    ledState = !ledState;
    setStatusLed(ledState);
    delay(400);
    Serial.print(".");
  }
  Serial.println();

  if (WiFi.status() == WL_CONNECTED) {
    setStatusLed(false);
    Serial.println("Wi-Fi connected.");
    Serial.print("ESP32-CAM IP Address: ");
    Serial.println(WiFi.localIP());
  } else {
    Serial.println("Initial Wi-Fi connection timed out. Will keep retrying in background.");
    blinkStatusLed(4, 150, 150);
  }
}

void maintainWiFiConnection() {
  if (WiFi.status() == WL_CONNECTED) {
    return;
  }
  unsigned long now = millis();
  if (now - last_wifi_retry_ms < WIFI_RECONNECT_INTERVAL_MS) {
    return;
  }
  last_wifi_retry_ms = now;
  Serial.println("Wi-Fi disconnected. Attempting reconnect...");
  blinkStatusLed(2, 120, 120);
  WiFi.disconnect(false);
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
}

// ==========================================
// BACKEND HTTP UPLOAD
// ==========================================
int uploadImageToBackend(const uint8_t *buf, size_t len) {
  const char *uploadUrl = RSTVS_BACKEND_UPLOAD_URL;
  if (uploadUrl == NULL || strlen(uploadUrl) == 0) {
    return 0; // Upload intentionally disabled
  }
  if (WiFi.status() != WL_CONNECTED) {
    Serial.println("Upload skipped: Wi-Fi disconnected.");
    return -1;
  }

  const bool isHttps = (strncmp(uploadUrl, "https://", 8) == 0);
  int lastCode = -1;

  for (int attempt = 1; attempt <= 2; attempt++) {
    HTTPClient http;
    WiFiClient plainClient;
    WiFiClientSecure secureClient;

    bool begun = false;
    if (isHttps) {
      // Local self-signed dev servers require insecure TLS unless CA pinned
      secureClient.setInsecure();
      begun = http.begin(secureClient, uploadUrl);
    } else {
      begun = http.begin(plainClient, uploadUrl);
    }

    if (!begun) {
      Serial.println("HTTPClient begin() failed for upload URL.");
      return -2;
    }

    http.setConnectTimeout(HTTP_CONNECT_TIMEOUT_MS);
    http.setTimeout(HTTP_RESPONSE_TIMEOUT_MS);
    http.addHeader("Content-Type", "image/jpeg");
    http.addHeader("x-device-id", RSTVS_DEVICE_ID);
    if (strlen(RSTVS_CAMERA_UPLOAD_TOKEN) > 0) {
      http.addHeader("x-camera-token", RSTVS_CAMERA_UPLOAD_TOKEN);
    }

    Serial.printf("Uploading %u bytes to %s (attempt %d)...\n",
                  (unsigned int)len, uploadUrl, attempt);
    lastCode = http.POST((uint8_t *)buf, len);
    http.end();

    if (lastCode >= 200 && lastCode < 300) {
      Serial.printf("Upload succeeded (HTTP %d).\n", lastCode);
      return lastCode;
    }
    Serial.printf("Upload attempt %d failed (code=%d).\n", attempt, lastCode);
    if (lastCode >= 400 && lastCode < 500) {
      break; // Do not retry auth/payload client errors
    }
    vTaskDelay(pdMS_TO_TICKS(250));
  }

  return lastCode;
}

// ==========================================
// MEMORY-SAFE HARDWARE CAPTURE
// ==========================================
bool takeHardwareCapture(const char *triggerSource) {
  if (!camera_ready) {
    Serial.println("Capture rejected: camera not initialized.");
    blinkStatusLed(5, 80, 80);
    return false;
  }

  unsigned long now = millis();
  if (last_capture_completed_ms != 0 && (now - last_capture_completed_ms) < CAPTURE_COOLDOWN_MS) {
    Serial.println("Capture skipped due to cooldown.");
    return last_capture_buf != NULL;
  }

  Serial.printf("Capture triggered (%s)...\n", triggerSource);
  setStatusLed(true);
  if (ENABLE_FLASH_ON_CAPTURE) {
    digitalWrite(FLASH_LED_PIN, HIGH);
  }

  uint8_t *stagedBuf = NULL;
  size_t stagedLen = 0;

  if (xSemaphoreTake(sensor_mutex, pdMS_TO_TICKS(3000)) == pdTRUE) {
    camera_fb_t *fb = esp_camera_fb_get();
    if (fb && fb->buf && fb->len > 0) {
      stagedBuf = allocImageBuffer(fb->len);
      if (stagedBuf) {
        memcpy(stagedBuf, fb->buf, fb->len);
        stagedLen = fb->len;
      } else {
        Serial.println("Out of memory allocating capture staging buffer.");
      }
      esp_camera_fb_return(fb);
    } else {
      if (fb) esp_camera_fb_return(fb);
      Serial.println("esp_camera_fb_get() failed.");
    }
    xSemaphoreGive(sensor_mutex);
  } else {
    Serial.println("Sensor mutex busy (stream timeout).");
  }

  if (ENABLE_FLASH_ON_CAPTURE) {
    digitalWrite(FLASH_LED_PIN, LOW);
  }

  if (!stagedBuf || stagedLen == 0) {
    setStatusLed(false);
    blinkStatusLed(4, 100, 100);
    return false;
  }

  // Create an independent upload copy so /latest never races with upload
  uint8_t *uploadBuf = allocImageBuffer(stagedLen);
  if (uploadBuf) {
    memcpy(uploadBuf, stagedBuf, stagedLen);
  }

  unsigned long stamp = millis();
  if (stamp == 0) stamp = 1;

  if (xSemaphoreTake(capture_mutex, pdMS_TO_TICKS(2000)) == pdTRUE) {
    if (last_capture_buf) {
      free(last_capture_buf);
    }
    last_capture_buf = stagedBuf;
    last_capture_len = stagedLen;
    last_capture_millis = stamp;
    xSemaphoreGive(capture_mutex);
  } else {
    free(stagedBuf);
    if (uploadBuf) free(uploadBuf);
    setStatusLed(false);
    return false;
  }

  int uploadCode = 0;
  if (uploadBuf) {
    uploadCode = uploadImageToBackend(uploadBuf, stagedLen);
    free(uploadBuf);
  } else if (strlen(RSTVS_BACKEND_UPLOAD_URL) > 0) {
    Serial.println("Upload skipped: unable to allocate upload buffer copy.");
    uploadCode = -3;
  }

  if (xSemaphoreTake(capture_mutex, pdMS_TO_TICKS(1000)) == pdTRUE) {
    last_upload_http_code = uploadCode;
    last_upload_ok = (uploadCode >= 200 && uploadCode < 300);
    xSemaphoreGive(capture_mutex);
  }

  last_capture_completed_ms = millis();
  setStatusLed(false);

  if (strlen(RSTVS_BACKEND_UPLOAD_URL) > 0) {
    if (uploadCode >= 200 && uploadCode < 300) {
      blinkStatusLed(2, 70, 70); // Upload OK confirmation
    } else {
      blinkStatusLed(3, 180, 140); // Upload warning
    }
  }

  return true;
}

// ==========================================
// HTTP HANDLERS (PORT 80 & PORT 81)
// ==========================================
static esp_err_t options_handler(httpd_req_t *req) {
  setCommonHeaders(req);
  httpd_resp_set_status(req, "204 No Content");
  return httpd_resp_send(req, NULL, 0);
}

static esp_err_t index_handler(httpd_req_t *req) {
  setCommonHeaders(req);
  httpd_resp_set_type(req, "text/html");
  return httpd_resp_send(req, INDEX_HTML, strlen(INDEX_HTML));
}

static esp_err_t health_handler(httpd_req_t *req) {
  setCommonHeaders(req);
  httpd_resp_set_type(req, "application/json");

  unsigned long capMs = 0;
  size_t capBytes = 0;
  int upCode = 0;
  bool upOk = false;
  if (xSemaphoreTake(capture_mutex, pdMS_TO_TICKS(500)) == pdTRUE) {
    capMs = last_capture_millis;
    capBytes = last_capture_len;
    upCode = last_upload_http_code;
    upOk = last_upload_ok;
    xSemaphoreGive(capture_mutex);
  }

  bool wifiUp = (WiFi.status() == WL_CONNECTED);
  String ipStr = wifiUp ? WiFi.localIP().toString() : "0.0.0.0";
  long rssi = wifiUp ? WiFi.RSSI() : 0;
  bool uploadConfigured = (strlen(RSTVS_BACKEND_UPLOAD_URL) > 0);

  char json[512];
  snprintf(
      json, sizeof(json),
      "{\"status\":\"%s\",\"device_id\":\"%s\",\"camera_ready\":%s,"
      "\"wifi_connected\":%s,\"ip\":\"%s\",\"rssi\":%ld,\"psram\":%s,"
      "\"free_heap\":%lu,\"free_psram\":%lu,\"uptime_ms\":%lu,"
      "\"last_capture\":%lu,\"last_capture_bytes\":%u,"
      "\"upload_configured\":%s,\"last_upload_code\":%d,\"last_upload_ok\":%s}",
      camera_ready ? "ok" : "error",
      RSTVS_DEVICE_ID,
      camera_ready ? "true" : "false",
      wifiUp ? "true" : "false",
      ipStr.c_str(),
      rssi,
      psramFound() ? "true" : "false",
      (unsigned long)ESP.getFreeHeap(),
      (unsigned long)(psramFound() ? ESP.getFreePsram() : 0),
      (unsigned long)millis(),
      capMs,
      (unsigned int)capBytes,
      uploadConfigured ? "true" : "false",
      upCode,
      upOk ? "true" : "false");

  if (!camera_ready) {
    httpd_resp_set_status(req, "503 Service Unavailable");
  }
  return httpd_resp_send(req, json, strlen(json));
}

static esp_err_t status_handler(httpd_req_t *req) {
  setCommonHeaders(req);
  httpd_resp_set_type(req, "application/json");

  unsigned long capMs = 0;
  size_t capBytes = 0;
  int upCode = 0;
  bool upOk = false;
  if (xSemaphoreTake(capture_mutex, pdMS_TO_TICKS(500)) == pdTRUE) {
    capMs = last_capture_millis;
    capBytes = last_capture_len;
    upCode = last_upload_http_code;
    upOk = last_upload_ok;
    xSemaphoreGive(capture_mutex);
  }

  char json[256];
  snprintf(
      json, sizeof(json),
      "{\"status\":\"%s\",\"camera_ready\":%s,\"wifi_connected\":%s,"
      "\"last_capture\":%lu,\"last_capture_bytes\":%u,"
      "\"last_upload_code\":%d,\"last_upload_ok\":%s,\"uptime_ms\":%lu}",
      camera_ready ? "ok" : "error",
      camera_ready ? "true" : "false",
      WiFi.status() == WL_CONNECTED ? "true" : "false",
      capMs,
      (unsigned int)capBytes,
      upCode,
      upOk ? "true" : "false",
      (unsigned long)millis());

  return httpd_resp_send(req, json, strlen(json));
}

static esp_err_t sendLatestCaptureResponse(httpd_req_t *req) {
  setCommonHeaders(req);

  uint8_t *copyBuf = NULL;
  size_t copyLen = 0;

  if (xSemaphoreTake(capture_mutex, pdMS_TO_TICKS(1500)) == pdTRUE) {
    if (last_capture_buf && last_capture_len > 0) {
      copyBuf = allocImageBuffer(last_capture_len);
      if (copyBuf) {
        memcpy(copyBuf, last_capture_buf, last_capture_len);
        copyLen = last_capture_len;
      }
    }
    xSemaphoreGive(capture_mutex);
  }

  if (!copyBuf || copyLen == 0) {
    httpd_resp_set_type(req, "application/json");
    httpd_resp_set_status(req, "404 Not Found");
    const char *msg = "{\"error\":\"No capture available yet\"}";
    return httpd_resp_send(req, msg, strlen(msg));
  }

  httpd_resp_set_type(req, "image/jpeg");
  httpd_resp_set_hdr(req, "Content-Disposition", "inline; filename=\"capture.jpg\"");
  esp_err_t res = httpd_resp_send(req, (const char *)copyBuf, copyLen);
  free(copyBuf);
  return res;
}

static esp_err_t latest_handler(httpd_req_t *req) {
  return sendLatestCaptureResponse(req);
}

static esp_err_t capture_handler(httpd_req_t *req) {
  const bool wantJson = clientWantsJson(req);
  bool ok = takeHardwareCapture("http");

  if (!ok) {
    setCommonHeaders(req);
    httpd_resp_set_type(req, "application/json");
    httpd_resp_set_status(req, camera_ready ? "500 Internal Server Error" : "503 Service Unavailable");
    const char *errMsg = "{\"status\":\"error\",\"error\":\"Failed to capture frame\"}";
    return httpd_resp_send(req, errMsg, strlen(errMsg));
  }

  if (wantJson) {
    setCommonHeaders(req);
    httpd_resp_set_type(req, "application/json");
    unsigned long capMs = 0;
    size_t capBytes = 0;
    int upCode = 0;
    bool upOk = false;
    if (xSemaphoreTake(capture_mutex, pdMS_TO_TICKS(500)) == pdTRUE) {
      capMs = last_capture_millis;
      capBytes = last_capture_len;
      upCode = last_upload_http_code;
      upOk = last_upload_ok;
      xSemaphoreGive(capture_mutex);
    }
    char json[224];
    snprintf(json, sizeof(json),
             "{\"status\":\"success\",\"last_capture\":%lu,\"size\":%u,"
             "\"upload_status\":%d,\"upload_ok\":%s}",
             capMs, (unsigned int)capBytes, upCode, upOk ? "true" : "false");
    return httpd_resp_send(req, json, strlen(json));
  }

  return sendLatestCaptureResponse(req);
}

static esp_err_t stream_handler(httpd_req_t *req) {
  if (!camera_ready) {
    setCommonHeaders(req);
    httpd_resp_set_status(req, "503 Service Unavailable");
    const char *msg = "{\"error\":\"Camera unavailable\"}";
    httpd_resp_set_type(req, "application/json");
    return httpd_resp_send(req, msg, strlen(msg));
  }

  camera_fb_t *fb = NULL;
  esp_err_t res = ESP_OK;
  char part_buf[64];

  res = httpd_resp_set_type(req, _STREAM_CONTENT_TYPE);
  if (res != ESP_OK) return res;
  setCommonHeaders(req);

  while (true) {
    if (xSemaphoreTake(sensor_mutex, pdMS_TO_TICKS(100)) == pdTRUE) {
      fb = esp_camera_fb_get();
      if (!fb) {
        xSemaphoreGive(sensor_mutex);
        vTaskDelay(pdMS_TO_TICKS(100));
        continue;
      }

      res = httpd_resp_send_chunk(req, _STREAM_BOUNDARY, strlen(_STREAM_BOUNDARY));
      if (res == ESP_OK) {
        size_t hlen = snprintf(part_buf, sizeof(part_buf), _STREAM_PART, fb->len);
        res = httpd_resp_send_chunk(req, (const char *)part_buf, hlen);
      }
      if (res == ESP_OK) {
        res = httpd_resp_send_chunk(req, (const char *)fb->buf, fb->len);
      }
      esp_camera_fb_return(fb);
      xSemaphoreGive(sensor_mutex);

      if (res != ESP_OK) break;
      vTaskDelay(pdMS_TO_TICKS(STREAM_FRAME_DELAY_MS));
    } else {
      vTaskDelay(pdMS_TO_TICKS(50));
    }
  }
  return res;
}

void startCameraServer() {
  httpd_config_t config = HTTPD_DEFAULT_CONFIG();
  config.server_port = 80;
  config.stack_size = 8192;
  config.max_uri_handlers = 12;
  config.uri_match_fn = httpd_uri_match_wildcard;

  httpd_uri_t index_uri = {.uri = "/", .method = HTTP_GET, .handler = index_handler, .user_ctx = NULL};
  httpd_uri_t health_uri = {.uri = "/health", .method = HTTP_GET, .handler = health_handler, .user_ctx = NULL};
  httpd_uri_t status_uri = {.uri = "/status", .method = HTTP_GET, .handler = status_handler, .user_ctx = NULL};
  httpd_uri_t latest_uri = {.uri = "/latest", .method = HTTP_GET, .handler = latest_handler, .user_ctx = NULL};
  httpd_uri_t capture_get_uri = {.uri = "/capture", .method = HTTP_GET, .handler = capture_handler, .user_ctx = NULL};
  httpd_uri_t capture_post_uri = {.uri = "/capture", .method = HTTP_POST, .handler = capture_handler, .user_ctx = NULL};
  httpd_uri_t options_uri = {.uri = "/*", .method = HTTP_OPTIONS, .handler = options_handler, .user_ctx = NULL};

  if (httpd_start(&camera_httpd, &config) == ESP_OK) {
    httpd_register_uri_handler(camera_httpd, &index_uri);
    httpd_register_uri_handler(camera_httpd, &health_uri);
    httpd_register_uri_handler(camera_httpd, &status_uri);
    httpd_register_uri_handler(camera_httpd, &latest_uri);
    httpd_register_uri_handler(camera_httpd, &capture_get_uri);
    httpd_register_uri_handler(camera_httpd, &capture_post_uri);
    httpd_register_uri_handler(camera_httpd, &options_uri);
  } else {
    Serial.println("Failed to start control HTTP server on port 80.");
  }

  httpd_config_t stream_config = HTTPD_DEFAULT_CONFIG();
  stream_config.server_port = 81;
  stream_config.ctrl_port = 32769;
  stream_config.stack_size = 8192;

  httpd_uri_t stream_uri = {.uri = "/stream", .method = HTTP_GET, .handler = stream_handler, .user_ctx = NULL};

  if (httpd_start(&stream_httpd, &stream_config) == ESP_OK) {
    httpd_register_uri_handler(stream_httpd, &stream_uri);
  } else {
    Serial.println("Failed to start MJPEG stream HTTP server on port 81.");
  }
}

// ==========================================
// PHYSICAL BUTTON INTERRUPT (DEBOUNCED)
// ==========================================
void IRAM_ATTR onButtonFallingISR() {
  unsigned long now = millis();
  if (now - button_isr_ms > BUTTON_DEBOUNCE_MS) {
    button_isr_flag = true;
    button_isr_ms = now;
  }
}

// ==========================================
// SYSTEM BOOT & MAIN LOOP
// ==========================================
void setup() {
  Serial.begin(115200);
  Serial.setDebugOutput(false);
  delay(200);
  Serial.println("\n=== RSTVS ESP32-CAM Booting ===");

  pinMode(BUTTON_PIN, INPUT_PULLUP);
  pinMode(LED_PIN, OUTPUT);
  setStatusLed(true); // Solid LED ON during boot/init

  pinMode(FLASH_LED_PIN, OUTPUT);
  digitalWrite(FLASH_LED_PIN, LOW);

  sensor_mutex = xSemaphoreCreateMutex();
  capture_mutex = xSemaphoreCreateMutex();

  camera_ready = initCameraWithRetry();
  if (!camera_ready) {
    Serial.println("CRITICAL: Camera initialization failed after retries.");
  }

  connectWiFiInitial();
  startCameraServer();

  attachInterrupt(digitalPinToInterrupt(BUTTON_PIN), onButtonFallingISR, FALLING);

  if (camera_ready && WiFi.status() == WL_CONNECTED) {
    blinkStatusLed(2, 100, 100);
  }
  Serial.println("ESP32-CAM Ready. Port 80 (HTTP API) | Port 81 (/stream)");
}

void loop() {
  if (!camera_ready) {
    // Error heartbeat pattern while keeping /health & /status reachable
    blinkStatusLed(3, 100, 100);
    vTaskDelay(pdMS_TO_TICKS(1500));
    maintainWiFiConnection();
    return;
  }

  maintainWiFiConnection();

  if (button_isr_flag) {
    button_isr_flag = false;
    vTaskDelay(pdMS_TO_TICKS(BUTTON_DEBOUNCE_MS));
    if (digitalRead(BUTTON_PIN) == LOW && !button_waiting_release) {
      button_waiting_release = true;
      takeHardwareCapture("button");
    }
  }

  if (button_waiting_release && digitalRead(BUTTON_PIN) == HIGH) {
    button_waiting_release = false;
  }

  vTaskDelay(pdMS_TO_TICKS(20));
}
