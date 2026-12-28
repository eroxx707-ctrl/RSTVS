import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import bcrypt from 'bcryptjs';
import { MongoClient } from 'mongodb';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { DEFAULT_TRAINS } from '../lib/trains-seed.mjs';

const ROOT_DIR = process.cwd();
const NEXT_PORT = 3013;
const BASE_URL = `http://127.0.0.1:${NEXT_PORT}`;
const CAMERA_TOKEN = 'phase5-test-camera-token';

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

async function main() {
    const latestFile = path.join(ROOT_DIR, 'private_uploads', 'camera', 'esp32_latest.jpg');
    const latestMetaFile = path.join(ROOT_DIR, 'private_uploads', 'camera', 'esp32_latest.meta.json');
    const publicExposedFile = path.join(ROOT_DIR, 'public', 'uploads', 'esp32_latest.jpg');
    const backupExists = fs.existsSync(latestFile);
    const backupBytes = backupExists ? fs.readFileSync(latestFile) : null;
    const backupMetaExists = fs.existsSync(latestMetaFile);
    const backupMetaBytes = backupMetaExists ? fs.readFileSync(latestMetaFile) : null;

    let mongod = null;
    let client = null;
    let nextApp = null;

    try {
        // 1. Validate firmware files & contracts statically
        const inoPath = path.join(ROOT_DIR, 'firmware', 'esp32-cam', 'esp32-cam.ino');
        const exampleSecretsPath = path.join(ROOT_DIR, 'firmware', 'esp32-cam', 'secrets.example.h');
        const gitignorePath = path.join(ROOT_DIR, '.gitignore');

        const inoContent = fs.readFileSync(inoPath, 'utf8');
        const secretsExampleContent = fs.readFileSync(exampleSecretsPath, 'utf8');
        const gitignoreContent = fs.readFileSync(gitignorePath, 'utf8');

        assert.ok(gitignoreContent.includes('firmware/esp32-cam/secrets.h'), 'secrets.h must be gitignored');
        assert.ok(secretsExampleContent.includes('WIFI_SSID'));
        assert.ok(secretsExampleContent.includes('WIFI_PASSWORD'));
        assert.ok(secretsExampleContent.includes('RSTVS_BACKEND_UPLOAD_URL'));
        assert.ok(secretsExampleContent.includes('RSTVS_CAMERA_UPLOAD_TOKEN'));

        assert.ok(inoContent.includes('#if __has_include("secrets.h")'));
        assert.ok(inoContent.includes('config.server_port = 80'));
        assert.ok(inoContent.includes('stream_config.server_port = 81'));
        assert.ok(inoContent.includes('"/health"'));
        assert.ok(inoContent.includes('"/status"'));
        assert.ok(inoContent.includes('"/latest"'));
        assert.ok(inoContent.includes('"/capture"'));
        assert.ok(inoContent.includes('"/stream"'));
        assert.ok(inoContent.includes('x-camera-token'));
        assert.ok(inoContent.includes('maintainWiFiConnection'));
        assert.ok(inoContent.includes('capture_mutex'));
        assert.ok(inoContent.includes('sensor_mutex'));
        logPass('Firmware source & secrets template contracts verified');

        // 2. Start isolated MongoMemoryServer & built Next.js server
        mongod = await MongoMemoryServer.create({ instance: { launchTimeout: 30000 } });
        const dbUri = mongod.getUri();
        client = new MongoClient(dbUri);
        await client.connect();
        const db = client.db('railway-system');

        await db.collection('trains').insertMany(DEFAULT_TRAINS);
        const ttrHash = await bcrypt.hash('admin123', 10);
        await db.collection('users').insertOne({
            user_id: 'TTR-001',
            username: 'admin',
            password_hash: ttrHash,
            role: 'TTR',
            created_at: new Date(),
        });

        nextApp = startNextServer(NEXT_PORT, {
            DATABASE_URL: dbUri,
            JWT_SECRET: 'phase5-test-jwt-secret',
            CAMERA_UPLOAD_TOKEN: CAMERA_TOKEN,
        });
        await waitForHttp(`${BASE_URL}/login`, 45000);
        logPass('Next.js server booted for Phase 5 camera contract tests');

        // Pick a real JPEG fixture from public/uploads
        const uploadsDir = path.join(ROOT_DIR, 'public', 'uploads');
        const sampleJpgName = fs
            .readdirSync(uploadsDir)
            .find((f) => f.endsWith('.jpg') && !f.startsWith('esp32'));
        assert.ok(sampleJpgName, 'Expected a sample JPEG file in public/uploads');
        const sampleJpg = fs.readFileSync(path.join(uploadsDir, sampleJpgName));

        // 3. Test unauthorized upload rejection (missing / invalid token)
        const unauthUpload = await fetch(`${BASE_URL}/api/camera/upload`, {
            method: 'POST',
            headers: { 'Content-Type': 'image/jpeg' },
            body: sampleJpg,
        });
        assert.equal(unauthUpload.status, 401);

        const wrongTokenUpload = await fetch(`${BASE_URL}/api/camera/upload`, {
            method: 'POST',
            headers: {
                'Content-Type': 'image/jpeg',
                'x-camera-token': 'wrong-token',
            },
            body: sampleJpg,
        });
        assert.equal(wrongTokenUpload.status, 401);
        logPass('Camera upload rejects missing/invalid x-camera-token with 401');

        // 4. Test invalid payload rejection (non-JPEG, empty, oversized)
        const emptyUpload = await fetch(`${BASE_URL}/api/camera/upload`, {
            method: 'POST',
            headers: {
                'Content-Type': 'image/jpeg',
                'x-camera-token': CAMERA_TOKEN,
            },
            body: Buffer.alloc(0),
        });
        assert.equal(emptyUpload.status, 400);

        const nonJpegUpload = await fetch(`${BASE_URL}/api/camera/upload`, {
            method: 'POST',
            headers: {
                'Content-Type': 'image/jpeg',
                'x-camera-token': CAMERA_TOKEN,
            },
            body: Buffer.from('not-a-jpeg-payload'),
        });
        assert.equal(nonJpegUpload.status, 415);

        const oversizedUpload = await fetch(`${BASE_URL}/api/camera/upload`, {
            method: 'POST',
            headers: {
                'Content-Type': 'image/jpeg',
                'x-camera-token': CAMERA_TOKEN,
            },
            body: Buffer.alloc(2 * 1024 * 1024 + 64, 0xff),
        });
        assert.equal(oversizedUpload.status, 413);
        logPass('Camera upload validates empty (400), non-JPEG (415), and >2MB payloads (413)');

        // 5. Test valid ESP32-style JPEG upload with x-camera-token & x-device-id
        const validUpload = await fetch(`${BASE_URL}/api/camera/upload`, {
            method: 'POST',
            headers: {
                'Content-Type': 'image/jpeg',
                'x-camera-token': CAMERA_TOKEN,
                'x-device-id': 'ESP32-CAM-01',
            },
            body: sampleJpg,
        });
        assert.equal(validUpload.status, 200);
        const validJson = await validUpload.json();
        assert.equal(validJson.success, true);
        assert.ok(fs.existsSync(latestFile));
        assert.ok(!fs.existsSync(publicExposedFile), 'Capture must NOT be written into public/uploads');
        assert.deepEqual(fs.readFileSync(latestFile), sampleJpg);
        logPass('Authenticated ESP32-CAM JPEG upload persists to protected private_uploads/camera/esp32_latest.jpg');

        // 6. Test rewrite alias /train1/upload_only.php
        const aliasUpload = await fetch(`${BASE_URL}/train1/upload_only.php`, {
            method: 'POST',
            headers: {
                'Content-Type': 'image/jpeg',
                'x-camera-token': CAMERA_TOKEN,
            },
            body: sampleJpg,
        });
        assert.equal(aliasUpload.status, 200);
        logPass('Legacy upload rewrite /train1/upload_only.php routes to /api/camera/upload');

        // 7. Test /api/camera/latest role enforcement (unauth 401, passenger 403, TTR 200)
        const latestUnauth = await fetch(`${BASE_URL}/api/camera/latest`);
        assert.equal(latestUnauth.status, 401);

        const paxReg = await fetch(`${BASE_URL}/api/auth/register`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ username: 'pax_cam_test', password: 'password123' }),
        });
        const paxCookie = parseSetCookie(paxReg);
        const latestPax = await fetch(`${BASE_URL}/api/camera/latest`, {
            headers: { Cookie: paxCookie },
        });
        assert.equal(latestPax.status, 403);

        const ttrLogin = await fetch(`${BASE_URL}/api/auth/login`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ username: 'admin', password: 'admin123', role: 'TTR' }),
        });
        const ttrCookie = parseSetCookie(ttrLogin);
        const latestTtr = await fetch(`${BASE_URL}/api/camera/latest`, {
            headers: { Cookie: ttrCookie },
        });
        assert.equal(latestTtr.status, 200);
        const latestData = await latestTtr.json();
        assert.equal(latestData.success, true);
        assert.ok(latestData.imageUrl.startsWith('/api/camera/latest/image?t='));
        assert.ok(typeof latestData.timestamp === 'number' && latestData.timestamp > 0);
        assert.equal(latestData.stale, false);

        // Unauthenticated and passenger access to protected image route must fail
        const unauthImg = await fetch(`${BASE_URL}${latestData.imageUrl}`);
        assert.equal(unauthImg.status, 401);
        const paxImg = await fetch(`${BASE_URL}${latestData.imageUrl}`, {
            headers: { Cookie: paxCookie },
        });
        assert.equal(paxImg.status, 403);
        const publicImg = await fetch(`${BASE_URL}/uploads/esp32_latest.jpg`);
        assert.equal(publicImg.status, 404);

        const ttrImg = await fetch(`${BASE_URL}${latestData.imageUrl}`, {
            headers: { Cookie: ttrCookie },
        });
        assert.equal(ttrImg.status, 200);
        const staticBuf = Buffer.from(await ttrImg.arrayBuffer());
        assert.deepEqual(staticBuf, sampleJpg);
        logPass('TTR-only /api/camera/latest & /api/camera/latest/image retrieval verified');

        console.log('\nALL PHASE 5 CAMERA CONTRACT TESTS PASSED.');
    } finally {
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
        if (nextApp && !nextApp.killed) nextApp.kill();
        if (client) await client.close().catch(() => {});
        if (mongod) await mongod.stop().catch(() => {});
    }
}

main().catch((err) => {
    console.error('\n[FAIL] Phase 5 camera test failed:', err);
    process.exit(1);
});
