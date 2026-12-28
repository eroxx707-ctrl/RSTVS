import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import bcrypt from 'bcryptjs';
import { MongoClient } from 'mongodb';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { DEFAULT_TRAINS } from '../lib/trains-seed.mjs';

const ROOT_DIR = process.cwd();
const FACE_PORT = 8011;
const NEXT_PORT_DEFAULT = 3011;
const NEXT_PORT_CUSTOM = 3012;
const FACE_URL = `http://127.0.0.1:${FACE_PORT}`;
const BASE_URL = `http://127.0.0.1:${NEXT_PORT_DEFAULT}`;
const CUSTOM_URL = `http://127.0.0.1:${NEXT_PORT_CUSTOM}`;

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
            // Retry until service is listening
        }
        await new Promise((r) => setTimeout(r, 400));
    }
    throw new Error(`Timed out waiting for ${url}`);
}

function parseSetCookie(res) {
    const getSetCookie = res.headers.getSetCookie?.bind(res.headers);
    const rawCookies = getSetCookie ? getSetCookie() : [];
    const fallback = res.headers.get('set-cookie');
    const list = rawCookies.length > 0 ? rawCookies : fallback ? [fallback] : [];
    const sessionLine = list.find((c) => c.startsWith('session='));
    if (!sessionLine) return null;
    return sessionLine.split(';')[0];
}

async function apiFetch(baseUrl, route, options = {}, cookie = null) {
    const headers = new Headers(options.headers || {});
    if (cookie) headers.set('Cookie', cookie);
    if (options.body && !headers.has('Content-Type')) {
        headers.set('Content-Type', 'application/json');
    }
    return fetch(`${baseUrl}${route}`, {
        ...options,
        headers,
        redirect: 'manual',
    });
}

async function findTwoDistinctFaces() {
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
            candidates.push({ file, b64: `data:image/jpeg;base64,${b64}`, embedding: data.embedding });
            if (candidates.length >= 8) break;
        }
    }

    assert.ok(candidates.length >= 2, 'Expected at least 2 valid face images in public/uploads');

    const first = candidates[0];
    let bestDistinct = null;
    let lowestSim = 1;

    for (let i = 1; i < candidates.length; i++) {
        const cand = candidates[i];
        const compRes = await fetch(`${FACE_URL}/compare`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                stored_embedding: first.embedding,
                live_embeddings: [cand.embedding],
            }),
        });
        const compData = await compRes.json();
        const sim = compData.similarities?.[0] ?? 1;
        if (sim < lowestSim) {
            lowestSim = sim;
            bestDistinct = cand;
        }
    }

    assert.ok(bestDistinct && lowestSim < 0.3, `Could not find two distinct faces (lowest sim=${lowestSim})`);
    return { personA: first, personB: bestDistinct, crossSim: lowestSim };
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

function parseTicketQrPayloadInline(rawValue) {
    const trimmed = rawValue.trim();
    if (/^[A-Za-z0-9_-]{4,24}$/.test(trimmed)) return trimmed;
    try {
        const parsed = JSON.parse(trimmed);
        if (typeof parsed.pnr === 'string' && /^[A-Za-z0-9_-]{4,24}$/.test(parsed.pnr.trim())) {
            return parsed.pnr.trim();
        }
        if (typeof parsed.hash === 'string') {
            const cleaned = parsed.hash.replace(/^SHA256:/i, '').trim();
            if (/^[A-Za-z0-9_-]{4,24}$/.test(cleaned)) return cleaned;
        }
    } catch {
        // ignore
    }
    const match = trimmed.match(/SHA256:([A-Za-z0-9_-]{4,24})/i);
    return match?.[1] ?? null;
}

function computeEar(eye) {
    const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
    return (dist(eye[1], eye[5]) + dist(eye[2], eye[4])) / (2.0 * dist(eye[0], eye[3]));
}

