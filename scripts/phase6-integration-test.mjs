import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { spawn } from 'node:child_process';
import bcrypt from 'bcryptjs';
import { MongoClient } from 'mongodb';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { DEFAULT_TRAINS } from '../lib/trains-seed.mjs';

const ROOT_DIR = process.cwd();
const FACE_PORT = 8012;
const NEXT_PORT_MAIN = 3014;
const NEXT_PORT_UNAVAILABLE = 3015;
const SIM_ESP_HTTP_PORT = 18080;
const SIM_ESP_STREAM_PORT = 18081;

const FACE_URL = `http://127.0.0.1:${FACE_PORT}`;
const BASE_URL = `http://127.0.0.1:${NEXT_PORT_MAIN}`;
const NO_ENGINE_URL = `http://127.0.0.1:${NEXT_PORT_UNAVAILABLE}`;
const CAMERA_TOKEN = 'phase6-secure-camera-token';

const createdPnrs = [];

function logPass(name, detail = '') {
    console.log(`[PASS] ${name}${detail ? ` — ${detail}` : ''}`);
}

async function waitForHttp(url, timeoutMs = 45000) {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
        try {
            const res = await fetch(url);
            if (res.status < 500) return;
        } catch {
            // retry
        }
        await new Promise((r) => setTimeout(r, 350));
    }
    throw new Error(`Timed out waiting for ${url}`);
}

function parseSetCookie(res) {
    const getSetCookie = res.headers.getSetCookie?.bind(res.headers);
    const rawCookies = getSetCookie ? getSetCookie() : [];
    const fallback = res.headers.get('set-cookie');
    const list = rawCookies.length > 0 ? rawCookies : fallback ? [fallback] : [];
    const sessionLine = list.find((c) => c.startsWith('session='));
    return sessionLine ? sessionLine.split(';')[0] : null;
}

async function apiFetch(baseUrl, route, options = {}, cookie = null) {
    const headers = new Headers(options.headers || {});
    if (cookie) headers.set('Cookie', cookie);
    if (options.body && !headers.has('Content-Type') && !(options.body instanceof Buffer)) {
        headers.set('Content-Type', 'application/json');
    }
    return fetch(`${baseUrl}${route}`, {
        ...options,
        headers,
        redirect: 'manual',
    });
}

function startNextServer(port, envOverrides) {
    const nextBin = path.join(ROOT_DIR, 'node_modules', 'next', 'dist', 'bin', 'next');
    const fixPath = path.join(ROOT_DIR, 'scripts', 'exfat-readlink-fix.cjs').replace(/\\/g, '/');
    const existingOpts = process.env.NODE_OPTIONS ? `${process.env.NODE_OPTIONS} ` : '';
    return spawn(process.execPath, [nextBin, 'start', '-H', '127.0.0.1', '-p', String(port)], {
        cwd: ROOT_DIR,
        env: {
            ...process.env,
            NODE_OPTIONS: `${existingOpts}--require ${fixPath}`,
            ...envOverrides,
        },
        stdio: 'pipe',
    });
}

async function findDistinctFaces() {
    const uploadsDir = path.join(ROOT_DIR, 'public', 'uploads');
    const files = fs
        .readdirSync(uploadsDir)
        .filter((f) => f.endsWith('.jpg') && !f.startsWith('esp32'))
        .slice(0, 40);

    const candidates = [];
    for (const file of files) {
        const buf = fs.readFileSync(path.join(uploadsDir, file));
        const b64 = buf.toString('base64');
        const res = await fetch(`${FACE_URL}/embed`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ image_base64: b64 }),
        });
        if (!res.ok) continue;
        const data = await res.json();
        if (data.status === 'SUCCESS' && Array.isArray(data.embedding)) {
            candidates.push({
                file,
                buf,
                dataUrl: `data:image/jpeg;base64,${b64}`,
                embedding: data.embedding,
            });
            if (candidates.length >= 8) break;
        }
    }

    assert.ok(candidates.length >= 2, 'Expected >= 2 valid face fixtures');
    const personA = candidates[0];
    let personB = candidates[1];
    let lowestSim = 1;

    for (let i = 1; i < candidates.length; i++) {
        const compRes = await fetch(`${FACE_URL}/compare`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                stored_embedding: personA.embedding,
                live_embeddings: [candidates[i].embedding],
            }),
        });
        const compData = await compRes.json();
        const sim = compData.similarities?.[0] ?? 1;
        if (sim < lowestSim) {
            lowestSim = sim;
            personB = candidates[i];
        }
    }

    assert.ok(lowestSim < 0.3, `Expected distinct faces (sim=${lowestSim})`);
    return { personA, personB, crossSim: lowestSim };
}

