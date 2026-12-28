import { NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';
import { getDb } from '@/lib/mongodb';
import { createSession } from '@/lib/session';

export async function POST(req: Request) {
    try {
        let body: Record<string, unknown>;
        try {
            body = await req.json();
        } catch {
            return NextResponse.json({ error: 'Invalid JSON payload' }, { status: 400 });
        }

        const username = typeof body.username === 'string' ? body.username.trim() : '';
        const password = typeof body.password === 'string' ? body.password : '';
        const role = typeof body.role === 'string' ? body.role.trim() : '';

        if (!username || !password || (role !== 'PASSENGER' && role !== 'TTR')) {
            return NextResponse.json({ error: 'Missing or invalid credentials/role' }, { status: 400 });
        }

        const db = await getDb();
        const user = await db.collection('users').findOne({ username });

        if (!user || user.role !== role) {
            return NextResponse.json({ error: 'Invalid credentials or role' }, { status: 401 });
        }

        const isValid = await bcrypt.compare(password, user.password_hash);
        if (!isValid) {
            return NextResponse.json({ error: 'Invalid credentials or role' }, { status: 401 });
        }

        await createSession(user._id.toString(), user.role);
        return NextResponse.json({ success: true, role: user.role });
    } catch {
        console.error('Login error');
        return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
    }
}
