import { NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';
import { getDb } from '@/lib/mongodb';
import { createSession } from '@/lib/session';
import { ObjectId } from 'mongodb';

export async function POST(req: Request) {
    try {
        let body: Record<string, unknown>;
        try {
            body = await req.json();
        } catch {
            return NextResponse.json({ error: 'Invalid JSON payload' }, { status: 400 });
        }

        const rawUsername = typeof body.username === 'string' ? body.username.trim() : '';
        const password = typeof body.password === 'string' ? body.password : '';

        if (!rawUsername || !password) {
            return NextResponse.json({ error: 'Username and password are required' }, { status: 400 });
        }

        if (rawUsername.length < 3 || rawUsername.length > 40 || !/^[a-zA-Z0-9._-]+$/.test(rawUsername)) {
            return NextResponse.json(
                { error: 'Username must be 3-40 characters (letters, numbers, ., _, - only)' },
                { status: 400 }
            );
        }

        if (password.length < 6 || password.length > 128) {
            return NextResponse.json(
                { error: 'Password must be between 6 and 128 characters' },
                { status: 400 }
            );
        }

        const db = await getDb();
        const existingUser = await db.collection('users').findOne({ username: rawUsername });

        if (existingUser) {
            return NextResponse.json({ error: 'Username already exists' }, { status: 409 });
        }

        const hashedPassword = await bcrypt.hash(password, 10);
        const result = await db.collection('users').insertOne({
            user_id: new ObjectId().toString(),
            username: rawUsername,
            password_hash: hashedPassword,
            role: 'PASSENGER',
            created_at: new Date(),
        });

        await createSession(result.insertedId.toString(), 'PASSENGER');
        return NextResponse.json({ success: true, role: 'PASSENGER' });
    } catch (error: unknown) {
        if (typeof error === 'object' && error !== null && 'code' in error && (error as { code?: number }).code === 11000) {
            return NextResponse.json({ error: 'Username already exists' }, { status: 409 });
        }
        console.error('Registration error');
        return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
    }
}