/**
 * Simulated ESP32-CAM HTTP (port 18080) & MJPEG stream (port 18081) matching
 * firmware/esp32-cam/esp32-cam.ino contracts for integration testing.
 * (Not a substitute for physical hardware verification.)
 */
function createSimulatedEsp32(initialFrameBuf, backendUploadUrl, cameraToken) {
    const state = {
        cameraReady: true,
        wifiConnected: true,
        uptimeMs: 12000,
        lastCaptureMillis: 0,
        lastUploadCode: 0,
        lastUploadOk: false,
        latestBuf: null,
        nextFrameBuf: initialFrameBuf,
    };

    const httpServer = http.createServer(async (req, res) => {
        res.setHeader('Access-Control-Allow-Origin', '*');
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Camera-Token, Accept');
        res.setHeader('Cache-Control', 'no-store');

        if (req.method === 'OPTIONS') {
            res.writeHead(204);
            res.end();
            return;
        }

        const url = new URL(req.url || '/', `http://127.0.0.1:${SIM_ESP_HTTP_PORT}`);
        if (url.pathname === '/health') {
            res.writeHead(state.cameraReady ? 200 : 503, { 'Content-Type': 'application/json' });
            res.end(
                JSON.stringify({
                    status: state.cameraReady ? 'ok' : 'error',
                    device_id: 'ESP32-CAM-SIM',
                    camera_ready: state.cameraReady,
                    wifi_connected: state.wifiConnected,
                    ip: '127.0.0.1',
                    psram: true,
                    last_capture: state.lastCaptureMillis,
                    last_capture_bytes: state.latestBuf ? state.latestBuf.length : 0,
                    last_upload_code: state.lastUploadCode,
                    last_upload_ok: state.lastUploadOk,
                })
            );
            return;
        }

        if (url.pathname === '/status') {
            state.uptimeMs += 250;
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(
                JSON.stringify({
                    status: state.cameraReady ? 'ok' : 'error',
                    camera_ready: state.cameraReady,
                    wifi_connected: state.wifiConnected,
                    last_capture: state.lastCaptureMillis,
                    last_capture_bytes: state.latestBuf ? state.latestBuf.length : 0,
                    last_upload_code: state.lastUploadCode,
                    last_upload_ok: state.lastUploadOk,
                    uptime_ms: state.uptimeMs,
                })
            );
            return;
        }

        if (url.pathname === '/latest') {
            if (!state.latestBuf) {
                res.writeHead(404, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ error: 'No capture available yet' }));
                return;
            }
            res.writeHead(200, { 'Content-Type': 'image/jpeg' });
            res.end(state.latestBuf);
            return;
        }

        if (url.pathname === '/capture') {
            if (!state.cameraReady) {
                res.writeHead(503, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ status: 'error', error: 'Camera unavailable' }));
                return;
            }
            state.latestBuf = Buffer.from(state.nextFrameBuf);
            state.lastCaptureMillis = Math.max(state.uptimeMs + 1, state.lastCaptureMillis + 1);
            state.uptimeMs = state.lastCaptureMillis;

            if (state.wifiConnected && backendUploadUrl) {
                try {
                    const upRes = await fetch(backendUploadUrl, {
                        method: 'POST',
                        headers: {
                            'Content-Type': 'image/jpeg',
                            'x-camera-token': cameraToken,
                            'x-device-id': 'ESP32-CAM-SIM',
                        },
                        body: state.latestBuf,
                    });
                    state.lastUploadCode = upRes.status;
                    state.lastUploadOk = upRes.ok;
                } catch {
                    state.lastUploadCode = -1;
                    state.lastUploadOk = false;
                }
            } else {
                state.lastUploadCode = -1;
                state.lastUploadOk = false;
            }

            const wantJson =
                req.method === 'POST' ||
                url.searchParams.get('format') === 'json' ||
                (req.headers.accept || '').includes('application/json');

            if (wantJson) {
                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end(
                    JSON.stringify({
                        status: 'success',
                        last_capture: state.lastCaptureMillis,
                        size: state.latestBuf.length,
                        upload_status: state.lastUploadCode,
                        upload_ok: state.lastUploadOk,
                    })
                );
            } else {
                res.writeHead(200, { 'Content-Type': 'image/jpeg' });
                res.end(state.latestBuf);
            }
            return;
        }

        res.writeHead(404);
        res.end();
    });

    const streamServer = http.createServer((req, res) => {
        if ((req.url || '').startsWith('/stream')) {
            const boundary = '123456789000000000000987654321';
            res.writeHead(200, {
                'Content-Type': `multipart/x-mixed-replace;boundary=${boundary}`,
                'Access-Control-Allow-Origin': '*',
                'Cache-Control': 'no-store',
            });
            const frame = state.nextFrameBuf;
            res.write(`\r\n--${boundary}\r\nContent-Type: image/jpeg\r\nContent-Length: ${frame.length}\r\n\r\n`);
            res.write(frame);
            res.end();
            return;
        }
        res.writeHead(404);
        res.end();
    });

    return { state, httpServer, streamServer };
}

