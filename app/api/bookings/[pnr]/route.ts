import { NextResponse } from 'next/server';
import { getDb } from '@/lib/mongodb';
import { getSession } from '@/lib/session';
import { syncBookingVerificationStatus } from '@/lib/verification-helpers';

const ALLOWED_PATCH_STATUSES = [
    'PENDING',
    'Pending',
    'AUTO_VERIFIED',
    'MANUAL_REQUIRED',
    'MANUAL_ACCEPTED',
    'REJECTED',
    'Verified',
    'Rejected',
];

export async function GET(_req: Request, { params }: { params: { pnr: string } }) {
    try {
        const session = await getSession();
        if (!session) {
            return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
        }

        const pnr = typeof params.pnr === 'string' ? params.pnr.trim() : '';
        if (!pnr || !/^[A-Za-z0-9_-]{4,24}$/.test(pnr)) {
            return NextResponse.json({ error: 'Invalid PNR format' }, { status: 400 });
        }

        const db = await getDb();
        const booking = await db.collection('bookings').findOne(
            { pnr_number: pnr },
            { projection: { face_embedding: 0 } }
        );
        if (!booking) {
            return NextResponse.json({ error: 'Ticket not found' }, { status: 404 });
        }

        if (session.role === 'PASSENGER' && booking.user_id !== session.userId) {
            return NextResponse.json({ error: 'Unauthorized ticket access' }, { status: 403 });
        }

        const passengers = await db.collection('passengers')
            .find(
                { booking_id: booking.booking_id },
                { projection: { face_embedding: 0, photo_storage_path: 0 } }
            )
            .toArray();

        return NextResponse.json({ ...booking, passengers, pnr: booking.pnr_number });
    } catch {
        console.error('Error fetching booking by PNR');
        return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
    }
}

export async function PATCH(req: Request, { params }: { params: { pnr: string } }) {
    try {
        const session = await getSession();
        if (!session) {
            return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
        }
        if (session.role !== 'TTR') {
            return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
        }

        const pnr = typeof params.pnr === 'string' ? params.pnr.trim() : '';
        if (!pnr || !/^[A-Za-z0-9_-]{4,24}$/.test(pnr)) {
            return NextResponse.json({ error: 'Invalid PNR format' }, { status: 400 });
        }

        let body: Record<string, unknown>;
        try {
            body = await req.json();
        } catch {
            return NextResponse.json({ error: 'Invalid JSON payload' }, { status: 400 });
        }

        const status = typeof body.status === 'string' ? body.status.trim() : undefined;
        const passengerId = typeof body.passengerId === 'string' ? body.passengerId.trim() : undefined;
        const verificationLog = typeof body.verificationLog === 'string' ? body.verificationLog.trim().slice(0, 500) : undefined;

        if (status !== undefined && !ALLOWED_PATCH_STATUSES.includes(status)) {
            return NextResponse.json({ error: 'Invalid verification status' }, { status: 400 });
        }
        if (status === undefined && verificationLog === undefined) {
            return NextResponse.json({ error: 'No update fields provided' }, { status: 400 });
        }

        const db = await getDb();
        const booking = await db.collection('bookings').findOne({ pnr_number: pnr });
        if (!booking) {
            return NextResponse.json({ error: 'Ticket not found' }, { status: 404 });
        }

        let modifiedCount = 0;
        let bookingStatus: string | null = null;
        if (passengerId) {
            const passenger = await db.collection('passengers').findOne({
                passenger_id: passengerId,
                booking_id: booking.booking_id,
            });
            if (!passenger) {
                return NextResponse.json({ error: 'Passenger not found for this PNR' }, { status: 404 });
            }

            if (status !== undefined) {
                const res = await db.collection('passengers').updateOne(
                    { passenger_id: passengerId, booking_id: booking.booking_id },
                    { $set: { verification_status: status, verification_timestamp: new Date() } }
                );
                modifiedCount = res.modifiedCount;
                bookingStatus = await syncBookingVerificationStatus(db, booking.booking_id);
            }
        } else {
            const setDoc: Record<string, unknown> = { updated_at: new Date() };
            if (status !== undefined) setDoc.status = status;
            if (verificationLog !== undefined) setDoc.verificationLog = verificationLog;

            const res = await db.collection('bookings').updateOne(
                { pnr_number: pnr },
                { $set: setDoc }
            );
            modifiedCount = res.modifiedCount;
            if (status !== undefined) bookingStatus = status;
        }

        if (status) {
            await db.collection('verification_logs').insertOne({
                pnr_number: pnr,
                passenger_id: passengerId || null,
                verified_by: session.userId,
                verification_status: status,
                confidence_score: null,
                decision_source: 'MANUAL_PATCH',
                timestamp: new Date(),
                ...(verificationLog ? { notes: verificationLog } : {}),
            });
        }

        return NextResponse.json({ success: true, updated: modifiedCount, bookingStatus });
    } catch {
        console.error('Error updating booking status');
        return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
    }
}
