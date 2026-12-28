import { NextResponse } from 'next/server';
import { promises as fs } from 'fs';
import path from 'path';
import { getDb } from '@/lib/mongodb';
import { getSession } from '@/lib/session';

export const dynamic = 'force-dynamic';

export async function GET(
    _req: Request,
    { params }: { params: { passengerId: string } }
) {
    try {
        const session = await getSession();
        if (!session) {
            return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
        }

        const passengerId = typeof params.passengerId === 'string' ? params.passengerId.trim() : '';
        if (!passengerId || !/^[A-Za-z0-9_-]{4,64}$/.test(passengerId)) {
            return NextResponse.json({ error: 'Invalid passenger ID' }, { status: 400 });
        }

        const db = await getDb();
        const passenger = await db.collection('passengers').findOne({ passenger_id: passengerId });
        if (!passenger) {
            return NextResponse.json({ error: 'Passenger not found' }, { status: 404 });
        }

        const booking = await db.collection('bookings').findOne({ booking_id: passenger.booking_id });
        if (!booking) {
            return NextResponse.json({ error: 'Booking not found' }, { status: 404 });
        }

        if (session.role === 'PASSENGER' && booking.user_id !== session.userId) {
            return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
        }

        let resolvedPath: string | null = null;
        if (typeof passenger.photo_storage_path === 'string' && passenger.photo_storage_path) {
            const privateRoot = path.resolve(process.cwd(), 'private_uploads');
            const candidate = path.resolve(privateRoot, passenger.photo_storage_path);
            if (candidate.startsWith(privateRoot + path.sep)) {
                resolvedPath = candidate;
            }
        } else if (
            typeof passenger.photo_url === 'string' &&
            passenger.photo_url.startsWith('/uploads/')
        ) {
            const uploadsRoot = path.resolve(process.cwd(), 'public', 'uploads');
            const rel = passenger.photo_url.replace(/^\/uploads\//, '');
            const candidate = path.resolve(uploadsRoot, rel);
            if (candidate.startsWith(uploadsRoot + path.sep)) {
                resolvedPath = candidate;
            }
        }

        if (!resolvedPath) {
            return NextResponse.json({ error: 'Photo not found' }, { status: 404 });
        }

        const imageBuffer = await fs.readFile(resolvedPath);
        return new NextResponse(imageBuffer, {
            status: 200,
            headers: {
                'Content-Type': 'image/jpeg',
                'Cache-Control': 'private, no-store',
                'X-Content-Type-Options': 'nosniff',
            },
        });
    } catch {
        return NextResponse.json({ error: 'Photo not found' }, { status: 404 });
    }
}
