import { MongoMemoryServer } from 'mongodb-memory-server';
import { spawn } from 'child_process';
import { MongoClient } from 'mongodb';
import fs from 'fs';
import path from 'path';
import { DEFAULT_TRAINS } from './lib/trains-seed.mjs';

function loadEnvFile(filePath) {
    if (!fs.existsSync(filePath)) return;
    const lines = fs.readFileSync(filePath, 'utf8').split(/\r?\n/);
    for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line || line.startsWith('#')) continue;
        const eqIdx = line.indexOf('=');
        if (eqIdx === -1) continue;
        const key = line.slice(0, eqIdx).trim();
        let val = line.slice(eqIdx + 1).trim();
        if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
            val = val.slice(1, -1);
        }
        if (!(key in process.env)) {
            process.env[key] = val;
        }
    }
}

async function main() {
    loadEnvFile(path.join(process.cwd(), '.env'));
    loadEnvFile(path.join(process.cwd(), '.env.local'));

    const useExternalDb = process.env.USE_EXTERNAL_DB === 'true' && Boolean(process.env.DATABASE_URL);
    let mongod = null;
    let uri = process.env.DATABASE_URL;

    if (useExternalDb) {
        console.log(`Using external MongoDB at: ${uri}`);
    } else {
        console.log('Starting MongoDB Memory Server...');
        mongod = await MongoMemoryServer.create();
        uri = mongod.getUri();
        process.env.DATABASE_URL = uri;
        console.log(`MongoDB In-Memory Server Started at: ${uri}`);
    }

    // Seed DB before starting Next.js
    const client = new MongoClient(uri);
    await client.connect();
    const db = client.db('railway-system');

    console.log('Setting up MongoDB collections...');
    await db.createCollection('users').catch(() => {});
    await db.collection('users').createIndex({ username: 1 }, { unique: true });
    await db.collection('users').createIndex({ user_id: 1 }, { unique: true });

    await db.createCollection('bookings').catch(() => {});
    await db.collection('bookings').createIndex({ pnr_number: 1 }, { unique: true });
    await db.collection('bookings').createIndex({ booking_id: 1 }, { unique: true });
    await db.collection('bookings').createIndex({ user_id: 1 });

    await db.createCollection('passengers').catch(() => {});
    await db.collection('passengers').createIndex({ booking_id: 1 });
    await db.collection('passengers').createIndex({ passenger_id: 1 }, { unique: true });

    await db.createCollection('trains').catch(() => {});
    await db.collection('trains').createIndex({ train_number: 1 }, { unique: true });

    await db.createCollection('verification_logs').catch(() => {});
    await db.collection('verification_logs').createIndex({ pnr_number: 1 });
    await db.collection('verification_logs').createIndex({ passenger_id: 1 });
    await db.collection('verification_logs').createIndex({ timestamp: -1 });

    const trainCount = await db.collection('trains').countDocuments();
    if (trainCount === 0) {
        console.log('Seeding initial trains...');
        await db.collection('trains').insertMany(DEFAULT_TRAINS);
    }

    const ttrCount = await db.collection('users').countDocuments({ role: 'TTR' });
    if (ttrCount === 0) {
        const bcrypt = await import('bcryptjs');
        const hash = await bcrypt.default.hash('admin123', 10);
        await db.collection('users').insertOne({
            user_id: 'TTR-001',
            username: 'admin',
            password_hash: hash,
            role: 'TTR',
            created_at: new Date()
        });
        console.log('Created default TTR admin.');
    }

    const isWin = process.platform === 'win32';
    const faceEngineDir = path.join(process.cwd(), 'face-engine');
    const pythonCandidates = isWin
        ? [
            path.join(faceEngineDir, 'venv', 'Scripts', 'python.exe'),
            'python'
        ]
        : [
            path.join(faceEngineDir, 'venv', 'bin', 'python'),
            'python3'
        ];
    const pythonBin = pythonCandidates.find(p => !path.isAbsolute(p) || fs.existsSync(p));

    const faceEngineUrl = new URL(process.env.FACE_ENGINE_URL || 'http://127.0.0.1:8000');
    const facePort = faceEngineUrl.port || '8000';

    console.log(`Starting Python Face Engine (${pythonBin}) on port ${facePort}...`);
    const pythonApp = spawn(pythonBin, ['-m', 'uvicorn', 'server:app', '--host', '127.0.0.1', '--port', facePort], {
        cwd: faceEngineDir,
        env: process.env,
        stdio: 'inherit'
    });

    console.log('Starting Next.js Dev Server...');
    const nextBin = path.join(process.cwd(), 'node_modules', 'next', 'dist', 'bin', 'next');
    const nextApp = spawn(process.execPath, [nextBin, 'dev', '-H', '0.0.0.0'], {
        env: process.env,
        stdio: 'inherit'
    });

    let shuttingDown = false;
    const cleanup = async (code) => {
        if (shuttingDown) return;
        shuttingDown = true;
        console.log(`Shutting down... (exit code ${code ?? 0})`);
        if (!pythonApp.killed) pythonApp.kill();
        if (!nextApp.killed) nextApp.kill();
        await client.close().catch(() => {});
        if (mongod) await mongod.stop().catch(() => {});
        process.exit(code || 0);
    };

    nextApp.on('close', cleanup);
    pythonApp.on('close', (code) => {
        if (code !== null && code !== 0) {
            console.error(`Python Face Engine exited with code ${code}`);
        }
    });

    process.on('SIGINT', () => cleanup(0));
    process.on('SIGTERM', () => cleanup(0));
}

main().catch(err => {
    console.error(err);
    process.exit(1);
});
