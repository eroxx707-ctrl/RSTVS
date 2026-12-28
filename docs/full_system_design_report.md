# Railway Smart Ticket Validation System using ESP32-CAM, AI, Web Dashboard, and Database
**A Complete End-to-End System Design and Implementation Report**

---

## 1. INTRODUCTION

The rapid digitization of public transport systems demands fast, efficient, and fraud-proof ticketing mechanisms. Traditional manual ticket checking is slow, error-prone, and leads to bottlenecks during peak hours at railway stations. 

The **Railway Smart Ticket Validation System** aims to automate this process. By utilizing an edge-device (ESP32-CAM) integrated with a centralized backend and dynamic web dashboard, this system enables instantaneous ticket verification using QR codes and Passenger Name Records (PNR).

### Why Automation is Needed:
- **Efficiency:** Reduces entry queue times.
- **Accuracy:** Eliminates human error in reading and validating PNRs and dates.
- **Security:** Prevents ticket duplication and unauthorized entry natively through database indexing.

### Real-world Application:
This system functions as a digital turnstile or ticket-checker console. When a passenger presents a printed or digital QR ticket, the ticket inspector or turnstile simply triggers a button. The system scans, validates, logs the entry, and updates a dashboard in real-time, functioning exactly as modern transit systems (e.g., automated metro gates).

---

## 2. SYSTEM OVERVIEW

The system comprises a hardware capture module, a processing backend, a persistent database, and an interactive frontend.

- **Hardware (ESP32-CAM):** An IoT camera module equipped with a push button. When pressed, it captures a high-resolution image of the ticket and transmits it over Wi-Fi.
- **Backend Server (Node.js + Express):** Receives the image payload, decodes the QR code to extract the PNR, checks the database for validity, and logs the scan.
- **Database (MongoDB):** Stores passenger data, registered tickets, and validation logs.
- **Frontend (Next.js / React Web Dashboard):** A real-time UI utilized by station masters to monitor passenger throughput, view recent scans, and manually override or verify PNRs.

**High-Level Working:**
Passenger presents ticket → Hardware button is pressed → ESP32-CAM sends photo to Backend → Backend decodes QR (which contains the PNR) → Backend queries MongoDB → Backend returns a Valid/Invalid response → Web Dashboard automatically updates with the passenger's details and entry status.

---

## 3. ARCHITECTURE DESIGN

### Architecture Diagram

```text
 ┌──────────────────────┐        ┌────────────────────────┐
 │   EDGE HARDWARE      │        │      BACKEND API       │
 │                      │        │     (Node.js/Express)  │
 │  [Push Button]       │        │                        │
 │        │             │        │  1. Rest API Server    │
 │        ▼             │ POST   │  2. Image Processing   │
 │  [ESP32-CAM]         ├───────►│  3. QR Decoder (jsQR)  │
 │  (Captures Image)    │ Image  │  4. Business Logic     │
 │                      │        └──────┬────────┬────────┘
 └──────────────────────┘               │        │
                                        │        │ 
                                  JSON  │        │ DB Query (Mongoose)
                              Responses │        │
                                        ▼        ▼
 ┌──────────────────────┐        ┌────────────────────────┐
 │     WEB DASHBOARD    │        │       DATABASE         │
 │    (Next.js/React)   │◄───────┤      (MongoDB)         │
 │                      │        │                        │
 │ - Live Logs          │        │ - Passengers Col.      │
 │ - Ticket Status UI   │        │ - Tickets Col.         │
 │ - Manual PNR Entry   │        │ - Validation Logs      │
 └──────────────────────┘        └────────────────────────┘
```

### Communication Protocols:
- **ESP32-CAM to Backend:** Standard `HTTP POST` with `multipart/form-data` for transferring the JPEG image.
- **Frontend to Backend:** `HTTP GET/POST` via standard REST APIs. (WebSockets can be added for instant push, but polling or direct mutation is used for simplicity).

---

## 4. DATA FLOW step-by-step

