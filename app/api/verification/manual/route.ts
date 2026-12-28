import { NextResponse } from "next/server";
import { getDb } from "@/lib/mongodb";
import { getSession } from "@/lib/session";
import { syncBookingVerificationStatus } from "@/lib/verification-helpers";

export async function POST(req: Request) {
    try {
        const session = await getSession();
        if (!session) {
            return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
        }
        if (session.role !== "TTR") {
            return NextResponse.json({ error: "Forbidden" }, { status: 403 });
        }

        let body: Record<string, unknown>;
        try {
            body = await req.json();
        } catch {
            return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
        }

        const passengerId = typeof body.passengerId === "string" ? body.passengerId.trim() : "";
        const pnrNumber = typeof body.pnrNumber === "string" ? body.pnrNumber.trim() : "";
        const action = typeof body.action === "string" ? body.action.trim() : "";
        const customNotes = typeof body.notes === "string" ? body.notes.trim().slice(0, 300) : "";

        if (!passengerId || !pnrNumber || (action !== "ACCEPT" && action !== "REJECT")) {
            return NextResponse.json({ error: "Invalid parameters" }, { status: 400 });
        }

        const db = await getDb();
        const booking = await db.collection("bookings").findOne({ pnr_number: pnrNumber });
        if (!booking) {
            return NextResponse.json({ error: "Booking not found" }, { status: 404 });
        }

        const passenger = await db.collection("passengers").findOne({
            passenger_id: passengerId,
            booking_id: booking.booking_id,
        });
        if (!passenger) {
            return NextResponse.json({ error: "Passenger not found for this PNR" }, { status: 404 });
        }

        const status = action === "ACCEPT" ? "MANUAL_ACCEPTED" : "REJECTED";
        const timestamp = new Date();

        await db.collection("passengers").updateOne(
            { passenger_id: passengerId, booking_id: booking.booking_id },
            {
                $set: {
                    verification_status: status,
                    verification_timestamp: timestamp,
                    manual_reviewed_by: session.userId,
                },
            }
        );

        const bookingStatus = await syncBookingVerificationStatus(db, booking.booking_id);

        const existingConfidence =
            typeof passenger.verification_confidence === "number"
                ? Number(passenger.verification_confidence.toFixed(2))
                : null;

        await db.collection("verification_logs").insertOne({
            pnr_number: pnrNumber,
            passenger_id: passengerId,
            verified_by: session.userId,
            verification_status: status,
            confidence_score: existingConfidence,
            decision_source: "MANUAL",
            timestamp,
            notes: customNotes || `Manually ${action === "ACCEPT" ? "approved" : "rejected"} by TTR`,
        });

        return NextResponse.json({ success: true, status, bookingStatus });
    } catch {
        console.error("Manual verification error");
        return NextResponse.json({ error: "Internal server error" }, { status: 500 });
    }
}