async function main() {
    let mongod = null;
    let client = null;
    let pythonApp = null;
    let nextDefault = null;
    let nextCustom = null;

    try {
        // 1. Start MongoMemoryServer and seed DB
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
            full_name: 'Senior TTR Inspector',
            password_hash: ttrHash,
            role: 'TTR',
            created_at: new Date(),
        });

        // 2. Start Python FastAPI + InsightFace buffalo_l
        const pythonBin = path.join(ROOT_DIR, 'face-engine', 'venv', 'Scripts', 'python.exe');
        assert.ok(fs.existsSync(pythonBin), 'Python venv must exist at face-engine/venv');
        pythonApp = spawn(pythonBin, ['-m', 'uvicorn', 'server:app', '--host', '127.0.0.1', '--port', String(FACE_PORT)], {
            cwd: path.join(ROOT_DIR, 'face-engine'),
            env: process.env,
            stdio: 'pipe',
        });

        await waitForHttp(`${FACE_URL}/health`, 60000);
        const healthRes = await fetch(`${FACE_URL}/health`);
        assert.equal(healthRes.status, 200);
        logPass('InsightFace FastAPI health check', FACE_URL);

        // Find two distinct real face photos for verification testing
        const { personA, personB, crossSim } = await findTwoDistinctFaces();
        logPass('Selected distinct real face fixtures', `${personA.file} vs ${personB.file}, cosine=${crossSim.toFixed(4)}`);

        // 3. Start Next.js production server with default thresholds (80 / 60)
        nextDefault = startNextServer(NEXT_PORT_DEFAULT, {
            DATABASE_URL: dbUri,
            JWT_SECRET: 'phase4-integration-secret-key',
            FACE_ENGINE_URL: FACE_URL,
            FACE_AUTO_VERIFY_THRESHOLD: '80',
            FACE_MANUAL_REVIEW_THRESHOLD: '60',
            CAMERA_UPLOAD_TOKEN: 'test-cam-token',
        });
        await waitForHttp(`${BASE_URL}/login`, 45000);
        logPass('Next.js production server booted', BASE_URL);

        // Test 1: TTR login and authorization
        const badRoleLogin = await apiFetch(BASE_URL, '/api/auth/login', {
            method: 'POST',
            body: JSON.stringify({ username: 'admin', password: 'admin123', role: 'PASSENGER' }),
        });
        assert.equal(badRoleLogin.status, 401);

        const ttrLogin = await apiFetch(BASE_URL, '/api/auth/login', {
            method: 'POST',
            body: JSON.stringify({ username: 'admin', password: 'admin123', role: 'TTR' }),
        });
        assert.equal(ttrLogin.status, 200);
        const ttrCookie = parseSetCookie(ttrLogin);
        assert.ok(ttrCookie, 'TTR session cookie should be set');

        const unauthStats = await apiFetch(BASE_URL, '/api/analytics/ttr');
        assert.equal(unauthStats.status, 401);

        const unauthDashboard = await apiFetch(BASE_URL, '/dashboard/ttr');
        assert.equal(unauthDashboard.status, 307);
        assert.ok(unauthDashboard.headers.get('location')?.includes('/login'));
        logPass('TTR login and authorization');

        // Test 2: Register Passenger & verify unauthorized passenger access to TTR operations
        const paxReg = await apiFetch(BASE_URL, '/api/auth/register', {
            method: 'POST',
            body: JSON.stringify({ username: 'pax_phase4', password: 'password123' }),
        });
        assert.equal(paxReg.status, 200);
        const paxCookie = parseSetCookie(paxReg);
        assert.ok(paxCookie, 'Passenger session cookie should be set');

        const paxTtrPage = await apiFetch(BASE_URL, '/dashboard/ttr', {}, paxCookie);
        assert.equal(paxTtrPage.status, 307);
        assert.ok(paxTtrPage.headers.get('location')?.includes('/dashboard/passenger'));

        const paxAnalytics = await apiFetch(BASE_URL, '/api/analytics/ttr', {}, paxCookie);
        assert.equal(paxAnalytics.status, 403);

        const paxVerify = await apiFetch(
            BASE_URL,
            '/api/verification/verify',
            {
                method: 'POST',
                body: JSON.stringify({ passengerId: 'x', pnrNumber: '1234567890', liveFrames: [personA.b64] }),
            },
            paxCookie
        );
        assert.equal(paxVerify.status, 403);

        const paxManual = await apiFetch(
            BASE_URL,
            '/api/verification/manual',
            {
                method: 'POST',
                body: JSON.stringify({ passengerId: 'x', pnrNumber: '1234567890', action: 'ACCEPT' }),
            },
            paxCookie
        );
        assert.equal(paxManual.status, 403);
        logPass('Unauthorized passenger access to TTR operations blocked (403/redirect)');

        // Create two bookings as passenger (Booking 1: 2 passengers; Booking 2: 1 passenger)
        const createRes1 = await apiFetch(
            BASE_URL,
            '/api/bookings/create',
            {
                method: 'POST',
                body: JSON.stringify({
                    trainName: 'Shatabdi Express',
                    trainNumber: '12001',
                    fromStation: 'NDLS',
                    toStation: 'BPL',
                    date: '2026-12-20',
                    trainClass: 'CC',
                    quota: 'GENERAL',
                    passengers: [
                        { passengerName: 'Alice Traveler', age: 29, gender: 'Female', imageData: personA.b64 },
                        { passengerName: 'Bob Companion', age: 31, gender: 'Male', imageData: personB.b64 },
                    ],
                }),
            },
            paxCookie
        );
        assert.equal(createRes1.status, 200);
        const b1 = await createRes1.json();
        createdPnrs.push(b1.pnr);

        const createRes2 = await apiFetch(
            BASE_URL,
            '/api/bookings/create',
            {
                method: 'POST',
                body: JSON.stringify({
                    trainName: 'Rajdhani Express',
                    trainNumber: '12951',
                    fromStation: 'NDLS',
                    toStation: 'BCT',
                    date: '2026-12-21',
                    trainClass: '2A',
                    quota: 'TATKAL',
                    passengers: [
                        { passengerName: 'Charlie Borderline', age: 35, gender: 'Male', imageData: personA.b64 },
                    ],
                }),
            },
            paxCookie
        );
        assert.equal(createRes2.status, 200);
        const b2 = await createRes2.json();
        createdPnrs.push(b2.pnr);

        // Verify another passenger cannot access b1
        const paxReg2 = await apiFetch(BASE_URL, '/api/auth/register', {
            method: 'POST',
            body: JSON.stringify({ username: 'pax_other', password: 'password123' }),
        });
        assert.equal(paxReg2.status, 200);
        const paxCookie2 = parseSetCookie(paxReg2);
        const otherGet = await apiFetch(BASE_URL, `/api/bookings/${b1.pnr}`, {}, paxCookie2);
        assert.equal(otherGet.status, 403);

        // Test 3 & 4: PNR search (valid, invalid, malformed) & Passenger manifest retrieval
        const badPnrRes = await apiFetch(BASE_URL, '/api/bookings/xx', {}, ttrCookie);
        assert.equal(badPnrRes.status, 400);

        const missingPnrRes = await apiFetch(BASE_URL, '/api/bookings/9999999999', {}, ttrCookie);
        assert.equal(missingPnrRes.status, 404);

        const manifestRes = await apiFetch(BASE_URL, `/api/bookings/${b1.pnr}`, {}, ttrCookie);
        assert.equal(manifestRes.status, 200);
        const manifest1 = await manifestRes.json();
        assert.equal(manifest1.pnr_number, b1.pnr);
        assert.equal(manifest1.train_name, 'Shatabdi Express');
        assert.equal(manifest1.train_number, '12001');
        assert.equal(manifest1.passengers.length, 2);
        assert.equal(manifest1.passengers[0].face_embedding, undefined);
        assert.equal(manifest1.passengers[0].photo_storage_path, undefined);

        const photoRes = await apiFetch(BASE_URL, manifest1.passengers[0].photo_url, {}, ttrCookie);
        assert.equal(photoRes.status, 200);
        assert.equal(photoRes.headers.get('content-type'), 'image/jpeg');
        logPass('PNR search (valid/invalid) and passenger manifest retrieval');

        // Test 5: QR payload parsing and PNR resolution
        const qrJson = JSON.stringify({
            pnr: b1.pnr,
            hash: `SHA256:${b1.pnr}`,
            loc: 'NDLS-BPL',
            auth: 'TRUE',
        });
        assert.equal(parseTicketQrPayloadInline(qrJson), b1.pnr);
        assert.equal(parseTicketQrPayloadInline(`SHA256:${b1.pnr}`), b1.pnr);
        assert.equal(parseTicketQrPayloadInline(b1.pnr), b1.pnr);
        assert.equal(parseTicketQrPayloadInline('{"invalid":true}'), null);
        const qrResolved = await apiFetch(BASE_URL, `/api/bookings/${parseTicketQrPayloadInline(qrJson)}`, {}, ttrCookie);
        assert.equal(qrResolved.status, 200);
        logPass('QR payload parsing and booking resolution');

        // Verify TTR pages render cleanly for authenticated TTR
        const ttrHtmlRes = await apiFetch(BASE_URL, '/dashboard/ttr', {}, ttrCookie);
        assert.equal(ttrHtmlRes.status, 200);
        const ttrHtml = await ttrHtmlRes.text();
        assert.ok(ttrHtml.includes('TTR Command Center'));

        const analyticsHtmlRes = await apiFetch(BASE_URL, '/dashboard/ttr/analytics', {}, ttrCookie);
        assert.equal(analyticsHtmlRes.status, 200);
        logPass('TTR dashboard and analytics SSR routes render 200 for TTR role');

        // Test 6: face-api.js model assets & EAR/liveness check geometry
        const modelManifestRes = await apiFetch(BASE_URL, '/models/face_landmark_68_model-weights_manifest.json');
        assert.equal(modelManifestRes.status, 200);
        const ssdManifestRes = await apiFetch(BASE_URL, '/models/ssd_mobilenetv1_model-weights_manifest.json');
        assert.equal(ssdManifestRes.status, 200);
        const openEye = [
            { x: 0, y: 5 },
            { x: 3, y: 1 },
            { x: 7, y: 1 },
            { x: 10, y: 5 },
            { x: 7, y: 9 },
            { x: 3, y: 9 },
        ];
        const closedEye = [
            { x: 0, y: 5 },
            { x: 3, y: 4.5 },
            { x: 7, y: 4.5 },
            { x: 10, y: 5 },
            { x: 7, y: 5.5 },
            { x: 3, y: 5.5 },
        ];
        assert.ok(computeEar(openEye) > 0.28, 'Open eye EAR > 0.28');
        assert.ok(computeEar(closedEye) < 0.28, 'Closed eye EAR < 0.28');
        logPass('Liveness model assets served and EAR blink geometry validated');

        // Test 7: Invalid passenger/PNR combinations
        const manifest2Res = await apiFetch(BASE_URL, `/api/bookings/${b2.pnr}`, {}, ttrCookie);
        const manifest2 = await manifest2Res.json();

        const crossMismatchRes = await apiFetch(
            BASE_URL,
            '/api/verification/verify',
            {
                method: 'POST',
                body: JSON.stringify({
                    passengerId: manifest2.passengers[0].passenger_id,
                    pnrNumber: b1.pnr,
                    liveFrames: [personA.b64],
                }),
            },
            ttrCookie
        );
        assert.equal(crossMismatchRes.status, 404);

        const crossManualRes = await apiFetch(
            BASE_URL,
            '/api/verification/manual',
            {
                method: 'POST',
                body: JSON.stringify({
                    passengerId: manifest2.passengers[0].passenger_id,
                    pnrNumber: b1.pnr,
                    action: 'ACCEPT',
                }),
            },
            ttrCookie
        );
        assert.equal(crossManualRes.status, 404);
        logPass('Invalid passenger/PNR combinations rejected with 404');

        // Test 8: Same-person verification (AUTO_VERIFIED) + Partial booking sync
        const pax1 = manifest1.passengers[0];
        const pax2 = manifest1.passengers[1];

        const sameVerifyRes = await apiFetch(
            BASE_URL,
            '/api/verification/verify',
            {
                method: 'POST',
                body: JSON.stringify({
                    passengerId: pax1.passenger_id,
                    pnrNumber: b1.pnr,
                    liveFrames: [personA.b64, personA.b64],
                }),
            },
            ttrCookie
        );
        assert.equal(sameVerifyRes.status, 200);
        const sameVerifyData = await sameVerifyRes.json();
        assert.equal(sameVerifyData.status, 'AUTO_VERIFIED');
        assert.ok(sameVerifyData.confidenceScore >= 80);
        assert.equal(sameVerifyData.bookingStatus, 'PARTIALLY_VERIFIED');
        logPass('Same-person verification -> AUTO_VERIFIED & PARTIALLY_VERIFIED booking sync', `score=${sameVerifyData.confidenceScore.toFixed(2)}%`);

        // Test 9: Different-person rejection (REJECTED) & Booking status sync -> REJECTED
        const diffVerifyRes = await apiFetch(
            BASE_URL,
            '/api/verification/verify',
            {
                method: 'POST',
                body: JSON.stringify({
                    passengerId: pax2.passenger_id,
                    pnrNumber: b1.pnr,
                    liveFrames: [personA.b64], // pax2 is personB, sending personA
                }),
            },
            ttrCookie
        );
        assert.equal(diffVerifyRes.status, 200);
        const diffVerifyData = await diffVerifyRes.json();
        assert.equal(diffVerifyData.status, 'REJECTED');
        assert.ok(diffVerifyData.confidenceScore < 60);
        assert.equal(diffVerifyData.bookingStatus, 'REJECTED');
        logPass('Different-person rejection -> REJECTED & booking sync', `score=${diffVerifyData.confidenceScore.toFixed(2)}%`);

        // Test 10: Manual approval on pax2 -> both pax1 & pax2 verified -> Booking sync -> VERIFIED
        const manualAcceptRes = await apiFetch(
            BASE_URL,
            '/api/verification/manual',
            {
                method: 'POST',
                body: JSON.stringify({
                    passengerId: pax2.passenger_id,
                    pnrNumber: b1.pnr,
                    action: 'ACCEPT',
                    notes: 'Verified physical government ID on coach',
                }),
            },
            ttrCookie
        );
        assert.equal(manualAcceptRes.status, 200);
        const manualAcceptData = await manualAcceptRes.json();
        assert.equal(manualAcceptData.status, 'MANUAL_ACCEPTED');
        assert.equal(manualAcceptData.bookingStatus, 'VERIFIED');
        logPass('Manual approval -> MANUAL_ACCEPTED & booking sync -> VERIFIED');

        // Test 11: Borderline manual review (MANUAL_REQUIRED) via configurable env thresholds
        // Configure thresholds around the actual crossSim mapped score so real InsightFace comparison lands in [manualReview, autoVerify)
        const safeSim = Math.max(0, crossSim);
        const mappedCrossPct = (safeSim / 0.45) * 80;
        const customLow = Math.max(0, Math.floor(mappedCrossPct - 5));
        const customHigh = Math.min(100, Math.ceil(mappedCrossPct + 10));

        nextCustom = startNextServer(NEXT_PORT_CUSTOM, {
            DATABASE_URL: dbUri,
            JWT_SECRET: 'phase4-integration-secret-key',
            FACE_ENGINE_URL: FACE_URL,
            FACE_AUTO_VERIFY_THRESHOLD: String(customHigh),
            FACE_MANUAL_REVIEW_THRESHOLD: String(customLow),
        });
        await waitForHttp(`${CUSTOM_URL}/login`, 45000);

        const charlie = manifest2.passengers[0];
        const borderlineRes = await apiFetch(
            CUSTOM_URL,
            '/api/verification/verify',
            {
                method: 'POST',
                body: JSON.stringify({
                    passengerId: charlie.passenger_id,
                    pnrNumber: b2.pnr,
                    liveFrames: [personB.b64],
                }),
            },
            ttrCookie
        );
        assert.equal(borderlineRes.status, 200);
        const borderlineData = await borderlineRes.json();
        assert.equal(borderlineData.status, 'MANUAL_REQUIRED');
        assert.equal(borderlineData.actionRequired, 'MANUAL_VERIFICATION');
        assert.equal(borderlineData.bookingStatus, 'MANUAL_REQUIRED');
        assert.equal(borderlineData.thresholds.autoVerify, customHigh);
        assert.equal(borderlineData.thresholds.manualReview, customLow);
        logPass(
            'Borderline manual review -> MANUAL_REQUIRED (configurable env thresholds)',
            `score=${borderlineData.confidenceScore.toFixed(2)}% in [${customLow}, ${customHigh})`
        );

        // Manual rejection on Charlie -> REJECTED & booking sync -> REJECTED
        const manualRejectRes = await apiFetch(
            BASE_URL,
            '/api/verification/manual',
            {
                method: 'POST',
                body: JSON.stringify({
                    passengerId: charlie.passenger_id,
                    pnrNumber: b2.pnr,
                    action: 'REJECT',
                    notes: 'Photo mismatch after manual inspection',
                }),
            },
            ttrCookie
        );
        assert.equal(manualRejectRes.status, 200);
        const manualRejectData = await manualRejectRes.json();
        assert.equal(manualRejectData.status, 'REJECTED');
        assert.equal(manualRejectData.bookingStatus, 'REJECTED');
        logPass('Manual rejection -> REJECTED & booking sync -> REJECTED');

        // Test 12: Verification log persistence in MongoDB standardized schema
        const persistedLogs = await db.collection('verification_logs').find({}).sort({ timestamp: -1 }).toArray();
        assert.equal(persistedLogs.length, 5);
        for (const entry of persistedLogs) {
            assert.ok(typeof entry.pnr_number === 'string' && entry.pnr_number.length >= 4);
            assert.ok(typeof entry.passenger_id === 'string' && entry.passenger_id.length > 0);
            assert.ok(typeof entry.verified_by === 'string' && entry.verified_by.length > 0);
            assert.ok(
                ['AUTO_VERIFIED', 'MANUAL_REQUIRED', 'MANUAL_ACCEPTED', 'REJECTED'].includes(entry.verification_status)
            );
            assert.ok(entry.timestamp instanceof Date);
            assert.ok(['BIOMETRIC', 'MANUAL'].includes(entry.decision_source));
        }
        logPass('Verification log persistence verified against standardized schema', `count=${persistedLogs.length}`);

        // Test 13: Analytics accuracy against MongoDB state
        const analyticsRes = await apiFetch(BASE_URL, '/api/analytics/ttr', {}, ttrCookie);
        assert.equal(analyticsRes.status, 200);
        const analytics = await analyticsRes.json();
        assert.equal(analytics.stats.totalGenerated, 3);
        assert.equal(analytics.stats.verified, 2);
        assert.equal(analytics.stats.rejected, 1);
        assert.equal(analytics.stats.pending, 0);
        assert.equal(analytics.breakdown.autoVerified, 1);
        assert.equal(analytics.breakdown.manualAccepted, 1);
        assert.equal(analytics.breakdown.totalVerificationEvents, 5);
        assert.equal(analytics.bookingStats.totalBookings, 2);
        assert.equal(analytics.bookingStats.verifiedBookings, 1);
        assert.equal(analytics.bookingStats.rejectedBookings, 1);
        assert.equal(analytics.recentLogs.length, 5);
        assert.equal(analytics.activeBookings.length, 2);
        assert.equal(analytics.coachPassengers.length, 3);
        logPass('TTR analytics API matches actual MongoDB state');

        console.log('\nALL PHASE 4 INTEGRATION TESTS PASSED.');
    } finally {
        // Clean up temporary passenger images created during test
        const privateDir = path.join(ROOT_DIR, 'private_uploads', 'passengers');
        for (const pnr of createdPnrs) {
            if (!fs.existsSync(privateDir)) continue;
            for (const f of fs.readdirSync(privateDir)) {
                if (f.startsWith(`${pnr}_`)) {
                    fs.unlinkSync(path.join(privateDir, f));
                }
            }
        }
        if (nextCustom && !nextCustom.killed) nextCustom.kill();
        if (nextDefault && !nextDefault.killed) nextDefault.kill();
        if (pythonApp && !pythonApp.killed) pythonApp.kill();
        if (client) await client.close().catch(() => {});
        if (mongod) await mongod.stop().catch(() => {});
    }
}

main().catch((err) => {
    console.error('\n[FAIL] Phase 4 integration test failed:', err);
    process.exit(1);
});
