import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import bcrypt from 'bcryptjs';
import { MongoClient } from 'mongodb';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { DEFAULT_TRAINS } from '../lib/trains-seed.mjs';

const ROOT_DIR = process.cwd();
const FACE_PORT = 8013;
const NEXT_PORT = 3016;
const CDP_PORT = 9229;
const FACE_URL = `http://127.0.0.1:${FACE_PORT}`;
const BASE_URL = `http://127.0.0.1:${NEXT_PORT}`;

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

async function apiFetch(route, options = {}, cookie = null) {
    const headers = new Headers(options.headers || {});
    if (cookie) headers.set('Cookie', cookie);
    if (options.body && !headers.has('Content-Type')) {
        headers.set('Content-Type', 'application/json');
    }
    return fetch(`${BASE_URL}${route}`, {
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
            candidates.push({ file, dataUrl: `data:image/jpeg;base64,${b64}`, embedding: data.embedding });
            if (candidates.length >= 6) break;
        }
    }

    assert.ok(candidates.length >= 2, 'Expected >= 2 face images');
    const personA = candidates[0];
    let personB = candidates[1];
    let lowestSim = 1;
    for (let i = 1; i < candidates.length; i++) {
        const comp = await (
            await fetch(`${FACE_URL}/compare`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ stored_embedding: personA.embedding, live_embeddings: [candidates[i].embedding] }),
            })
        ).json();
        const sim = comp.similarities?.[0] ?? 1;
        if (sim < lowestSim) {
            lowestSim = sim;
            personB = candidates[i];
        }
    }
    return { personA, personB };
}

class CdpClient {
    constructor(wsUrl) {
        this.wsUrl = wsUrl;
        this.ws = null;
        this.nextId = 1;
        this.pending = new Map();
        this.consoleErrors = [];
        this.pageExceptions = [];
    }

    async connect() {
        this.ws = new WebSocket(this.wsUrl);
        await new Promise((resolve, reject) => {
            this.ws.addEventListener('open', resolve, { once: true });
            this.ws.addEventListener('error', reject, { once: true });
        });
        this.ws.addEventListener('message', (evt) => {
            const msg = JSON.parse(String(evt.data));
            if (msg.id && this.pending.has(msg.id)) {
                const { resolve, reject } = this.pending.get(msg.id);
                this.pending.delete(msg.id);
                if (msg.error) reject(new Error(msg.error.message));
                else resolve(msg.result);
            } else if (msg.method === 'Runtime.consoleAPICalled' && msg.params?.type === 'error') {
                const text = (msg.params.args || []).map((a) => a.value || a.description || '').join(' ');
                if (!text.includes('Failed to load resource') && !text.includes('401')) {
                    this.consoleErrors.push(text);
                }
            } else if (msg.method === 'Runtime.exceptionThrown') {
                const desc = msg.params?.exceptionDetails?.exception?.description || msg.params?.exceptionDetails?.text || 'Unknown exception';
                this.pageExceptions.push(desc);
            }
        });
        await this.send('Page.enable');
        await this.send('Runtime.enable');
        await this.send('Network.enable');
    }

    send(method, params = {}) {
        const id = this.nextId++;
        return new Promise((resolve, reject) => {
            this.pending.set(id, { resolve, reject });
            this.ws.send(JSON.stringify({ id, method, params }));
        });
    }

    async setViewport(width, height) {
        await this.send('Emulation.setDeviceMetricsOverride', {
            width,
            height,
            deviceScaleFactor: 1,
            mobile: width < 768,
        });
    }

    async navigate(url, waitMs = 1500) {
        await this.send('Page.navigate', { url });
        await new Promise((r) => setTimeout(r, waitMs));
    }

    async evalJs(expression) {
        const res = await this.send('Runtime.evaluate', {
            expression,
            returnByValue: true,
            awaitPromise: true,
        });
        if (res.exceptionDetails) {
            throw new Error(`Browser eval error: ${res.exceptionDetails.text}`);
        }
        return res.result?.value;
    }

    clearErrors() {
        this.consoleErrors = [];
        this.pageExceptions = [];
    }

    close() {
        if (this.ws) this.ws.close();
    }
}

