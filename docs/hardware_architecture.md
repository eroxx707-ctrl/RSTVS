# Dual-Mode Distributed Image Capture & Validation System Architecture

This architecture defines a highly fault-tolerant, dual-mode embedded system. An **ESP32-CAM** edge device operates as the central hub, simultaneously managing a continuous low-latency MJPEG preview stream (via Port 81) and an on-demand, high-resolution PSRAM capture pipeline (via Port 80) triggered by an external **Apple-styled Web UI** or a fallback **NodeMCU Trigger Matrix**.

---

## 1. Dual-Core System Topology Diagram

```mermaid
sequenceDiagram
    participant UI as Web Interface (JS)
    participant NM as NodeMCU Trigger
    participant CAM as ESP32-CAM (FreeRTOS)
    participant API as Backend Uplink

    Note over UI, CAM: Port 81: Asynchronous Streaming
    UI->>CAM: GET /stream (Multipart MJPEG Request)
    activate CAM
    CAM-->>UI: Chunk 1 (QVGA JPEG)
    CAM-->>UI: Chunk 2 (QVGA JPEG)...
    
    Note over NM, CAM: Port 80: High-Priority Capture Interrupt
    NM->>CAM: GET /capture (Physical Button Interrupt)
    UI->>CAM: GET /capture (Shutter Soft-Key)
    
    activate CAM
    CAM-->>CAM: Mutex Lock Acquired (Stream yields)
    CAM-->>CAM: Escalate Resolution -> UXGA (1600x1200)
    CAM-->>CAM: Flush Cache & Retain High-Res Framebuffer
    CAM-->>CAM: De-escalate Resolution -> QVGA
    CAM-->>CAM: Mutex Released (Stream resumes)
    deactivate CAM
    
    Note over CAM, API: Internet Uplink POST
    CAM->>API: POST /api/upload (Binary High-Res JPEG)
    activate API
    API-->>CAM: 201 Created (JSON Success)
    deactivate API
    
    CAM-->>UI: 200 OK (JSON UI Success)
    CAM-->>NM: 200 OK (Clean Trigger Cycle)
    deactivate CAM
```

---

## 2. Hardware Specification & Wiring

### ESP32-CAM (Edge Vision Core)
- **Power Standard**: A rigorously stable **5V input** is mandatory. The CMOS sensor pulls `~300-600mA` spikes, bypassing the 3.3V internal limitation completely.
- **Flashing Protocol**: Utilizes an external USB-to-TTL programmer string.
  - Programmer `TX` ↔ ESP32 `U0R` (Pin RX)
  - Programmer `RX` ↔ ESP32 `U0T` (Pin TX)
  - **Flash State**: Jumper `GPIO 0` to `GND`. Reboot.
  - **Run State**: Remove `GPIO 0` jumper. Reboot to initialize FreeRTOS.
- **Power Decoupling**: Solder an external `>=1000µF` electrolytic capacitor directly across the +5V and GND rail on the header pins. This explicitly suppresses the "Brownout detector triggered" compiler panic when establishing the MJPEG stream.

### NodeMCU (ESP8266 Trigger Matrix)
- **Power Standard**: Powered conventionally over Micro-USB or `3.3V` header (if regulated efficiently). Never wire `5V` directly into its 3.3V GPIO header logic.
- **Flashing Protocol**: Natively programmable through onboard `/dev/ttyUSB0` logic.

### 3. Execution Process Flow

1. **Boot Lifecycle**: Microcontrollers synchronize with the infrastructure SSID. ESP32-CAM allocates FreeRTOS `httpd` daemon threads, binding `/capture` to Port 80 and the continuous `/stream` to Port 81.
2. **Preview Mode (Continuous)**: A user opens the Web UI (`index.html`). The UI binds an `<img>` tag to `http://<ESP32_IP>:81/stream`. The ESP32 locks a generic QVGA snapshot via a tight memory loop and encodes it persistently via `multipart/x-mixed-replace`.
3. **Capture Mode (Interrupt)**: User actuates the "Capture High-Res Frame" UI Button (or presses the NodeMCU physical hardware trigger).
4. **Resolution Escalation**: The `/capture` thread requests a `Semaphore` lock. The stream thread halts briefly. The camera sensor elevates strictly into UXGA logic, flushes the low-res register, acquires the snapshot onto PSRAM, decamps back down to QVGA, and releases the Mutex.
5. **Backend Dispatch**: The UXGA framebuffer is securely dispatched across the network abstraction via `HTTPClient` POST to your Node/Firebase backend array.
6. **Graceful UI Feedback**: ESP32 resolves the UI fetch call with an HTTP 200. The JavaScript gracefully drops the Loader CSS paradigm and signals success.

---

## 4. Real-Time Performance Behavior

- **Stream Fluidity**: The MJPEG boundary guarantees a stable ~5-10 FPS rate by intentionally throttling network writes via `vTaskDelay(100)`. Without yielding, the TCP/IP stack overflows and crashes the HTTPD watcher process.
- **Capture Latency**: Pressing Capture implements an unavoidable ~1.5 to 2-second interrupt. The preview will nominally "freeze" during this window due to the Mutex lock, simulating a physical shutter blind.

---

## 5. Explicit Error Handling Strategies

| Vector | Edge Device | Remediation Strategy |
| :--- | :--- | :--- |
| **Camera Init Panic** | ESP32-CAM | Complete hardware loop halt. Prints error hex. Requires power cycle. |
| **Network De-auth** | ESP32/NodeMCU| Asynchronous `WiFi.status()` sweeps. Reconnects and re-establishes API sockets flawlessly natively. |
| **Buffer Overflow** | ESP32-CAM | `esp_camera_fb_get()` returns null pointers if memory leaks. Handlers manually `free()` heap arrays defensively and abort via HTTP 500 error propagation if allocation fails. |
| **Backend API Downtime** | ESP32-CAM | API timeout propagates back over the trigger trace as `HTTP 502 Bad Gateway`. The Web UI intercepts it and surfaces an aggressive red UI warning automatically. |
