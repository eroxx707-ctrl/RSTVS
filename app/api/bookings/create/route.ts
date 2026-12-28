import { NextResponse } from 'next/server';
import { getDb } from '@/lib/mongodb';
import { getSession } from '@/lib/session';
import { getBiometricConfig, stripImageDataUrlPrefix } from '@/lib/verification-helpers';
import fs from 'fs';
import path from 'path';
import { ObjectId } from 'mongodb';

const MAX_PASSENGERS_PER_BOOKING = 6;
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

class FaceEngineUnavailableError extends Error {}
class NoFaceDetectedError extends Error {}

function calculateFare(basePerPassenger: number, passengerCount: number, trainClass: string) {
    const classMultipliers: Record<string, number> = {
        SL: 0.6,
        '3A': 1.0,
        '2A': 1.4,
        '1A': 2.0,
        CC: 0.9,
        EC: 1.5,
    };
    const mult = classMultipliers[trainClass] ?? 1.0;
    const base = Math.round(basePerPassenger * mult * passengerCount);
    const taxes = Math.round(base * 0.05);
    return {
        base,
        taxes,
        total: base + taxes,
    };
}

export async function POST(req: Request) {
    const writtenFiles: string[] = [];
    const cleanupWrittenFiles = () => {
        for (const f of writtenFiles) {
            try {
                if (fs.existsSync(f)) fs.unlinkSync(f);
            } catch {}
        }
    };

    try {
        const session = await getSession();
        if (!session) {
            return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
        }
        if (session.role !== 'PASSENGER') {
            return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
        }

        let body: Record<string, unknown>;
        try {
            body = await req.json();
        } catch {
            return NextResponse.json({ error: 'Invalid JSON payload' }, { status: 400 });
        }

        const trainName = typeof body.trainName === 'string' ? body.trainName.trim() : '';
        const trainNumber = typeof body.trainNumber === 'string' ? body.trainNumber.trim() : '';
        const fromStation = typeof body.fromStation === 'string' ? body.fromStation.trim() : '';
        const toStation = typeof body.toStation === 'string' ? body.toStation.trim() : '';
        const date = typeof body.date === 'string' ? body.date.trim() : '';
        const trainClass = typeof body.trainClass === 'string' && body.trainClass.trim() !== 'All Classes'
            ? body.trainClass.trim()
            : 'SL';
        const quota = typeof body.quota === 'string' && body.quota.trim() ? body.quota.trim() : 'GENERAL';

        if (!trainName || !trainNumber || !fromStation || !toStation || !date) {
            return NextResponse.json({ error: 'Missing required train or journey fields' }, { status: 400 });
        }

        const rawPassengers = Array.isArray(body.passengers) && body.passengers.length > 0
            ? body.passengers
            : [{ passengerName: body.passengerName, age: body.age, gender: body.gender, imageData: body.imageData }];

        if (rawPassengers.length === 0 || rawPassengers.length > MAX_PASSENGERS_PER_BOOKING) {
            return NextResponse.json(
                { error: `Booking must contain between 1 and ${MAX_PASSENGERS_PER_BOOKING} passengers` },
                { status: 400 }
            );
        }

        const validatedPassengers = rawPassengers.map((p: unknown) => {
            if (typeof p !== 'object' || p === null) return null;
            const rec = p as Record<string, unknown>;
            const passengerName = typeof rec.passengerName === 'string' ? rec.passengerName.trim() : '';
            const imageData = typeof rec.imageData === 'string' ? rec.imageData : '';
            const ageNum = typeof rec.age === 'number' ? rec.age : Number(rec.age ?? 25);
            const gender = typeof rec.gender === 'string' && rec.gender.trim() ? rec.gender.trim() : 'Not Specified';

            if (!passengerName || passengerName.length > 100 || !imageData) return null;
            if (!Number.isFinite(ageNum) || ageNum < 1 || ageNum > 120) return null;

            const base64Data = stripImageDataUrlPrefix(imageData);
            const buffer = Buffer.from(base64Data, 'base64');
            if (buffer.length === 0 || buffer.length > MAX_IMAGE_BYTES) return null;

            return {
                passengerName,
                age: Math.round(ageNum),
                gender: gender.slice(0, 30),
                base64Data,
                buffer,
            };
        });

        if (validatedPassengers.some((p) => p === null)) {
            return NextResponse.json({ error: 'Invalid passenger details or image payload' }, { status: 400 });
        }

        const db = await getDb();
        let pnr = '';
        for (let attempt = 0; attempt < 5; attempt++) {
            const candidate = Math.floor(1000000000 + Math.random() * 9000000000).toString();
            const exists = await db.collection('bookings').findOne({ pnr_number: candidate }, { projection: { _id: 1 } });
            if (!exists) {
                pnr = candidate;
                break;
            }
        }
        if (!pnr) {
            return NextResponse.json({ error: 'Unable to allocate unique PNR' }, { status: 500 });
        }

        const trainRecord = await db.collection('trains').findOne({ train_number: trainNumber });
        const departureTime = trainRecord?.departure_time || (typeof body.departure === 'string' ? body.departure : '06:00');
        const arrivalTime = trainRecord?.arrival_time || (typeof body.arrival === 'string' ? body.arrival : '14:00');
        const duration = trainRecord?.duration || (typeof body.duration === 'string' ? body.duration : '8h 00m');
        const baseFarePerPax = typeof trainRecord?.base_fare === 'number' ? trainRecord.base_fare : 1250;

        const bookingId = new ObjectId().toString();
        const privatePassengersDir = path.join(process.cwd(), 'private_uploads', 'passengers');
        fs.mkdirSync(privatePassengersDir, { recursive: true });

        const { faceEngineUrl } = getBiometricConfig();
        const validPassengers = validatedPassengers as NonNullable<(typeof validatedPassengers)[number]>[];

        const passengerDocs = await Promise.all(
            validPassengers.map(async (p, index) => {
                const passengerId = new ObjectId().toString();
                const fileName = `${pnr}_${index}.jpg`;
                const relativeStoragePath = path.join('passengers', fileName);
                const fullPath = path.join(privatePassengersDir, fileName);

                fs.writeFileSync(fullPath, p.buffer);
                writtenFiles.push(fullPath);

                const seatNumber = `${['A', 'B', 'S'][Math.floor(Math.random() * 3)]}${Math.floor(Math.random() * 72) + 1}`;

                let response: Response;
                try {
                    response = await fetch(`${faceEngineUrl}/embed`, {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ image_base64: p.base64Data }),
                    });
                } catch {
                    throw new FaceEngineUnavailableError('Facial recognition service is unavailable. Please try again.');
                }

                if (!response.ok) {
                    if (response.status >= 500) {
                        throw new FaceEngineUnavailableError('Facial recognition service returned an error. Please try again.');
                    }
                    throw new NoFaceDetectedError(`Invalid photo for ${p.passengerName}. Please capture a clear front-facing photo.`);
                }

                const data = await response.json();
                if (data.status !== 'SUCCESS' || !Array.isArray(data.embedding)) {
                    throw new NoFaceDetectedError(`No clear face detected for ${p.passengerName}. Please retake the photo.`);
                }

                return {
                    passenger_id: passengerId,
                    booking_id: bookingId,
                    passenger_name: p.passengerName,
                    age: p.age,
                    gender: p.gender,
                    seat_number: seatNumber,
                    photo_url: `/api/passengers/${passengerId}/photo`,
                    photo_storage_path: relativeStoragePath,
                    face_embedding: data.embedding,
                    verification_status: 'Pending',
                    verification_confidence: null,
                    verification_timestamp: null,
                };
            })
        );

        const fare = calculateFare(baseFarePerPax, passengerDocs.length, trainClass);

        await db.collection('bookings').insertOne({
            booking_id: bookingId,
            pnr_number: pnr,
            user_id: session.userId,
            train_id: trainRecord?.train_id || trainNumber,
            train_name: trainRecord?.train_name || trainName,
            train_number: trainNumber,
            from_station: fromStation,
            to_station: toStation,
            journey_date: date,
            departure_time: departureTime,
            arrival_time: arrivalTime,
            duration,
            class_type: trainClass,
            quota_type: quota,
            passenger_count: passengerDocs.length,
            fare,
            booking_timestamp: new Date(),
            status: 'PENDING',
        });

        try {
            await db.collection('passengers').insertMany(passengerDocs);
        } catch (insertErr) {
            await db.collection('bookings').deleteOne({ booking_id: bookingId }).catch(() => {});
            throw insertErr;
        }

        return NextResponse.json({ success: true, pnr, passengerCount: passengerDocs.length, fare });
    } catch (err: unknown) {
        cleanupWrittenFiles();
        if (err instanceof NoFaceDetectedError) {
            return NextResponse.json({ error: err.message }, { status: 422 });
        }
        if (err instanceof FaceEngineUnavailableError) {
            return NextResponse.json({ error: err.message }, { status: 503 });
        }
        console.error('Booking creation error');
        return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
    }
}