1. **User:** Arrives at the gate and presents a QR code ticket to the camera.
2. **Button:** The inspector (or turnstile mechanism) triggers the physical push button connected to the ESP32-CAM.
3. **ESP32:** Hardware interrupt triggers the camera to extract a JPEG frame buffer.
4. **Upload:** ESP32 initiates an HTTP POST request, sending the JPEG payload over Wi-Fi to the Node.js server (`/api/upload`).
5. **Backend Processing:** Node.js receives the image, converts it into bitmap data, and uses a QR decoding algorithm to extract the string payload (the PNR).
6. **DB Validation:** The backend queries MongoDB (`Tickets.findOne({ pnr })`).
7. **Result Logging:** If valid, the ticket is marked as 'Used' and a log is created. If invalid/used, an error is logged.
8. **UI:** The Next.js frontend fetches the latest log and updates the user interface, showing a green "Valid" or red "Invalid" prompt.

---

## 5. HARDWARE DESIGN

### Component List
1. **ESP32-CAM (AI-Thinker):** The main microcontroller. Possesses Wi-Fi and an OV2640 2MP Camera.
2. **Push Button:** Momentary tactile switch to trigger the hardware interrupt.
3. **Resistor (10kΩ):** Used as a pull-up resistor for the push button.
4. **Power Supply (5V, 2A):** ESP32-CAM requires a stable 5V line. Standard USB adapters often cause brownouts.
5. **FTDI Programmer:** Used initially to flash code via UART (TX/RX).

### Purpose of Components
- **ESP32-CAM:** Handles capturing the image and making HTTP requests.
- **Push Button:** Ensures images are only taken when a ticket is ready, saving backend processing power.

### Circuit Connections (Pin Mapping)

| Component | ESP32-CAM Pin | Description |
| :--- | :--- | :--- |
| **Power (5V)** | `5V` | Connect to 5V Output of power supply. |
| **Ground** | `GND` | Connect to common Ground. |
| **Push Button** | `GPIO 13` | Connect one side to GND. The other to GPIO 13. Pull-up resistor (10k) connects GPIO 13 to 3.3V. |
| **Boot Jumper** | `GPIO 0` | Must be tied to GND **only** during programming/flashing. Remove for normal boot. |
| **FTDI TX** | `U0R` (GPIO 3)| For programming via serial. |
| **FTDI RX** | `U0T` (GPIO 1)| For programming via serial. |

*Note on GPIO usage: GPIO 13 is an RTC GPIO and is safe to use as an input interrupt without affecting the camera's high-speed SDIO bus or strapping pins.*

---

## 6. EMBEDDED FIRMWARE (ESP32-CAM)

This C++ firmware connects to Wi-Fi, configures the OV2640 camera, listens for a hardware interrupt from the button, and performs an HTTP POST request to upload the image.

**Requirements:** Install the `ESP32` board package in Arduino IDE. 

