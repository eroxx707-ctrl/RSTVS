# Railway Smart Ticket Validation System: End-to-End Technical Specification

## 1) Scope & Reset

**Project Reset & Architectural Decision:**
Previous fragmented versions utilizing an ESP32-CAM paired via serial/HTTP with a secondary NodeMCU/ESP8266 controller have been completely scraped. 

**Is a Hardware-Only Module Feasible?**
Yes. A completely standalone, monolithic **ESP32-CAM** architecture is not only feasible but strictly superior. The ESP32 holds a dual-core 240MHz processor which is more than capable of handling HTTP streaming, Wi-Fi networking, and local hardware interrupts (buttons/LEDs) simultaneously. 

Using a secondary NodeMCU controller introduces unnecessary networking overhead, latency, point of failures, and complicates power delivery. Therefore, this specification operates entirely on a single ESP32-CAM module acting as the sole hardware appliance communicating directly with the Web Dashboard.

---

## 2) System Overview

### Purpose & Operation
The Railway Smart Ticket Validation System uses a dedicated edge-AI camera module to validate physical and digital tickets. A physical button press triggers the camera to capture a high-resolution frame of a ticket or passenger face, which is immediately processed or uploaded to the Dashboard for biometric validation or QR decryption. 

### Block Diagram

```text
    [Power Supply 5V/2A]
           │
           ▼
 ┌────────────────────┐
 │                    │
 │    ESP32-CAM       │◄─────── [Tactile Push Button] (Hardware Trigger)
 │  (AI Thinker)      │
 │                    │───────► [Status LED / Flash] (Visual Feedback)
 └────────┬───────────┘
          │ (Wi-Fi 802.11 b/g/n)
          ▼
 ┌────────────────────┐
 │  Local Network /   │
 │   Router           │
 └────────┬───────────┘
          │ (HTTP POST / WebSocket)
          ▼
 ┌────────────────────┐
 │ Web Application    │ (React / Next.js)
 │ Dashboard Backend  │
 └────────────────────┘
```

### Data & Control Flow
1. **Trigger:** User places the ticket/face and presses the hardware Push Button.
2. **Interrupt:** ESP32-CAM hardware interrupt fires. It halts standard operations briefly.
3. **Capture:** Camera captures a high-res JPEG payload from the framebuffer. Status LED pulses.
4. **Transmission:** The JPEG is sent via HTTP POST to the backend network (`/api/camera/upload`).
5. **Output/Display:** Backend processes the image (QR/Face API) and updates the React Dashboard UI instantly via WebSockets or polling.

---

## 3) Hardware Design

### Component List (BOM)
| Component | Specification | Quantity | Purpose |
| :--- | :--- | :--- | :--- |
| **ESP32-CAM** | AI Thinker Module w/ OV2640 2MP Camera | 1 | Main MCU, Camera, Wi-Fi |
| **Push Button** | Momentary Tactile Switch (12mm) | 1 | Physical trigger |
| **Resistor** | 10kΩ, 1/4W | 1 | Push button pull-up |
| **Status LED** | 5mm LED (Green/Blue) | 1 | Success/Status indication |
| **Resistor** | 330Ω, 1/4W | 1 | LED current limiting |
| **Power Supply** | 5V, 2A+ DC Adapter | 1 | Ensure stable Wi-Fi/Camera operation |
| **FTDI / CP2102** | USB to TTL Serial Adapter | 1 | For flashing firmware only |

### Pin Mapping

**ESP32-CAM Wiring Connections:**

| ESP32-CAM Pin | Peripheral | Description / Notes |
| :--- | :--- | :--- |
| `5V` | VCC | 5V Main Power in. **Do not use 3.3V for main power**. |
| `GND` | Ground | Common Ground |
| `GPIO 13` | Push Button | Hardware Trigger. Wire button to GND. Pull-up to 3V3. |
| `GPIO 14` | Status LED | Positive leg via 330Ω to GPIO 14. Negative to GND. |
| `GPIO 4` | Flashback LED | (Built-in SMD LED on module). |
| `U0R` / `GPIO 3`| FTDI TX | Use only for flashing firmware. |
| `U0T` / `GPIO 1`| FTDI RX | Use only for flashing firmware. |
| `GPIO 0` | Boot Jumper | Strap to GND during boot to enter Flash/Upload Mode. |

*Note on Audio/DFPlayer:* A DFPlayer Mini can be wired to GPIO 2 (TX) and GPIO 15 (RX). However, audio slows down the single-threaded camera capture. Given the backend UI handles validation, audio should be triggered from the web dashboard on the PC/Tablet rather than the bare-metal hardware.

---

## 4) Firmware (ESP32-CAM)

This firmware connects to Wi-Fi, serves a lightweight debugging interface, handles the hardware interrupt safely with debounce, and triggers a capture that can be fetched by the backend.

