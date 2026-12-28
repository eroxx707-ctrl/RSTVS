# Railway Smart Ticket Validation System (RSTVS)

RSTVS is a full-stack biometric railway ticketing and onboard verification platform combining a Next.js web application, MongoDB persistence, a Python FastAPI + InsightFace (`buffalo_l`) facial recognition engine, browser-side `face-api.js` liveness detection, QR e-tickets, and AI-Thinker ESP32-CAM hardware integration.

---

## 1. Technical Overview

- **Frontend & API Layer (`Next.js 14` App Router, TypeScript, Tailwind CSS)**
  - **Passenger Portal** (`/dashboard/passenger`, `/ticket/[pnr]`): Registration, login, profile management, train search & class filtering, multi-passenger booking with live photo enrollment, digital e-tickets with QR codes, and ticket QR scanning.
  - **TTR Command Center & Analytics** (`/dashboard/ttr`, `/dashboard/ttr/analytics`): Role-protected Ticket Examiner workspace with live coach/passenger rosters, active bookings queue, PNR search, QR scanner, browser webcam capture with `face-api.js` liveness checks (blink + head movement), ESP32-CAM hardware capture (Direct IP & Backend Uplink), manual override workflow, and MongoDB-backed telemetry charts.
- **Biometric Engine (`face-engine/server.py`)**
  - Python FastAPI service powered by InsightFace `buffalo_l` (512-D embeddings) exposing `/embed`, `/compare`, and `/health`.
- **Database (`MongoDB`)**
  - Collections: `users`, `trains`, `bookings`, `passengers`, `verification_logs`.
  - Development mode (`USE_EXTERNAL_DB="false"`) automatically starts an isolated `MongoMemoryServer` via `local-dev.mjs` and seeds default trains and the default TTR account.
- **Edge Hardware (`firmware/esp32-cam/esp32-cam.ino`)**
  - AI-Thinker ESP32-CAM firmware serving an HTTP control API on port `80` (`/`, `/health`, `/status`, `/latest`, `/capture`), MJPEG live stream on port `81` (`/stream`), debounced GPIO 12 physical push-button trigger, GPIO 33 status LED indicators, and authenticated JPEG uploads to `/api/camera/upload`.

---

## 2. Application Setup Guide

### Prerequisites
- **Node.js** `20+` and `npm`
- **Python** `3.10+` with `face-engine/venv`
- **MongoDB** (optional for local dev; `MongoMemoryServer` runs automatically when `USE_EXTERNAL_DB="false"`)

### Installation
1. Install Node.js dependencies inside `railway-system/`:
   ```powershell
   npm install
   ```
2. Set up the Python Face Engine virtual environment (InsightFace automatically downloads `buffalo_l` weights into `face-engine/models/` on first startup):
   ```powershell
   cd face-engine
   python -m venv venv
   .\venv\Scripts\python.exe -m pip install -r requirements.txt
   cd ..
   ```
3. Ensure `face-api.js` weights exist in `public/models/` (download if missing):
   ```powershell
   node download-models.js
   ```
4. Create `.env` from `.env.example`:
   ```powershell
   Copy-Item .env.example .env
   ```

### Running the Application
- **Local Development** (starts `MongoMemoryServer` unless `USE_EXTERNAL_DB="true"`, Python `face-engine`, and Next.js dev server):
  ```powershell
  npm run dev
  ```
- **HTTPS Local Server** (for browser webcam testing over LAN IP using `ssl/localhost.crt` and `ssl/localhost.key`):
  ```powershell
  node https-server.mjs
  ```
- **Production Build & Start**:
  ```powershell
  npm run build
  npm run start
  ```

---

## 3. Environment Variable Reference