```cpp
#include "esp_camera.h"
#include <WiFi.h>
#include <HTTPClient.h>

// ======================= CONFIGURATION =======================
const char* ssid = "YOUR_WIFI_SSID";
const char* password = "YOUR_WIFI_PASSWORD";

// Your Backend Node.js IP and Port
String serverName = "http://192.168.1.100:5000/api/upload";

// Pin Definition
#define TRIGGER_BUTTON_PIN 13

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
const unsigned long debounceDelay = 500; // 500ms debounce

// ISR for Button Press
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
  
  pinMode(TRIGGER_BUTTON_PIN, INPUT_PULLUP);
  attachInterrupt(digitalPinToInterrupt(TRIGGER_BUTTON_PIN), handleButtonInterrupt, FALLING);

  // Camera Configuration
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
  
  if(psramFound()){
    config.frame_size = FRAMESIZE_VGA; // 640x480 is best for fast QR reading
    config.jpeg_quality = 12;
    config.fb_count = 1;
  } else {
    config.frame_size = FRAMESIZE_SVGA;
    config.jpeg_quality = 12;
    config.fb_count = 1;
  }

  // Initialize Camera
  esp_err_t err = esp_camera_init(&config);
  if (err != ESP_OK) {
    Serial.printf("Camera init failed with error 0x%x", err);
    return;
  }

  // Initialise Wi-Fi
  WiFi.begin(ssid, password);
  Serial.print("Connecting to WiFi");
  while (WiFi.status() != WL_CONNECTED) {
    delay(500);
    Serial.print(".");
  }
  Serial.println("\nWiFi connected.");
}

// ======================= MAIN LOOP ===========================
void loop() {
  if (captureRequest) {
    captureRequest = false;
    sendPhoto();
  }
  delay(10);
}

// ======================= SEND PHOTO ===========================
void sendPhoto() {
  Serial.println("Taking specific photo...");
  camera_fb_t * fb = NULL;
  fb = esp_camera_fb_get();  
  if (!fb) {
    Serial.println("Camera capture failed");
    return;
  }

  if(WiFi.status()== WL_CONNECTED){
    HTTPClient http;
    http.begin(serverName);

    // Prepare multipart/form-data request
    String boundary = "Esp32MultipartBoundary";
    String contentType = "multipart/form-data; boundary=" + boundary;
    http.addHeader("Content-Type", contentType);

    String head = "--" + boundary + "\r\n";
    head += "Content-Disposition: form-data; name=\"image\"; filename=\"ticket.jpg\"\r\n";
    head += "Content-Type: image/jpeg\r\n\r\n";
    String tail = "\r\n--" + boundary + "--\r\n";

    uint32_t extraLen = head.length() + tail.length();
    uint32_t totalLen = fb->len + extraLen;

    http.addHeader("Content-Length", String(totalLen));

    // Stream the payload buffer directly to save RAM
    int httpResponseCode = -1;
    WiFiClient *client = http.getStreamPtr();
    
    if(http.begin(serverName)) {
      client->print(head);
      client->write(fb->buf, fb->len);
      client->print(tail);
      httpResponseCode = http.POST(fb->buf, fb->len); // Fallback execution
    }

    if (httpResponseCode > 0) {
      Serial.print("HTTP Response code: ");
      Serial.println(httpResponseCode);
      String payload = http.getString();
      Serial.println(payload);
    } else {
      Serial.print("Error code: ");
      Serial.println(httpResponseCode);
    }
    http.end();
  } else {
    Serial.println("WiFi Disconnected");
  }
  
  esp_camera_fb_return(fb); // Free memory
}
```

**Function Explanations:**
- `setup()`: Mounts pins, sets up camera resolution (VGA is ideal for quick HTTP transit and QR detection without exhausting memory), and hooks onto Wi-Fi.
- `handleButtonInterrupt()`: Hardware interrupt routine. Prevents double-captures by utilizing a 500ms `debounceDelay`. Sets a volatile flag.
- `sendPhoto()`: Retrieves camera frame buffer, constructs manual multipart HTTP headers, and streams the raw JPEG byte-array over network to the Node.js API.

---

## 7. BACKEND SYSTEM (Node.js + Express)

### Setup & Requirements
Run the following in your backend directory:
```bash
npm init -y
npm install express mongoose cors multer jimp jsqr
```

### Full Backend Code (`server.js`)
This server handles incoming multipart image uploads, decodes the QR using `jsQR`, cross-references the PNR in MongoDB, and logs the result.

