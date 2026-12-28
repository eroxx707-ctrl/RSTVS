import { NextResponse } from 'next/server';
import { getDb } from '@/lib/mongodb';
import { getSession } from '@/lib/session';
import { ObjectId } from 'mongodb';

export async function PUT(req: Request) {
    try {
        const session = await getSession();
        if (!session || !session.userId || !ObjectId.isValid(session.userId)) {
            return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
        }

        let body: Record<string, unknown>;
        try {
            body = await req.json();
        } catch {
            return NextResponse.json({ error: 'Invalid JSON payload' }, { status: 400 });
        }

        const updates: Record<string, unknown> = { updated_at: new Date() };

        if (body.full_name !== undefined) {
            if (typeof body.full_name !== 'string' || body.full_name.trim().length > 120) {
                return NextResponse.json({ error: 'Invalid full_name' }, { status: 400 });
            }
            updates.full_name = body.full_name.trim();
        }

        if (body.email !== undefined) {
            if (typeof body.email !== 'string' || body.email.trim().length > 150) {
                return NextResponse.json({ error: 'Invalid email' }, { status: 400 });
            }
            const trimmedEmail = body.email.trim();
            if (trimmedEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
                return NextResponse.json({ error: 'Invalid email format' }, { status: 400 });
            }
            updates.email = trimmedEmail;
        }

        if (body.phone !== undefined) {
            if (typeof body.phone !== 'string' || body.phone.trim().length > 30) {
                return NextResponse.json({ error: 'Invalid phone number' }, { status: 400 });
            }
            updates.phone = body.phone.trim();
        }

        if (body.address !== undefined) {
            if (typeof body.address !== 'string' || body.address.trim().length > 300) {
                return NextResponse.json({ error: 'Invalid address' }, { status: 400 });
            }
            updates.address = body.address.trim();
        }

        const db = await getDb();
        const result = await db.collection('users').updateOne(
            { _id: new ObjectId(session.userId) },
            { $set: updates }
        );

        if (result.matchedCount === 0) {
            return NextResponse.json({ error: 'User not found' }, { status: 404 });
        }

        return NextResponse.json({ success: true });
    } catch {
        console.error('Error updating user profile');
        return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
    }
}