async function main() {
    const latestFile = path.join(ROOT_DIR, 'private_uploads', 'camera', 'esp32_latest.jpg');
    const latestMetaFile = path.join(ROOT_DIR, 'private_uploads', 'camera', 'esp32_latest.meta.json');
    const backupExists = fs.existsSync(latestFile);
    const backupBytes = backupExists ? fs.readFileSync(latestFile) : null;
    const backupMetaExists = fs.existsSync(latestMetaFile);
    const backupMetaBytes = backupMetaExists ? fs.readFileSync(latestMetaFile) : null;

    let mongod = null;
    let client = null;
    let pythonApp = null;
    let nextMain = null;
    let nextNoEngine = null;
    let simEsp = null;

    try {
        // 1. Boot MongoMemoryServer & Python InsightFace buffalo_l
        mongod = await MongoMemoryServer.create({ instance: { launchTimeout: 30000 } });
        const dbUri = mongod.getUri();
        client = new MongoClient(dbUri);
        await client.connect();
        const db = client.db('railway-system');

        await db.collection('users').createIndex({ username: 1 }, { unique: true });
        await db.collection('users').createIndex({ user_id: 1 }, { unique: true });
        await db.collection('bookings').createIndex({ pnr_number: 1 }, { unique: true });
        await db.collection('bookings').createIndex({ booking_id: 1 }, { unique: true });
        await db.collection('passengers').createIndex({ passenger_id: 1 }, { unique: true });
        await db.collection('trains').createIndex({ train_number: 1 }, { unique: true });
        await db.collection('trains').insertMany(DEFAULT_TRAINS);

        const ttrHash = await bcrypt.hash('admin123', 10);
        await db.collection('users').insertOne({
            user_id: 'TTR-001',
            username: 'admin',
            full_name: 'Chief TTR Examiner',
            password_hash: ttrHash,
            role: 'TTR',
            created_at: new Date(),
        });

        const pythonBin = path.join(ROOT_DIR, 'face-engine', 'venv', 'Scripts', 'python.exe');
        pythonApp = spawn(pythonBin, ['-m', 'uvicorn', 'server:app', '--host', '127.0.0.1', '--port', String(FACE_PORT)], {
            cwd: path.join(ROOT_DIR, 'face-engine'),
            env: process.env,
            stdio: 'pipe',
        });
        await waitForHttp(`${FACE_URL}/health`, 60000);
        const { personA, personB, crossSim } = await findDistinctFaces();
        logPass('InsightFace buffalo_l engine ready', `${personA.file} vs ${personB.file}, sim=${crossSim.toFixed(4)}`);

        // 2. Boot Next.js production server (with short CAMERA_MAX_AGE_MS=1500 for stale capture check later? Wait: use 4000ms so normal tests never hit stale, then test stale via meta or sleep!)
        nextMain = startNextServer(NEXT_PORT_MAIN, {
            DATABASE_URL: dbUri,
            JWT_SECRET: 'phase6-integration-jwt-secret',
            FACE_ENGINE_URL: FACE_URL,
            FACE_AUTO_VERIFY_THRESHOLD: '80',
            FACE_MANUAL_REVIEW_THRESHOLD: '60',
            CAMERA_UPLOAD_TOKEN: CAMERA_TOKEN,
            ESP32_CAM_DEFAULT_IP: '127.0.0.1',
            CAMERA_MAX_AGE_MS: '2500',
        });
        await waitForHttp(`${BASE_URL}/login`, 45000);
        logPass('Next.js production server booted', BASE_URL);

        // 3. Boot Simulated ESP32-CAM node
        simEsp = createSimulatedEsp32(personA.buf, `${BASE_URL}/api/camera/upload`, CAMERA_TOKEN);
        await new Promise((resolve) => simEsp.httpServer.listen(SIM_ESP_HTTP_PORT, '127.0.0.1', resolve));
        await new Promise((resolve) => simEsp.streamServer.listen(SIM_ESP_STREAM_PORT, '127.0.0.1', resolve));

        // 4. Security & Privacy Audit Checks
        assert.ok(
            !fs.existsSync(path.join(ROOT_DIR, 'public', 'uploads', 'esp32_latest.jpg')),
            'public/uploads/esp32_latest.jpg must not exist'
        );
        const gitignore = fs.readFileSync(path.join(ROOT_DIR, '.gitignore'), 'utf8');
        assert.ok(gitignore.includes('firmware/esp32-cam/secrets.h'));
        assert.ok(gitignore.includes('.env*'));
        assert.ok(gitignore.includes('private_uploads/'));

        const publicCaptureCheck = await fetch(`${BASE_URL}/uploads/esp32_latest.jpg`);
        assert.equal(publicCaptureCheck.status, 404);
        logPass('Security audit: no public camera capture exposure & secrets gitignored');

        // 5. Auth setup: Passenger + TTR
        const paxReg = await apiFetch(BASE_URL, '/api/auth/register', {
            method: 'POST',
            body: JSON.stringify({ username: 'pax_phase6', password: 'password123' }),
        });
        assert.equal(paxReg.status, 200);
        const paxCookie = parseSetCookie(paxReg);

        const ttrLogin = await apiFetch(BASE_URL, '/api/auth/login', {
            method: 'POST',
            body: JSON.stringify({ username: 'admin', password: 'admin123', role: 'TTR' }),
        });
        assert.equal(ttrLogin.status, 200);
        const ttrCookie = parseSetCookie(ttrLogin);

        // 6. Step 1-2 of Pipeline: Passenger books multi-passenger ticket (Alice = personA, Bob = personB)
        const createRes = await apiFetch(
            BASE_URL,
            '/api/bookings/create',
            {
                method: 'POST',
                body: JSON.stringify({
                    trainName: 'Rajdhani Express',
                    trainNumber: '12951',
                    fromStation: 'NDLS',
                    toStation: 'BCT',
                    date: '2026-12-25',
                    trainClass: '2A',
                    quota: 'GENERAL',
                    passengers: [
                        { passengerName: 'Alice Hardware', age: 27, gender: 'Female', imageData: personA.dataUrl },
                        { passengerName: 'Bob Hardware', age: 30, gender: 'Male', imageData: personB.dataUrl },
                    ],
                }),
            },
            paxCookie
        );
        assert.equal(createRes.status, 200);
        const booking = await createRes.json();
        createdPnrs.push(booking.pnr);

        // Verify booking photo stored privately (not in public/uploads) and protected by auth
        const manifestRes = await apiFetch(BASE_URL, `/api/bookings/${booking.pnr}`, {}, ttrCookie);
        assert.equal(manifestRes.status, 200);
        const manifest = await manifestRes.json();
        assert.equal(manifest.passengers.length, 2);
        const alice = manifest.passengers[0];
        const bob = manifest.passengers[1];

        const unauthPaxPhoto = await apiFetch(BASE_URL, alice.photo_url);
        assert.equal(unauthPaxPhoto.status, 401);
        const ttrPaxPhoto = await apiFetch(BASE_URL, alice.photo_url, {}, ttrCookie);
        assert.equal(ttrPaxPhoto.status, 200);
        logPass('Passenger multi-pax booking & private photo access control verified');

        // 7. Camera endpoint checks (health, status, latest 404 before capture, stream, capture -> backend uplink)
        const espHealth = await fetch(`http://127.0.0.1:${SIM_ESP_HTTP_PORT}/health`);
        assert.equal(espHealth.status, 200);
        const espPreLatest = await fetch(`http://127.0.0.1:${SIM_ESP_HTTP_PORT}/latest`);
        assert.equal(espPreLatest.status, 404);
        const espStream = await fetch(`http://127.0.0.1:${SIM_ESP_STREAM_PORT}/stream`);
        assert.equal(espStream.status, 200);
        assert.ok(espStream.headers.get('content-type')?.includes('multipart/x-mixed-replace'));

        // Trigger simulated physical capture -> uploads to /api/camera/upload -> private_uploads/camera/esp32_latest.jpg
        const cap1 = await fetch(`http://127.0.0.1:${SIM_ESP_HTTP_PORT}/capture?format=json`);
        assert.equal(cap1.status, 200);
        const cap1Data = await cap1.json();
        assert.equal(cap1Data.status, 'success');
        assert.equal(cap1Data.upload_status, 200);
        assert.equal(cap1Data.upload_ok, true);

        // Verify TTR-only metadata & protected image retrieval
        const latestPaxForbidden = await apiFetch(BASE_URL, '/api/camera/latest', {}, paxCookie);
        assert.equal(latestPaxForbidden.status, 403);
        const latestTtr = await apiFetch(BASE_URL, '/api/camera/latest', {}, ttrCookie);
        assert.equal(latestTtr.status, 200);
        const latestMeta = await latestTtr.json();
        assert.equal(latestMeta.defaultCameraIp, '127.0.0.1');
        assert.equal(latestMeta.deviceId, 'ESP32-CAM-SIM');
        assert.equal(latestMeta.stale, false);

        const protectedImgRes = await apiFetch(BASE_URL, latestMeta.imageUrl, {}, ttrCookie);
        assert.equal(protectedImgRes.status, 200);
        assert.equal(protectedImgRes.headers.get('cache-control'), 'private, no-store');
        assert.equal(protectedImgRes.headers.get('x-content-type-options'), 'nosniff');
        const liveBuf1 = Buffer.from(await protectedImgRes.arrayBuffer());
        assert.deepEqual(liveBuf1, personA.buf);
        logPass('ESP32-CAM capture -> backend upload -> protected TTR retrieval verified');

        // 8. Full pipeline: Alice verified from captured camera image -> AUTO_VERIFIED & PARTIALLY_VERIFIED
        const liveDataUrl1 = `data:image/jpeg;base64,${liveBuf1.toString('base64')}`;
        const verifyAlice = await apiFetch(
            BASE_URL,
            '/api/verification/verify',
            {
                method: 'POST',
                body: JSON.stringify({
                    passengerId: alice.passenger_id,
                    pnrNumber: booking.pnr,
                    liveFrames: [liveDataUrl1],
                }),
            },
            ttrCookie
        );
        assert.equal(verifyAlice.status, 200);
        const aliceResult = await verifyAlice.json();
        assert.equal(aliceResult.status, 'AUTO_VERIFIED');
        assert.equal(aliceResult.bookingStatus, 'PARTIALLY_VERIFIED');
        logPass('Pipeline Alice: captured hardware image -> InsightFace -> AUTO_VERIFIED & PARTIALLY_VERIFIED');

        // 9. Duplicate rapid capture -> monotonic timestamps & Direct ESP32 IP /latest pull
        const capDup = await fetch(`http://127.0.0.1:${SIM_ESP_HTTP_PORT}/capture?format=json`);
        assert.equal(capDup.status, 200);
        const latestAfterDup = await (await apiFetch(BASE_URL, '/api/camera/latest', {}, ttrCookie)).json();
        assert.ok(latestAfterDup.timestamp > latestMeta.timestamp, 'Monotonic timestamp must increase on rapid capture');

        // Direct IP pull on Bob (personB stored, live image is still personA -> REJECTED -> booking REJECTED)
        const directLatestRes = await fetch(`http://127.0.0.1:${SIM_ESP_HTTP_PORT}/latest`);
        assert.equal(directLatestRes.status, 200);
        const directBuf = Buffer.from(await directLatestRes.arrayBuffer());
        const verifyBobMismatch = await apiFetch(
            BASE_URL,
            '/api/verification/verify',
            {
                method: 'POST',
                body: JSON.stringify({
                    passengerId: bob.passenger_id,
                    pnrNumber: booking.pnr,
                    liveFrames: [`data:image/jpeg;base64,${directBuf.toString('base64')}`],
                }),
            },
            ttrCookie
        );
        assert.equal(verifyBobMismatch.status, 200);
        const bobMismatchData = await verifyBobMismatch.json();
        assert.equal(bobMismatchData.status, 'REJECTED');
        assert.equal(bobMismatchData.bookingStatus, 'REJECTED');

        // Switch simulated camera frame to personB, capture via physical trigger, verify Bob -> AUTO_VERIFIED -> VERIFIED
        simEsp.state.nextFrameBuf = personB.buf;
        const capBob = await fetch(`http://127.0.0.1:${SIM_ESP_HTTP_PORT}/capture?format=json`);
        assert.equal(capBob.status, 200);
        const latestBobMeta = await (await apiFetch(BASE_URL, '/api/camera/latest', {}, ttrCookie)).json();
        const bobImgBuf = Buffer.from(await (await apiFetch(BASE_URL, latestBobMeta.imageUrl, {}, ttrCookie)).arrayBuffer());
        const verifyBobMatch = await apiFetch(
            BASE_URL,
            '/api/verification/verify',
            {
                method: 'POST',
                body: JSON.stringify({
                    passengerId: bob.passenger_id,
                    pnrNumber: booking.pnr,
                    liveFrames: [`data:image/jpeg;base64,${bobImgBuf.toString('base64')}`],
                }),
            },
            ttrCookie
        );
        assert.equal(verifyBobMatch.status, 200);
        const bobMatchData = await verifyBobMatch.json();
        assert.equal(bobMatchData.status, 'AUTO_VERIFIED');
        assert.equal(bobMatchData.bookingStatus, 'VERIFIED');
        logPass('Multi-passenger sync: PARTIALLY_VERIFIED -> REJECTED -> VERIFIED');

        // 10. Reliability tests: Wi-Fi disconnect/reconnect, Camera disconnect/reconnect, ESP32 reboot uptime reset
        simEsp.state.wifiConnected = false;
        const capOfflineWifi = await fetch(`http://127.0.0.1:${SIM_ESP_HTTP_PORT}/capture?format=json`);
        const capOfflineData = await capOfflineWifi.json();
        assert.equal(capOfflineData.status, 'success');
        assert.equal(capOfflineData.upload_ok, false);

        simEsp.state.wifiConnected = true;
        simEsp.state.uptimeMs = 1500; // Simulate device reboot (uptime < previous uptime)
        const capReconnected = await fetch(`http://127.0.0.1:${SIM_ESP_HTTP_PORT}/capture?format=json`);
        const capReconnData = await capReconnected.json();
        assert.equal(capReconnData.upload_ok, true);

        // Simulate camera sensor error
        simEsp.state.cameraReady = false;
        const capCamErr = await fetch(`http://127.0.0.1:${SIM_ESP_HTTP_PORT}/capture?format=json`);
        assert.equal(capCamErr.status, 503);
        simEsp.state.cameraReady = true;

        // Simulate camera disconnect & reconnect
        await new Promise((r) => simEsp.httpServer.close(r));
        await assert.rejects(fetch(`http://127.0.0.1:${SIM_ESP_HTTP_PORT}/status`));
        await new Promise((r) => simEsp.httpServer.listen(SIM_ESP_HTTP_PORT, '127.0.0.1', r));
        const recoveredStatus = await fetch(`http://127.0.0.1:${SIM_ESP_HTTP_PORT}/status`);
        assert.equal(recoveredStatus.status, 200);
        logPass('Reliability: Wi-Fi drop/reconnect, sensor fault, reboot, and camera disconnect/reconnect');

        // 11. Stale camera image check (CAMERA_MAX_AGE_MS=2500)
        await new Promise((r) => setTimeout(r, 2700));
        const staleCheck = await (await apiFetch(BASE_URL, '/api/camera/latest', {}, ttrCookie)).json();
        assert.equal(staleCheck.stale, true);
        assert.ok(staleCheck.ageMs >= 2500);
        logPass('Stale camera capture detection verified', `ageMs=${staleCheck.ageMs}`);

        // 12. Backend unavailable (InsightFace down -> 503 on /verify and /create)
        nextNoEngine = startNextServer(NEXT_PORT_UNAVAILABLE, {
            DATABASE_URL: dbUri,
            JWT_SECRET: 'phase6-integration-jwt-secret',
            FACE_ENGINE_URL: 'http://127.0.0.1:59999',
        });
        await waitForHttp(`${NO_ENGINE_URL}/login`, 45000);

        const noEngineVerify = await apiFetch(
            NO_ENGINE_URL,
            '/api/verification/verify',
            {
                method: 'POST',
                body: JSON.stringify({
                    passengerId: alice.passenger_id,
                    pnrNumber: booking.pnr,
                    liveFrames: [personA.dataUrl],
                }),
            },
            ttrCookie
        );
        assert.equal(noEngineVerify.status, 503);

        const noEngineCreate = await apiFetch(
            NO_ENGINE_URL,
            '/api/bookings/create',
            {
                method: 'POST',
                body: JSON.stringify({
                    trainName: 'Rajdhani Express',
                    trainNumber: '12951',
                    fromStation: 'NDLS',
                    toStation: 'BCT',
                    date: '2026-12-26',
                    trainClass: '2A',
                    passengers: [{ passengerName: 'Test Down', age: 25, gender: 'Male', imageData: personA.dataUrl }],
                }),
            },
            paxCookie
        );
        assert.equal(noEngineCreate.status, 503);
        logPass('Face engine unavailable returns 503 cleanly on verify and booking create');

        // 13. Audit logs & analytics verification
        const logsInDb = await db.collection('verification_logs').find({ pnr_number: booking.pnr }).toArray();
        assert.equal(logsInDb.length, 3);
        const analytics = await (await apiFetch(BASE_URL, '/api/analytics/ttr', {}, ttrCookie)).json();
        assert.equal(analytics.stats.totalGenerated, 2);
        assert.equal(analytics.stats.verified, 2);
        assert.equal(analytics.bookingStats.verifiedBookings, 1);
        logPass('Audit logs and TTR analytics synchronized with MongoDB');

        console.log('\nALL PHASE 6 END-TO-END INTEGRATION TESTS PASSED.');
    } finally {
        const privatePaxDir = path.join(ROOT_DIR, 'private_uploads', 'passengers');
        for (const pnr of createdPnrs) {
            if (!fs.existsSync(privatePaxDir)) continue;
            for (const f of fs.readdirSync(privatePaxDir)) {
                if (f.startsWith(`${pnr}_`)) fs.unlinkSync(path.join(privatePaxDir, f));
            }
        }
        if (backupExists && backupBytes) {
            fs.writeFileSync(latestFile, backupBytes);
        } else if (!backupExists && fs.existsSync(latestFile)) {
            fs.unlinkSync(latestFile);
        }
        if (backupMetaExists && backupMetaBytes) {
            fs.writeFileSync(latestMetaFile, backupMetaBytes);
        } else if (!backupMetaExists && fs.existsSync(latestMetaFile)) {
            fs.unlinkSync(latestMetaFile);
        }
        if (simEsp) {
            simEsp.httpServer.close();
            simEsp.streamServer.close();
        }
        if (nextNoEngine && !nextNoEngine.killed) nextNoEngine.kill();
        if (nextMain && !nextMain.killed) nextMain.kill();
        if (pythonApp && !pythonApp.killed) pythonApp.kill();
        if (client) await client.close().catch(() => {});
        if (mongod) await mongod.stop().catch(() => {});
    }
}

main().catch((err) => {
    console.error('\n[FAIL] Phase 6 integration test failed:', err);
    process.exit(1);
});