```javascript
const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const multer = require('multer');
const fs = require('fs');
const Jimp = require('jimp');
const jsQR = require('jsqr');

// Import DB Models
const { Ticket, ValidationLog } = require('./models');

const app = express();
app.use(cors());
app.use(express.json());

// Set up Multer for image uploads
const upload = multer({ dest: 'uploads/' });

// MongoDB Connection
mongoose.connect('mongodb://127.0.0.1:27017/railway_system')
  .then(() => console.log('MongoDB Connected'))
  .catch(err => console.error(err));

// ================= API ROUTES =================

// 1. Upload & Validate from ESP32
app.post('/api/upload', upload.single('image'), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'No image provided' });
    }

    const imagePath = req.file.path;
    
    // Process image using Jimp
    const image = await Jimp.read(imagePath);
    const { width, height, data } = image.bitmap;
    
    // Decode QR Code
    const qrCode = jsQR(new Uint8ClampedArray(data), width, height);
    
    // Delete temp file asynchronously
    fs.unlink(imagePath, () => {});

    if (!qrCode) {
      return res.status(400).json({ status: 'Failed', message: 'No QR code found in image' });
    }

    const pnr = qrCode.data.trim();
    console.log(`Detected PNR from QR: ${pnr}`);

    // Proceed to Validation
    const validationResult = await validateTicketLogic(pnr);
    return res.json(validationResult);

  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Server processing error' });
  }
});

// 2. Manual PNR Validation (Fallback API)
app.post('/api/validate', async (req, res) => {
  const { pnr } = req.body;
  if (!pnr) return res.status(400).json({ error: 'PNR needed' });
  const validationResult = await validateTicketLogic(pnr);
  res.json(validationResult);
});

// 3. Fetch Recent Logs for UI
app.get('/api/logs', async (req, res) => {
  const logs = await ValidationLog.find().sort({ timestamp: -1 }).limit(10);
  res.json(logs);
});

// ================= VALIDATION LOGIC =================
async function validateTicketLogic(pnr) {
  try {
    const ticket = await Ticket.findOne({ pnr });

    if (!ticket) {
      // Log invalid attempt
      await ValidationLog.create({ pnr, status: 'Invalid', reason: 'PNR not found in DB' });
      return { status: 'Invalid', message: 'Ticket does not exist.' };
    }

    if (ticket.status === 'Used') {
      await ValidationLog.create({ pnr, status: 'Invalid', reason: 'Ticket previously scanned' });
      return { status: 'Invalid', message: 'Ticket already used.' };
    }

    // Mark as Used
    ticket.status = 'Used';
    await ticket.save();

    // Log success
    const log = await ValidationLog.create({ 
      pnr, 
      status: 'Valid', 
      reason: 'Access Granted',
      passengerName: ticket.passengerName,
      seat: ticket.seat
    });

    return { 
      status: 'Valid', 
      message: 'Access Granted', 
      data: { name: ticket.passengerName, seat: ticket.seat, pnr } 
    };

  } catch (err) {
    return { status: 'Error', message: 'Database error' };
  }
}

app.listen(5000, () => {
  console.log('Backend Server running on port 5000');
});
```

---

## 8. DATABASE DESIGN (MongoDB)

We use Mongoose schemas to structure our non-relational MongoDB storage. Create a file named `models.js` in the backend directory.

### Structure & Collections:
- **Tickets Collection:** Acts as the source of truth for issued tickets. Contains passenger mapping and a state field (`Active` vs `Used`).
- **ValidationLogs Collection:** An append-only ledger for analytics and live dashboard display.

### Full Mongoose Schema Code (`models.js`)
```javascript
const mongoose = require('mongoose');

const ticketSchema = new mongoose.Schema({
  pnr: { type: String, required: true, unique: true },
  passengerName: { type: String, required: true },
  seat: { type: String, required: true },
  status: { type: String, enum: ['Active', 'Used', 'Cancelled'], default: 'Active' },
  issuedAt: { type: Date, default: Date.now }
});

const validationLogSchema = new mongoose.Schema({
  timestamp: { type: Date, default: Date.now },
  pnr: { type: String, required: true },
  status: { type: String, enum: ['Valid', 'Invalid', 'Error'] },
  reason: { type: String },
  passengerName: { type: String },
  seat: { type: String }
});

const Ticket = mongoose.model('Ticket', ticketSchema);
const ValidationLog = mongoose.model('ValidationLog', validationLogSchema);

module.exports = { Ticket, ValidationLog };
```

---

## 9. QR CODE & PNR VALIDATION LOGIC

**How it works:**
1. The ESP32-CAM uploads a physical image.
2. `Jimp` reads the physical image into an array of RGBA pixel values (`image.bitmap.data`).
3. `jsQR` algorithms scan the multi-dimensional array mathematically searching for the finder patterns (the three squares in the corners of a QR code) and decodes the Reed-Solomon error correction to output the original string (the PNR).
4. **Validation Logic (as seen in `validateTicketLogic()`):**
   - Query DB for PNR.
   - If `null` -> INVALID.
   - If `status == 'Used'` -> INVALID (prevents reuse/fraud).
   - If `status == 'Active'` -> VALID. Update DB state to `Used`. Record Log.

---

## 10. FRONTEND (Next.js / React)

### Setup & Requirements
Run the following to initialize:
```bash
npx create-next-app@latest frontend
cd frontend
npm install axios tailwindcss
```

### Full Working UI Code (`app/page.tsx`)
This is a single unified dashboard view that provides a manual entry fallback and a live auto-refreshing log list to monitor hardware scans.

