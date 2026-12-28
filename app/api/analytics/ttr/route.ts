import { NextResponse } from 'next/server';
import { getDb } from '@/lib/mongodb';
import { getSession } from '@/lib/session';
import {
    isManualRequiredStatus,
    isRejectedStatus,
    isVerifiedStatus,
} from '@/lib/verification-helpers';

export const dynamic = 'force-dynamic';

export async function GET() {
    try {
        const session = await getSession();
        if (!session) {
            return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
        }
        if (session.role !== 'TTR') {
            return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
        }

        const db = await getDb();
        const [passengers, bookings, rawLogs, ttrUsers, totalLogs] = await Promise.all([
            db
                .collection('passengers')
                .find({}, { projection: { face_embedding: 0, photo_storage_path: 0 } })
                .toArray(),
            db
                .collection('bookings')
                .find({}, { projection: { face_embedding: 0 } })
                .sort({ booking_timestamp: -1 })
                .toArray(),
            db
                .collection('verification_logs')
                .find({})
                .sort({ timestamp: -1 })
                .limit(20)
                .toArray(),
            db
                .collection('users')
                .find({ role: 'TTR' }, { projection: { password_hash: 0 } })
                .toArray(),
            db.collection('verification_logs').countDocuments(),
        ]);

        const totalGenerated = passengers.length;
        const verified = passengers.filter((p) => isVerifiedStatus(p.verification_status)).length;
        const rejected = passengers.filter((p) => isRejectedStatus(p.verification_status)).length;
        const manualRequired = passengers.filter((p) => isManualRequiredStatus(p.verification_status)).length;
        const pending = totalGenerated - verified - rejected;
        const unverifiedPending = Math.max(0, pending - manualRequired);

        const autoVerified = passengers.filter((p) =>
            ['AUTO_VERIFIED', 'Automatically Verified', 'Verified'].includes(p.verification_status)
        ).length;
        const manualAccepted = passengers.filter((p) =>
            ['MANUAL_ACCEPTED', 'Verified by TTR'].includes(p.verification_status)
        ).length;

        const bookingStats = {
            totalBookings: bookings.length,
            verifiedBookings: bookings.filter((b) => b.status === 'VERIFIED').length,
            partiallyVerifiedBookings: bookings.filter((b) => b.status === 'PARTIALLY_VERIFIED').length,
            manualRequiredBookings: bookings.filter((b) => b.status === 'MANUAL_REQUIRED').length,
            rejectedBookings: bookings.filter((b) => b.status === 'REJECTED').length,
            pendingBookings: bookings.filter((b) => !b.status || b.status === 'PENDING').length,
        };

        const passengerById = new Map(passengers.map((p) => [p.passenger_id, p]));
        const bookingById = new Map(bookings.map((b) => [b.booking_id, b]));
        const verifierById = new Map(
            ttrUsers.map((u) => [u._id.toString(), (u.full_name as string) || (u.username as string) || 'TTR'])
        );

        const scoredPassengers = passengers.filter((p) => typeof p.verification_confidence === 'number');
        const averageConfidence =
            scoredPassengers.length > 0
                ? Number(
                      (
                          scoredPassengers.reduce((sum, p) => sum + Number(p.verification_confidence), 0) /
                          scoredPassengers.length
                      ).toFixed(2)
                  )
                : null;

        const recentLogs = rawLogs.map((log) => {
            const pass = passengerById.get(log.passenger_id);
            const resolvedStatus = log.verification_status || log.verification_result || 'Unknown';
            const scoreStr =
                typeof log.confidence_score === 'number'
                    ? `Confidence: ${log.confidence_score.toFixed(1)}%`
                    : 'Confidence: N/A';
            const notesStr = typeof log.notes === 'string' && log.notes.trim() ? log.notes.trim() : '';

            return {
                id: log._id.toString(),
                pnr: log.pnr_number,
                passengerId: log.passenger_id || null,
                passengerName: pass ? pass.passenger_name : 'Unknown',
                seatNumber: pass ? pass.seat_number : null,
                status: resolvedStatus,
                confidenceScore: typeof log.confidence_score === 'number' ? log.confidence_score : null,
                decisionSource: log.decision_source || (typeof log.confidence_score === 'number' ? 'BIOMETRIC' : 'MANUAL'),
                verifiedBy: verifierById.get(log.verified_by) || log.verified_by || 'System',
                timestamp: log.timestamp ? new Date(log.timestamp).toISOString() : null,
                notes: notesStr,
                log: notesStr ? `${notesStr} • ${scoreStr}` : scoreStr,
            };
        });

        const activeBookings = bookings.slice(0, 20).map((b) => ({
            booking_id: b.booking_id,
            pnr_number: b.pnr_number,
            train_name: b.train_name,
            train_number: b.train_number,
            from_station: b.from_station,
            to_station: b.to_station,
            journey_date: b.journey_date,
            departure_time: b.departure_time,
            arrival_time: b.arrival_time,
            class_type: b.class_type,
            quota_type: b.quota_type,
            passenger_count: b.passenger_count,
            status: b.status || 'PENDING',
            booking_timestamp: b.booking_timestamp ? new Date(b.booking_timestamp).toISOString() : null,
        }));

        const coachPassengers = passengers
            .map((p) => {
                const b = bookingById.get(p.booking_id);
                if (!b) return null;
                return {
                    passenger_id: p.passenger_id,
                    passenger_name: p.passenger_name,
                    age: p.age,
                    gender: p.gender,
                    seat_number: p.seat_number,
                    verification_status: p.verification_status || 'Pending',
                    verification_confidence:
                        typeof p.verification_confidence === 'number' ? p.verification_confidence : null,
                    pnr_number: b.pnr_number,
                    train_name: b.train_name,
                    train_number: b.train_number,
                    class_type: b.class_type || 'SL',
                    from_station: b.from_station,
                    to_station: b.to_station,
                    journey_date: b.journey_date,
                };
            })
            .filter(Boolean);

        return NextResponse.json({
            stats: {
                totalGenerated,
                verified,
                rejected,
                pending,
            },
            breakdown: {
                autoVerified,
                manualAccepted,
                manualRequired,
                unverifiedPending,
                rejected,
                averageConfidence,
                totalVerificationEvents: totalLogs,
            },
            bookingStats,
            recentLogs,
            activeBookings,
            coachPassengers,
        });
    } catch {
        console.error('Dashboard Analytics Error');
        return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
    }
}
