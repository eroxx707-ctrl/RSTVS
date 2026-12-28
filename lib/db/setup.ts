import bcrypt from 'bcryptjs';
import clientPromise from '../mongodb';
import { DEFAULT_TRAINS } from '../trains-seed.mjs';

async function setupDatabase() {
    try {
        const client = await clientPromise;
        const db = client.db('railway-system');

        console.log('Setting up MongoDB collections and indexes...');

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

        console.log('Database setup complete.');

        const trainCount = await db.collection('trains').countDocuments();
        if (trainCount === 0) {
            console.log('Seeding initial trains...');
            await db.collection('trains').insertMany(DEFAULT_TRAINS);
        }

        const ttrCount = await db.collection('users').countDocuments({ role: 'TTR' });
        if (ttrCount === 0) {
            const seedUsername = process.env.SEED_TTR_USERNAME || 'admin';
            const seedPassword = process.env.SEED_TTR_PASSWORD || 'admin123';
            const hash = await bcrypt.hash(seedPassword, 10);
            await db.collection('users').insertOne({
                user_id: 'TTR-001',
                username: seedUsername,
                password_hash: hash,
                role: 'TTR',
                created_at: new Date()
            });
            console.log(`Created default TTR user (${seedUsername}).`);
        }

        process.exit(0);
    } catch (error) {
        console.error('Error setting up database:', error);
        process.exit(1);
    }
}

setupDatabase();