async function runBrowserUiAudit(pnr, paxCookie, ttrCookie) {
    const browserCandidates = [
        'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
        'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    ];
    const browserBin = browserCandidates.find((p) => fs.existsSync(p));
    if (!browserBin) {
        console.log('[SKIP] No Chromium browser binary found for headless UI audit');
        return;
    }

    const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rstvs-cdp-'));
    const browser = spawn(
        browserBin,
        [
            '--headless=new',
            `--remote-debugging-port=${CDP_PORT}`,
            `--user-data-dir=${userDataDir}`,
            '--disable-gpu',
            '--no-first-run',
            '--no-default-browser-check',
            'about:blank',
        ],
        { stdio: 'ignore' }
    );

    let cdp = null;
    try {
        await waitForHttp(`http://127.0.0.1:${CDP_PORT}/json/version`, 15000);
        const pages = await (await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`)).json();
        const pageTarget = pages.find((t) => t.type === 'page');
        assert.ok(pageTarget?.webSocketDebuggerUrl, 'Expected CDP page target');

        cdp = new CdpClient(pageTarget.webSocketDebuggerUrl);
        await cdp.connect();

        const checkLayoutAndErrors = async (label, width, height) => {
            await cdp.setViewport(width, height);
            await new Promise((r) => setTimeout(r, 400));
            const metrics = await cdp.evalJs(`(() => ({
                scrollWidth: document.documentElement.scrollWidth,
                clientWidth: document.documentElement.clientWidth,
                bodyTextLen: (document.body.innerText || '').trim().length,
                brokenImages: Array.from(document.querySelectorAll('img')).filter(img => img.getAttribute('src') && !img.complete || (img.complete && img.naturalWidth === 0)).map(i => i.src)
            }))()`);
            assert.ok(metrics.bodyTextLen > 20, `${label} (${width}x${height}) rendered empty body`);
            assert.ok(
                metrics.scrollWidth <= metrics.clientWidth + 2,
                `${label} (${width}x${height}) horizontal overflow: scrollWidth=${metrics.scrollWidth} > clientWidth=${metrics.clientWidth}`
            );
            assert.equal(metrics.brokenImages.length, 0, `${label} broken images: ${metrics.brokenImages.join(', ')}`);
            assert.equal(cdp.pageExceptions.length, 0, `${label} page exceptions: ${cdp.pageExceptions.join('; ')}`);
            assert.equal(cdp.consoleErrors.length, 0, `${label} console errors: ${cdp.consoleErrors.join('; ')}`);
        };

        // Public pages (/login, /register)
        for (const route of ['/login', '/register']) {
            cdp.clearErrors();
            await cdp.navigate(`${BASE_URL}${route}`, 1200);
            await checkLayoutAndErrors(route, 1280, 800);
            await checkLayoutAndErrors(route, 390, 844);
        }
        logPass('Browser UI audit: /login & /register desktop + mobile clean (0 errors, 0 overflow)');

        // Passenger session cookie in browser
        const paxCookieVal = paxCookie.replace(/^session=/, '');
        await cdp.send('Network.setCookie', {
            name: 'session',
            value: paxCookieVal,
            domain: '127.0.0.1',
            path: '/',
            httpOnly: true,
        });

        cdp.clearErrors();
        await cdp.navigate(`${BASE_URL}/dashboard/passenger`, 1600);
        await checkLayoutAndErrors('/dashboard/passenger', 1280, 800);
        await checkLayoutAndErrors('/dashboard/passenger', 390, 844);

        // Verify mobile tab bar works & switch to My Bookings
        const bookingsVisible = await cdp.evalJs(`(() => {
            const btn = Array.from(document.querySelectorAll('button')).find(b => b.textContent && b.textContent.includes('My Bookings'));
            if (btn) btn.click();
            return new Promise(r => setTimeout(() => r(document.body.innerText.includes('${pnr}')), 900));
        })()`);
        assert.equal(bookingsVisible, true, 'Passenger bookings view should display created PNR');

        cdp.clearErrors();
        await cdp.navigate(`${BASE_URL}/ticket/${pnr}`, 1800);
        await checkLayoutAndErrors('/ticket/[pnr]', 1280, 800);
        await checkLayoutAndErrors('/ticket/[pnr]', 390, 844);
        const qrRendered = await cdp.evalJs(`(() => {
            const svgs = Array.from(document.querySelectorAll('svg'));
            return svgs.some(s => {
                const r = s.getBoundingClientRect();
                return r.width >= 100 && r.height >= 100;
            });
        })()`);
        assert.equal(qrRendered, true, 'E-Ticket QR SVG must render cleanly');
        logPass('Browser UI audit: /dashboard/passenger & /ticket/[pnr] desktop + mobile + QR + photos verified');

        // TTR session cookie in browser
        const ttrCookieVal = ttrCookie.replace(/^session=/, '');
        await cdp.send('Network.setCookie', {
            name: 'session',
            value: ttrCookieVal,
            domain: '127.0.0.1',
            path: '/',
            httpOnly: true,
        });

        cdp.clearErrors();
        await cdp.navigate(`${BASE_URL}/dashboard/ttr`, 2200);
        await checkLayoutAndErrors('/dashboard/ttr', 1280, 800);
        await checkLayoutAndErrors('/dashboard/ttr', 390, 844);

        // Test Inspect Manifest & PNR display in TTR UI
        const ttrManifestInfo = await cdp.evalJs(`(() => {
            const buttons = Array.from(document.querySelectorAll('button')).filter(b => b.textContent && b.textContent.includes('Inspect Manifest'));
            const beforeText = (document.body.innerText || '').slice(0, 600);
            const targetBtn = buttons.find(b => b.parentElement && b.parentElement.innerText.includes('${pnr}')) || buttons[0];
            if (targetBtn) targetBtn.click();
            return new Promise(r => setTimeout(() => {
                const txt = document.body.innerText || '';
                r({
                    buttonCount: buttons.length,
                    hasPnr: txt.includes('${pnr}'),
                    hasTrainNo: /train\\s*n°/i.test(txt),
                    beforeText,
                    afterText: txt.slice(0, 700),
                });
            }, 1400));
        })()`);
        assert.ok(ttrManifestInfo.hasPnr && ttrManifestInfo.hasTrainNo, `TTR Inspect Manifest failed: ${JSON.stringify(ttrManifestInfo)}`);

        // Test Verification modal opens cleanly without overflow/errors
        const modalOpened = await cdp.evalJs(`(() => {
            const btn = Array.from(document.querySelectorAll('button')).find(b => b.textContent && (b.textContent.trim() === 'Verify' || b.textContent.trim() === 'Re-Verify'));
            if (btn) btn.click();
            return new Promise(r => setTimeout(() => r(document.body.innerText.includes('Verification Protocol')), 700));
        })()`);
        assert.equal(modalOpened, true, 'TTR Verification Protocol modal should open');

        cdp.clearErrors();
        await cdp.navigate(`${BASE_URL}/dashboard/ttr/analytics`, 1800);
        await checkLayoutAndErrors('/dashboard/ttr/analytics', 1280, 800);
        await checkLayoutAndErrors('/dashboard/ttr/analytics', 390, 844);
        logPass('Browser UI audit: /dashboard/ttr & /dashboard/ttr/analytics desktop + mobile verified');
    } finally {
        if (cdp) cdp.close();
        if (!browser.killed) browser.kill();
        await new Promise((r) => setTimeout(r, 300));
        fs.rmSync(userDataDir, { recursive: true, force: true });
    }
}

async function main() {
    let mongod = null;
    let client = null;
    let pythonApp = null;
    let nextApp = null;

    try {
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
            full_name: 'TTR Lead Inspector',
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
        const { personA, personB } = await findDistinctFaces();

        nextApp = startNextServer(NEXT_PORT, {
            DATABASE_URL: dbUri,
            JWT_SECRET: 'phase7-e2e-jwt-secret',
            FACE_ENGINE_URL: FACE_URL,
            FACE_AUTO_VERIFY_THRESHOLD: '80',
            FACE_MANUAL_REVIEW_THRESHOLD: '60',
            CAMERA_UPLOAD_TOKEN: 'phase7-camera-token',
        });
        await waitForHttp(`${BASE_URL}/login`, 45000);
        logPass('Phase 7 stack booted (MongoMemoryServer + InsightFace + Next.js production)');

        // 1. Auth & Profile validation + Logout
        const badReg = await apiFetch('/api/auth/register', {
            method: 'POST',
            body: JSON.stringify({ username: 'a', password: '123' }),
        });
        assert.equal(badReg.status, 400);

        const regRes = await apiFetch('/api/auth/register', {
            method: 'POST',
            body: JSON.stringify({ username: 'pax_phase7', password: 'password123' }),
        });
        assert.equal(regRes.status, 200);
        const paxCookie = parseSetCookie(regRes);

        const dupReg = await apiFetch('/api/auth/register', {
            method: 'POST',
            body: JSON.stringify({ username: 'pax_phase7', password: 'password123' }),
        });
        assert.equal(dupReg.status, 409);

        const badEmail = await apiFetch(
            '/api/auth/update',
            { method: 'PUT', body: JSON.stringify({ email: 'not-an-email' }) },
            paxCookie
        );
        assert.equal(badEmail.status, 400);

        const goodUpdate = await apiFetch(
            '/api/auth/update',
            {
                method: 'PUT',
                body: JSON.stringify({ full_name: 'Phase Seven Traveler', email: 'p7@example.com', phone: '9876543210' }),
            },
            paxCookie
        );
        assert.equal(goodUpdate.status, 200);
        const meData = await (await apiFetch('/api/auth/me', {}, paxCookie)).json();
        assert.equal(meData.full_name, 'Phase Seven Traveler');
        assert.equal(meData.password_hash, undefined);
        logPass('Registration validation, duplicate check (409), profile update & safe projection verified');

        // 2. Train search & filtering
        const unauthTrains = await apiFetch('/api/trains?from=NDLS&to=BPL');
        assert.equal(unauthTrains.status, 401);
        const trainsRes = await apiFetch('/api/trains?from=NDLS&to=BPL&trainClass=CC', {}, paxCookie);
        assert.equal(trainsRes.status, 200);
        const trainsList = await trainsRes.json();
        assert.ok(trainsList.length >= 1 && trainsList[0].number === '12001');
        logPass('Train search & class filtering verified');

        // 3. Invalid booking data + non-face image rejection
        const invalidBooking = await apiFetch(
            '/api/bookings/create',
            { method: 'POST', body: JSON.stringify({ trainName: 'X', trainNumber: '1', fromStation: 'A', toStation: 'B', date: '2026-12-30', passengers: [] }) },
            paxCookie
        );
        assert.equal(invalidBooking.status, 400);

        const blankImageB64 = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00]).toString('base64');
        const noFaceBooking = await apiFetch(
            '/api/bookings/create',
            {
                method: 'POST',
                body: JSON.stringify({
                    trainName: 'Shatabdi Express',
                    trainNumber: '12001',
                    fromStation: 'NDLS',
                    toStation: 'BPL',
                    date: '2026-12-30',
                    trainClass: 'CC',
                    passengers: [{ passengerName: 'No Face', age: 25, gender: 'Male', imageData: blankImageB64 }],
                }),
            },
            paxCookie
        );
        assert.equal(noFaceBooking.status, 422);
        logPass('Invalid booking & non-face photo rejection (400 / 422) verified');

        // 4. Concurrent bookings (3 parallel bookings)
        const concurrentPayloads = [
            {
                trainName: 'Shatabdi Express',
                trainNumber: '12001',
                fromStation: 'NDLS',
                toStation: 'BPL',
                date: '2026-12-30',
                trainClass: 'CC',
                passengers: [
                    { passengerName: 'Concurrent Pax 1A', age: 24, gender: 'Female', imageData: personA.dataUrl },
                    { passengerName: 'Concurrent Pax 1B', age: 28, gender: 'Male', imageData: personB.dataUrl },
                ],
            },
            {
                trainName: 'Rajdhani Express',
                trainNumber: '12951',
                fromStation: 'NDLS',
                toStation: 'BCT',
                date: '2026-12-31',
                trainClass: '2A',
                passengers: [{ passengerName: 'Concurrent Pax 2', age: 32, gender: 'Male', imageData: personA.dataUrl }],
            },
            {
                trainName: 'Vande Bharat',
                trainNumber: '22436',
                fromStation: 'NDLS',
                toStation: 'BSB',
                date: '2027-01-02',
                trainClass: 'EC',
                passengers: [{ passengerName: 'Concurrent Pax 3', age: 29, gender: 'Female', imageData: personB.dataUrl }],
            },
        ];

        const concurrentResponses = await Promise.all(
            concurrentPayloads.map((p) => apiFetch('/api/bookings/create', { method: 'POST', body: JSON.stringify(p) }, paxCookie))
        );
        const concurrentData = await Promise.all(concurrentResponses.map((r) => r.json()));
        for (let i = 0; i < concurrentResponses.length; i++) {
            assert.equal(concurrentResponses[i].status, 200);
            createdPnrs.push(concurrentData[i].pnr);
        }
        assert.equal(new Set(createdPnrs).size, 3, 'All concurrent PNRs must be unique');
        const historyList = await (await apiFetch('/api/bookings', {}, paxCookie)).json();
        assert.equal(historyList.length, 3);
        logPass('3 concurrent multi/single-passenger bookings succeeded with unique PNRs');

        // 5. TTR login, verification, manual decision & analytics consistency
        const ttrLogin = await apiFetch('/api/auth/login', {
            method: 'POST',
            body: JSON.stringify({ username: 'admin', password: 'admin123', role: 'TTR' }),
        });
        assert.equal(ttrLogin.status, 200);
        const ttrCookie = parseSetCookie(ttrLogin);

        const primaryPnr = createdPnrs[0];
        const m1 = await (await apiFetch(`/api/bookings/${primaryPnr}`, {}, ttrCookie)).json();
        const v1 = await apiFetch(
            '/api/verification/verify',
            {
                method: 'POST',
                body: JSON.stringify({
                    passengerId: m1.passengers[0].passenger_id,
                    pnrNumber: primaryPnr,
                    liveFrames: [personA.dataUrl],
                }),
            },
            ttrCookie
        );
        assert.equal(v1.status, 200);
        assert.equal((await v1.json()).status, 'AUTO_VERIFIED');

        const analytics = await (await apiFetch('/api/analytics/ttr', {}, ttrCookie)).json();
        assert.equal(analytics.stats.totalGenerated, 4);
        assert.equal(analytics.stats.verified, 1);
        assert.equal(analytics.stats.pending, 3);
        assert.equal(analytics.bookingStats.totalBookings, 3);
        assert.equal(analytics.bookingStats.partiallyVerifiedBookings, 1);
        logPass('End-to-end verification & analytics consistency verified');

        // 6. Headless Browser UI & Responsive Testing (Desktop 1280x800 + Mobile 390x844)
        await runBrowserUiAudit(primaryPnr, paxCookie, ttrCookie);

        // 7. Logout clears session
        const logoutRes = await apiFetch('/api/auth/logout', { method: 'POST' }, paxCookie);
        assert.equal(logoutRes.status, 200);
        const clearedCookie = parseSetCookie(logoutRes);
        const postLogoutMe = await apiFetch('/api/auth/me', {}, clearedCookie || '');
        assert.equal(postLogoutMe.status, 401);
        logPass('Logout clears session cookie cleanly');

        console.log('\nALL PHASE 7 END-TO-END TESTS PASSED.');
    } finally {
        const privatePaxDir = path.join(ROOT_DIR, 'private_uploads', 'passengers');
        for (const pnr of createdPnrs) {
            if (!fs.existsSync(privatePaxDir)) continue;
            for (const f of fs.readdirSync(privatePaxDir)) {
                if (f.startsWith(`${pnr}_`)) fs.unlinkSync(path.join(privatePaxDir, f));
            }
        }
        if (nextApp && !nextApp.killed) nextApp.kill();
        if (pythonApp && !pythonApp.killed) pythonApp.kill();
        if (client) await client.close().catch(() => {});
        if (mongod) await mongod.stop().catch(() => {});
    }
}

main().catch((err) => {
    console.error('\n[FAIL] Phase 7 E2E test failed:', err);
    process.exit(1);
});