```tsx
"use client";
import { useState, useEffect } from "react";
import axios from "axios";

export default function Dashboard() {
  const [pnrInput, setPnrInput] = useState("");
  const [logs, setLogs] = useState([]);
  const [lastResult, setLastResult] = useState(null);

  // Fetch recent validation logs
  const fetchLogs = async () => {
    try {
      const res = await axios.get("http://localhost:5000/api/logs");
      setLogs(res.data);
    } catch (err) {
      console.error("Error fetching logs", err);
    }
  };

  // Poll for live hardware updates every 2 seconds
  useEffect(() => {
    fetchLogs();
    const interval = setInterval(fetchLogs, 2000);
    return () => clearInterval(interval);
  }, []);

  // Handle Manual Validation
  const handleManualValidate = async () => {
    try {
      const res = await axios.post("http://localhost:5000/api/validate", {
        pnr: pnrInput,
      });
      setLastResult(res.data);
      fetchLogs(); // Force immediate refresh
    } catch (err) {
      alert("Validation Request Failed");
    }
  };

  return (
    <div className="min-h-screen bg-gray-100 p-8 font-sans">
      <header className="mb-8">
        <h1 className="text-3xl font-bold text-gray-800">Railway Smart Validator Dashboard</h1>
        <p className="text-gray-500">Live hardware monitoring and manual override console.</p>
      </header>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
        
        {/* Left Column: Manual Entry & Status */}
        <div className="bg-white p-6 rounded-xl shadow-md">
          <h2 className="text-xl font-semibold mb-4 border-b pb-2">Manual Ticket Entry</h2>
          <div className="flex gap-2 mb-6">
            <input
              type="text"
              placeholder="Enter PNR manually..."
              className="flex-1 border p-2 rounded focus:outline-blue-500"
              value={pnrInput}
              onChange={(e) => setPnrInput(e.target.value)}
            />
            <button
              onClick={handleManualValidate}
              className="bg-blue-600 text-white px-4 py-2 rounded hover:bg-blue-700 transition"
            >
              Check Ticket
            </button>
          </div>

          <h2 className="text-xl font-semibold mb-4 border-b pb-2">Recent Scan Result</h2>
          {lastResult ? (
            <div className={`p-4 rounded-lg text-white ${lastResult.status === 'Valid' ? 'bg-green-600' : 'bg-red-600'}`}>
              <h3 className="text-2xl font-bold">{lastResult.status}</h3>
              <p>{lastResult.message}</p>
              {lastResult.data && (
                <div className="mt-4 bg-black bg-opacity-20 p-3 rounded">
                  <p><strong>Passenger:</strong> {lastResult.data.name}</p>
                  <p><strong>Seat:</strong> {lastResult.data.seat}</p>
                  <p><strong>PNR:</strong> {lastResult.data.pnr}</p>
                </div>
              )}
            </div>
          ) : (
            <div className="p-4 bg-gray-50 rounded-lg text-gray-500 italic">
              No recent scans recorded in this session. Awaiting hardware trigger...
            </div>
          )}
        </div>

        {/* Right Column: Live Logs DB */}
        <div className="bg-white p-6 rounded-xl shadow-md h-full">
          <h2 className="text-xl font-semibold mb-4 border-b pb-2">Live Validator Feed</h2>
          <div className="space-y-3 overflow-y-auto max-h-[500px]">
            {logs.map((log: any, idx) => (
              <div key={idx} className={`flex items-center justify-between p-3 border-l-4 rounded bg-gray-50 ${log.status === 'Valid' ? 'border-green-500' : 'border-red-500'}`}>
                <div>
                  <p className="font-mono font-bold text-gray-700">{log.pnr}</p>
                  <p className="text-sm text-gray-500">
                    {new Date(log.timestamp).toLocaleTimeString()} - {log.reason}
                  </p>
                </div>
                <div>
                  <span className={`px-3 py-1 rounded-full text-sm font-bold ${log.status === 'Valid' ? 'bg-green-100 text-green-800' : 'bg-red-100 text-red-800'}`}>
                    {log.status}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>

      </div>
    </div>
  );
}
```

---

## 11. WEB UI DESIGN Layout Explanation