| Variable | Default / Example | Purpose |
| :--- | :--- | :--- |
| `DATABASE_URL` | `mongodb://localhost:27017/railway-system` | MongoDB connection URI (auto-overridden by `local-dev.mjs` when `USE_EXTERNAL_DB="false"`). |
| `USE_EXTERNAL_DB` | `"false"` | Set `"true"` to connect to an external MongoDB instance instead of `MongoMemoryServer`. |
| `JWT_SECRET` | `"replace-with-strong-random-secret"` | Required in production (`NODE_ENV=production`) for HS256 session cookie signing. |
| `FACE_ENGINE_URL` | `"http://127.0.0.1:8000"` | URL of the Python FastAPI InsightFace microservice. |
| `FACE_AUTO_VERIFY_THRESHOLD` | `"80"` | Mapped confidence score (`0–100`) at or above which verification returns `AUTO_VERIFIED`. |
| `FACE_MANUAL_REVIEW_THRESHOLD` | `"60"` | Mapped confidence score (`0–100`) at or above which verification returns `MANUAL_REQUIRED`; below returns `REJECTED`. |
| `FACE_COSINE_PIVOT` | `"0.45"` | Optional InsightFace cosine similarity pivot mapped to `80%` confidence. *(Heuristic; not scientifically calibrated.)* |
| `ESP32_CAM_DEFAULT_IP` | `""` | Optional default ESP32-CAM IPv4 address pre-filled in the TTR Dashboard. |
| `CAMERA_UPLOAD_TOKEN` | `""` | Shared secret sent in `x-camera-token` (or `Authorization: Bearer`) by ESP32-CAM to `POST /api/camera/upload`. |
| `CAMERA_MAX_AGE_MS` | `"300000"` | Maximum age in ms before a stored ESP32-CAM capture is flagged `stale: true`. |
| `SEED_TTR_USERNAME` | `"admin"` | Optional username for seeded TTR account (`seed.js` / `lib/db/setup.ts`). |
| `SEED_TTR_PASSWORD` | `"admin123"` | Optional password for seeded TTR account (override in production). |

---

## 4. Database Setup & Seeding

When using an external MongoDB instance (`USE_EXTERNAL_DB="true"`):
1. Start MongoDB and set `DATABASE_URL` in `.env`.
2. Run the seed script to create the default TTR account and initial train catalog:
   ```powershell
   node seed.js
   ```
   Or run `lib/db/setup.ts` (e.g. via `tsx`) to create all collection indexes (`users`, `bookings`, `passengers`, `trains`, `verification_logs`) and seed defaults.
3. In `local-dev.mjs` (`USE_EXTERNAL_DB="false"`), indexes, trains, and the default TTR account (`admin` / `admin123`) are provisioned automatically at startup.

---

## 5. Camera & Security Architecture

- **Private Media Storage**:
  - Passenger enrollment photos are stored in `private_uploads/passengers/` and served only via authenticated `GET /api/passengers/[passengerId]/photo` (restricted to owning passenger or `TTR`).
  - ESP32-CAM captures uploaded to `POST /api/camera/upload` are stored in `private_uploads/camera/esp32_latest.jpg` with an atomic `.meta.json` sidecar, and retrieved exclusively by `TTR` sessions via `GET /api/camera/latest` and `GET /api/camera/latest/image`.
- **ESP32-CAM Firmware Setup**:
  - See [firmware/README.md](file:///D:/RSTVS/railway-system/firmware/README.md) for inline Wi-Fi configuration (`WIFI_SSID` / `WIFI_PASSWORD` in `esp32-cam.ino`), secure compile-time token override (`-DRSTVS_CAMERA_UPLOAD_TOKEN`), AI-Thinker pinout, flashing steps, and HTTP/MJPEG endpoint documentation. No separate `secrets.h` file is required.

---

## 6. Quality Checks & Automated Suites

```powershell
node ./node_modules/typescript/bin/tsc --noEmit
npm run lint
npm run build
node scripts/phase4-integration-test.mjs
node scripts/phase5-camera-test.mjs
node scripts/phase6-integration-test.mjs
node scripts/phase7-e2e-test.mjs
```

---

## 7. Known Limitations

- **Biometric Thresholds**: `FACE_AUTO_VERIFY_THRESHOLD` (`80`), `FACE_MANUAL_REVIEW_THRESHOLD` (`60`), and `FACE_COSINE_PIVOT` (`0.45`) are configurable operational heuristics, not scientifically validated thresholds.
- **Physical Hardware Verification**: Firmware compiles cleanly for `esp32:esp32:esp32cam`, and camera protocols are verified via integration tests and a simulated ESP32-CAM server; physical OV2640 capture, GPIO 12 button, GPIO 33 LED, and live webcam human liveness (blink + head movement) must be tested on physical hardware.
- **2.4 GHz Wi-Fi & HTTPS Mixed Content**: ESP32 supports 2.4 GHz Wi-Fi only. When serving Next.js over HTTPS (`https-server.mjs`), browsers block direct `http://<ESP32_IP>` requests, so **Backend Uplink (`/api/camera/latest`)** mode should be used.
- **Legacy `public/uploads/` Assets**: Sample `.jpg` fixtures from pre-Phase-3 development remain gitignored in `public/uploads/` for automated test fixtures; all current booking photos and camera captures are stored exclusively under `private_uploads/`.
