import { MongoClient } from 'mongodb';
import bcrypt from 'bcryptjs';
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

    const uri = process.env.DATABASE_URL || 'mongodb://localhost:27017/railway-system';
    const client = new MongoClient(uri, { serverSelectionTimeoutMS: 5000 });

    try {
        await client.connect();
        const db = client.db('railway-system');

        const username = process.env.SEED_TTR_USERNAME || 'admin';
        const password = process.env.SEED_TTR_PASSWORD || 'admin123';
        const hashedPassword = await bcrypt.hash(password, 10);

        await db.collection('users').updateOne(
            { username },
            {
                $setOnInsert: {
                    user_id: 'TTR-001',
                    username,
                    password_hash: hashedPassword,
                    role: 'TTR',
                    created_at: new Date(),
                },
            },
            { upsert: true }
        );

        console.log(`Seeded TTR user (${username}) into railway-system.`);

        const trainCount = await db.collection('trains').countDocuments();
        if (trainCount === 0) {
            await db.collection('trains').insertMany(DEFAULT_TRAINS);
            console.log(`Seeded ${DEFAULT_TRAINS.length} trains into railway-system.`);
        }
    } finally {
        await client.close();
    }
}

main().catch((err) => {
    console.error('Database seed failed:', err);
    process.exit(1);
});