The UI is built using Next.js and styled comprehensively via Tailwind CSS. 
- **Layout Division:** A 2-column CSS Grid. The left side handles active input and prominent immediate status alerting (large colored cards). The right side acts as a scrolling terminal log simulating the live data feed coming from the local network.
- **Status Panel Component:** Utilizes conditional rendering. If `status === 'Valid'`, Tailwind class `bg-green-600` is applied. `bg-red-600` for invalid. This utilizes basic psychological safety colors for ticketing workers to immediately understand hardware feedback.

---

## 12. API FLOW EXPLANATION (CRITICAL)

The orchestration of the system runs precisely in this synchronous sequence:
1. **Button pressed:** Hardware interrupt (GPIO 13) registers the falling edge logic in standard C++.
2. **ESP32 captures image:** `esp_camera_fb_get()` allocates the raw JPEG to the local PSRAM buffer.
3. **Image sent to backend:** Standard multi-part HTTP POST headers are manually crafted. The payload is blasted to `Node.js /api/upload`.
4. **Backend processes image:** Express server routes the request through `multer` to save it temporarily. `Jimp` mathematically transposes it; `jsQR` extracts the plain-text PNR.
5. **Database validation:** Execution halts to await `Ticket.findOne()` via Mongoose. Status conditionals are checked.
6. **Result generated:** The Ticket string is updated to `Used`, and an entry is inserted into `ValidationLogs`.
7. **UI updated:** Because the Next.js React client runs a 2-second polling effect `setInterval(fetchLogs, 2000)`, the new log implicitly populates on the screen with zero user interaction, creating a cohesive "live" experience.

---

## 13. TESTING & DEBUGGING

### Common Issues & Solutions

1. **Camera Failure (Brownout)**
   - **Symptom:** ESP32 resets continuously returning `Brownout detector was triggered`.
   - **Solution:** Provide at least a robust 2A power supply to the 5V pin. Standard PC USB ports severely choke the network-transmission voltage spike.
2. **WiFi Issues**
   - **Symptom:** Hardware stuck at `Connecting to WiFi...`
   - **Solution:** Verify the router is 2.4GHz. ESP32 modules do not support 5GHz networks. Ensure SSID string exactly matches Case-Sensitivity.
3. **Upload Failure / QR Decoding Failure**
   - **Symptom:** Backend returns `No QR Code found`.
   - **Solution:** The ESP32 camera is out of focus for close-up QR checking. You must manually twist the OV2640 lens counter-clockwise very slightly to break the glue seal, and adjust the focal length for ~10cm macro scanning.

---

## 14. DEPLOYMENT GUIDE

**How to run the complete local prototype:**

1. **Mock Data Seeding (MongoDB):**
   - Open MongoDB Compass or Mongo Shell. 
   - Connect to `mongodb://localhost:27017`.
   - Insert a mock ticket into the `tickets` collection: 
     `{ "pnr": "RAIL12345", "passengerName": "John Doe", "seat": "A1-12", "status": "Active" }`
2. **Run Backend System:**
   - Open terminal in backend folder.
   - Run `node server.js`. Verify `MongoDB Connected` prints to console.
3. **Run Next.js Frontend Window:**
   - Open terminal in frontend folder.
   - Run `npm run dev`.
   - Navigate to `http://localhost:3000` in browser.
4. **Deploy ESP32:**
   - Update `ssid`, `password`, and `serverName` variables in the C++ code to match your computer's local IP address and Wi-Fi exactly.
   - Compile and Upload via Arduino IDE. 
5. **Test Complete Chain:**
   - Hold a QR code containing text `RAIL12345` 10cm from the lens.
   - Press the hardware button.
   - Look at the Next.js UI; it will turn green indicating `Valid: Access Granted`.

---

## 15. OPTIONAL ENHANCEMENTS

- **Face Recognition Binding:** Instead of just generating QR codes, the system could store facial embeddings in MongoDB. The backend workflow could replace `jsQR` with `face-api.js` to cross-reference the uploaded ESP32 image against known ticket-holder faces, completely eliminating ticket transferring fraud.
- **Edge ML:** Instead of sending an image to Node.js, the ESP32 could execute TensorFlow Lite models locally, preserving network bandwidth and lowering latency.
- **Cloud Deployment:** Migration of the MongoDB instance to MongoDB Atlas, and deployment of Node/Next.js to Vercel/Render, enabling a global system rather than purely local intranet.

---
**END OF REPORT**