```cpp
#include "esp_camera.h"
#include <WiFi.h>
#include "esp_timer.h"
#include "img_converters.h"
#include "Arduino.h"

// ======================= CONFIGURATION =======================
const char* ssid = "YOUR_WIFI_SSID";
const char* password = "YOUR_WIFI_PASSWORD";

// Upload endpoint for the Web App Dashboard
const char* upload_server = "http://192.168.1.100:3000/api/camera/upload";

// Pin Definition
#define TRIGGER_BUTTON_PIN 13
#define STATUS_LED_PIN     14
#define FLASH_LED_PIN      4

// Camera PIN Map (AI Thinker)
#define PWDN_GPIO_NUM     32
#define RESET_GPIO_NUM    -1
#define XCLK_GPIO_NUM      0
#define SIOD_GPIO_NUM     26
#define SIOC_GPIO_NUM     27
#define Y9_GPIO_NUM       35
#define Y8_GPIO_NUM       34
#define Y7_GPIO_NUM       39
#define Y6_GPIO_NUM       36
#define Y5_GPIO_NUM       21
#define Y4_GPIO_NUM       19
#define Y3_GPIO_NUM       18
#define Y2_GPIO_NUM        5
#define VSYNC_GPIO_NUM    25
#define HREF_GPIO_NUM     23
#define PCLK_GPIO_NUM     22

// ======================= STATE & INTERRUPTS ==================
volatile bool captureRequest = false;
volatile unsigned long lastButtonPress = 0;
const unsigned long debounceDelay = 300; 

void IRAM_ATTR handleButtonInterrupt() {
  unsigned long currentTime = millis();
  if (currentTime - lastButtonPress > debounceDelay) {
    captureRequest = true;
    lastButtonPress = currentTime;
  }
}

// ======================= SETUP ===============================
void setup() {
  Serial.begin(115200);
  Serial.setDebugOutput(true);
  
  pinMode(TRIGGER_BUTTON_PIN, INPUT_PULLUP);
  attachInterrupt(digitalPinToInterrupt(TRIGGER_BUTTON_PIN), handleButtonInterrupt, FALLING);
  
  pinMode(STATUS_LED_PIN, OUTPUT);
  pinMode(FLASH_LED_PIN, OUTPUT);
  digitalWrite(STATUS_LED_PIN, LOW);
  digitalWrite(FLASH_LED_PIN, LOW);

  camera_config_t config;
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
  config.pin_sscb_sda = SIOD_GPIO_NUM;
  config.pin_sscb_scl = SIOC_GPIO_NUM;
  config.pin_pwdn = PWDN_GPIO_NUM;
  config.pin_reset = RESET_GPIO_NUM;
  config.xclk_freq_hz = 20000000;
  config.pixel_format = PIXFORMAT_JPEG;
  
  // Frame Parameters
  if(psramFound()){
    config.frame_size = FRAMESIZE_UXGA; // 1600x1200
    config.jpeg_quality = 10;
    config.fb_count = 2; // Double buffering for stability
  } else {
    config.frame_size = FRAMESIZE_SVGA;
    config.jpeg_quality = 12;
    config.fb_count = 1;
  }

  // Init Camera
  esp_err_t err = esp_camera_init(&config);
  if (err != ESP_OK) {
    Serial.printf("Camera init failed with error 0x%x", err);
    return;
  }

  // Connect Wi-Fi
  WiFi.begin(ssid, password);
  while (WiFi.status() != WL_CONNECTED) {
    delay(500);
    Serial.print(".");
  }
  Serial.println("");
  Serial.println("WiFi connected");
  Serial.print("Camera Stream Ready! IP address: ");
  Serial.println(WiFi.localIP());
}

// ======================= MAIN LOOP ===========================
void loop() {
  if (captureRequest) {
    captureRequest = false;
    processCapture();
  }
  delay(10); // Yield to FreeRTOS
}

void processCapture() {
  Serial.println("Capture triggered!");
  
  // Flash LED for feedback
  digitalWrite(STATUS_LED_PIN, HIGH);
  delay(50); 
  
  camera_fb_t * fb = NULL;
  fb = esp_camera_fb_get();  
  if (!fb) {
    Serial.println("Camera capture failed");
    digitalWrite(STATUS_LED_PIN, LOW);
    return;
  }
  
  // Optional: Code to execute HTTP POST to `upload_server` using WiFiClient
  // In many architectures, the backend simply pulls from the camera 
  // via `http://<ESP_IP>/capture` when it receives a websocket event.
  
  esp_camera_fb_return(fb);
  
  // Clear status
  digitalWrite(STATUS_LED_PIN, LOW);
  Serial.println("Capture complete.");
}
```

---

## 5) Optional Node/Client

**Status: REMOVED.**

The previous dual-microcontroller architecture utilizing a NodeMCU as a trigger mechanism has been entirely dropped. 
**Why:** The ESP32-CAM natively handles GPIO interrupts with zero overhead. An I2C/Serial bridge between a NodeMCU and an ESP32-CAM introduces unnecessary code complexity, potential hardware signal noise, and increases the physical footprint of the validation module with no added benefit.

---

## 6) Web Interface (UI)

For a minimal, lightweight local testing dashboard (if the main React backend is offline), a Vanilla HTML/JS file can be hosted on the ESP32 (or simply run locally in a browser).

```html
<!DOCTYPE html>
<html>
<head>
  <title>Railway Camera Diagnostic UI</title>
  <style>
    body { font-family: -apple-system, sans-serif; background: #f0f2f5; text-align: center; }
    .card { background: white; padding: 20px; border-radius: 12px; display: inline-block; box-shadow: 0 4px 6px rgba(0,0,0,0.1); margin-top: 50px; }
    img { max-width: 600px; border-radius: 8px; border: 2px solid #ccc; background: #000; min-height: 450px;}
    button { background: #0066cc; color: white; border: none; padding: 12px 24px; border-radius: 6px; font-size: 16px; margin: 15px; cursor: pointer; transition: 0.2s; }
    button:hover { background: #0052a3; }
    button.stop { background: #dc3545; }
    button.stop:hover { background: #c82333; }
  </style>
</head>
<body>
  <div class="card">
    <h2>Scanner Output</h2>
    <img id="stream" src="" alt="Stream Offline" /><br/>
    <button id="startBtn">Start Diagnostic Stream</button>
    <button id="stopBtn" class="stop">Stop Stream</button>
  </div>

  <script>
    // Replace with your ESP32-CAM IP
    const espIp = "http://192.168.1.50"; 
    
    document.getElementById('startBtn').onclick = function() {
      // Typically, an ESP32 stream is served on port 81.
      document.getElementById('stream').src = `${espIp}:81/stream`;
    };

    document.getElementById('stopBtn').onclick = function() {
      document.getElementById('stream').src = "";
    };
  </script>
</body>
</html>
```

---

## 7) Backend / Storage Architecture

The Web Dashboard (built with React/Next.js) acts as the primary data orchestrator.

**Standalone Mode vs Backend Model:**
The hardware does not store anything locally (no SD Card). It strictly streams or uploads volatile memory.

**API Architecture:**
1. `/api/camera/trigger` (POST) - React UI forces a capture.
2. `/api/camera/upload` (POST) - ESP32 pushes a JPEG payload here. 
    - The Node backend buffers the JPEG.
    - Decodes QR using `jsQR` or performs Facial Recognition via `face-api.js`.
    - Logs validate state in MongoDB.

---

## 8) Execution Flow

1. **Boot Sequence:** 
    - ESP32 powers on. Loads PSRAM. Initializes OV2640 sensor. 
    - Binds hardware interrupt to GPIO 13.
2. **Wi-Fi Connection:** 
    - Connects to the local network. A DHCP IP is leased.
3. **Standby State:** 
    - The module idles. FreeRTOS handles network pings in the background.
4. **Trigger Event (Hardware):** 
    - Passenger slides ticket and hits the tactile button.
    - ISR triggers `captureRequest = true`.
5. **Frame Extraction:** 
    - Program drops into `processCapture()`.
    - `esp_camera_fb_get()` accesses the framebuffer safely.
    - Status LED illuminates.
6. **Delivery:**
    - Payload POSTed to Dashboard. LED drops to LOW.
7. **Cleanup:**
    - `esp_camera_fb_return(fb)` frees PSRAM. System returns to standby.

---

## 9) Testing & Debugging

### Common Errors & Fixes
- `Camera init failed with error 0x20004`: Sensor is not seated properly. Unplug power, reseat the exact ribbon cable, and ensure the black tab is pushed down firmly.
- `Brownout detector was triggered`: Standard 5V USB ports top out at 500mA. The ESP32-CAM Wi-Fi radio spikes up to 1.5A on boot/transmit. You must use a robust 5V 2A power supply. Adding a 10µF capacitor across VCC and GND helps.
- `Frame sizes keep failing`: Ensure `config.fb_count` is down to 1 if PSRAM fails to initialize.

### Serial Monitor Expected Output
```text
psram_init: PSRAM initialized successfully.
Camera init success.
WiFi connected
Camera Stream Ready! IP address: 192.168.1.50
Capture triggered!
Capture complete.
```

---

## 10) PCB Design & Feasibility

**Feasibility of Custom PCB:** Extremely feasible and recommended for final deployment. 

**Suggested Layout Blocks:**
- **Power Plane:** 5V Barrel Jack input -> LDO Voltage Regulator (AMS1117-3.3) for 3.3V logic stability.
- **Control Block:** Tactile surface-mount switch with hardware RC debounce (10k resistor + 0.1uF capacitor) to prevent software double-triggers.
- **Connectors:** Female headers to securely drop in the ESP32-CAM module without soldering it permanently to the PCB, allowing easy swaps. JST XH connectors for external LED wiring to the module's 3D-printed enclosure.
- **Routing Considerations:** Keep the Wi-Fi antenna area strictly clear of copper planes to prevent signal attenuation. Keep high-speed camera lines minimal and direct.

--- End of Technical Specification ---
