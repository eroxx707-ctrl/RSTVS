import { NextResponse } from 'next/server';
import { getDb } from '@/lib/mongodb';
import { getSession } from '@/lib/session';

export const dynamic = 'force-dynamic';

export async function GET() {
    try {
        const session = await getSession();
        if (!session) {
            return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
        }
        if (session.role !== 'PASSENGER') {
            return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
        }

        const db = await getDb();
        const bookings = await db.collection('bookings')
            .find({ user_id: session.userId })
            .sort({ booking_timestamp: -1 })
            .toArray();

        return NextResponse.json(bookings);
    } catch {
        console.error('Error fetching bookings');
        return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
    }
}
