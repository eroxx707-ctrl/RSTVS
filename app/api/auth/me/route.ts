import { NextResponse } from 'next/server';
import { getDb } from '@/lib/mongodb';
import { getSession } from '@/lib/session';
import { ObjectId } from 'mongodb';

export const dynamic = 'force-dynamic';

export async function GET() {
    try {
        const session = await getSession();
        if (!session || !session.userId || !ObjectId.isValid(session.userId)) {
            return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
        }

        const db = await getDb();
        const user = await db.collection('users').findOne(
            { _id: new ObjectId(session.userId) },
            { projection: { password_hash: 0 } }
        );

        if (!user) {
            return NextResponse.json({ error: 'User not found' }, { status: 404 });
        }

        return NextResponse.json(user);
    } catch {
        console.error('Error fetching user profile');
        return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
    }
}
