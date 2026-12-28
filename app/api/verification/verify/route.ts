import { NextResponse } from "next/server";
import { getDb } from "@/lib/mongodb";
import { getSession } from "@/lib/session";
import {
    computeConfidenceFromSimilarities,
    getBiometricConfig,
    stripImageDataUrlPrefix,
    syncBookingVerificationStatus,
} from "@/lib/verification-helpers";

const MAX_LIVE_FRAMES = 10;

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
        const liveFrames = Array.isArray(body.liveFrames) ? body.liveFrames : [];

        if (!passengerId || !pnrNumber || liveFrames.length === 0 || liveFrames.length > MAX_LIVE_FRAMES) {
            return NextResponse.json({ error: "Missing or invalid verification parameters" }, { status: 400 });
        }

        if (!liveFrames.every((f) => typeof f === "string" && f.length > 0)) {
            return NextResponse.json({ error: "Invalid frame payload" }, { status: 400 });
        }

        const db = await getDb();
        const booking = await db.collection("bookings").findOne({ pnr_number: pnrNumber });
        if (!booking) {
            return NextResponse.json({ error: "Booking not found" }, { status: 404 });
        }

        let passenger: Record<string, unknown> | null = null;
        if (passengerId !== "legacy_1") {
            passenger = await db.collection("passengers").findOne({
                passenger_id: passengerId,
                booking_id: booking.booking_id,
            });
        } else if (booking.face_embedding) {
            passenger = {
                passenger_id: "legacy_1",
                face_embedding: booking.face_embedding,
                photo_url: null,
            };
        }

        if (!passenger) {
            return NextResponse.json({ error: "Passenger not found for this PNR" }, { status: 404 });
        }

        const { faceEngineUrl, autoVerifyThreshold, manualReviewThreshold, cosinePivot } = getBiometricConfig();

        if (!passenger.face_embedding) {
            if (passenger.photo_storage_path || passenger.photo_url) {
                try {
                    const fs = await import("fs/promises");
                    const path = await import("path");
                    let fullPath: string | null = null;
                    if (typeof passenger.photo_storage_path === "string" && passenger.photo_storage_path) {
                        const privateRoot = path.resolve(process.cwd(), "private_uploads");
                        const candidate = path.resolve(privateRoot, passenger.photo_storage_path);
                        if (candidate.startsWith(privateRoot + path.sep)) fullPath = candidate;
                    } else if (typeof passenger.photo_url === "string" && passenger.photo_url.startsWith("/uploads/")) {
                        const uploadsRoot = path.resolve(process.cwd(), "public", "uploads");
                        const candidate = path.resolve(uploadsRoot, passenger.photo_url.replace(/^\/uploads\//, ""));
                        if (candidate.startsWith(uploadsRoot + path.sep)) fullPath = candidate;
                    }

                    if (!fullPath) {
                        throw new Error("Invalid photo path");
                    }

                    const imageBuffer = await fs.readFile(fullPath);
                    const base64Image = imageBuffer.toString("base64");

                    const embedRes = await fetch(`${faceEngineUrl}/embed`, {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ image_base64: base64Image }),
                    });

                    if (embedRes.ok) {
                        const embedData = await embedRes.json();
                        if (embedData.status === "SUCCESS" && Array.isArray(embedData.embedding)) {
                            passenger.face_embedding = embedData.embedding;
                            await db.collection("passengers").updateOne(
                                { passenger_id: passengerId, booking_id: booking.booking_id },
                                { $set: { face_embedding: embedData.embedding } }
                            );
                        }
                    }
                } catch {
                    console.error("Self-healing embedding extraction failed");
                }
            }

            if (!passenger.face_embedding) {
                return NextResponse.json({ error: "No stored face embedding found for this passenger" }, { status: 400 });
            }
        }

        const storedEmbedding = passenger.face_embedding;
        const liveEmbeddings: number[][] = [];
        let engineReachable = false;

        for (const frame of liveFrames as string[]) {
            const base64Data = stripImageDataUrlPrefix(frame);
            try {
                const response = await fetch(`${faceEngineUrl}/embed`, {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ image_base64: base64Data }),
                });

                if (response.status < 500) {
                    engineReachable = true;
                }
                if (response.ok) {
                    const data = await response.json();
                    if (data.status === "SUCCESS" && Array.isArray(data.embedding)) {
                        liveEmbeddings.push(data.embedding);
                    }
                }
            } catch {
                console.error("Failed to extract embedding for a live frame");
            }
        }

        if (!engineReachable && liveEmbeddings.length === 0) {
            return NextResponse.json({ error: "Face recognition service unavailable" }, { status: 503 });
        }

        if (liveEmbeddings.length === 0) {
            return NextResponse.json({ error: "Could not detect faces in the provided live frames" }, { status: 400 });
        }

        let similarities: number[] = [];
        try {
            const compareResponse = await fetch(`${faceEngineUrl}/compare`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    stored_embedding: storedEmbedding,
                    live_embeddings: liveEmbeddings,
                }),
            });

            if (compareResponse.ok) {
                const data = await compareResponse.json();
                if (data.status === "SUCCESS" && Array.isArray(data.similarities)) {
                    similarities = data.similarities;
                }
            }
        } catch {
            return NextResponse.json({ error: "Face comparison service unavailable" }, { status: 503 });
        }

        if (similarities.length === 0) {
            return NextResponse.json({ error: "Comparison failed" }, { status: 500 });
        }

        const { percentages, avgConfidence } = computeConfidenceFromSimilarities(similarities, cosinePivot);

        let decisionStatus: "AUTO_VERIFIED" | "MANUAL_REQUIRED" | "REJECTED" = "REJECTED";
        let actionRequired = "NONE";

        if (avgConfidence >= autoVerifyThreshold) {
            decisionStatus = "AUTO_VERIFIED";
        } else if (avgConfidence >= manualReviewThreshold) {
            decisionStatus = "MANUAL_REQUIRED";
            actionRequired = "MANUAL_VERIFICATION";
        } else {
            decisionStatus = "REJECTED";
        }

        const timestamp = new Date();
        let bookingStatus: string | null = booking.status || "PENDING";

        if (passengerId !== "legacy_1") {
            await db.collection("passengers").updateOne(
                { passenger_id: passengerId, booking_id: booking.booking_id },
                {
                    $set: {
                        verification_status: decisionStatus,
                        verification_confidence: Number(avgConfidence.toFixed(2)),
                        verification_timestamp: timestamp,
                    },
                }
            );
            bookingStatus = (await syncBookingVerificationStatus(db, booking.booking_id)) || bookingStatus;
        }

        await db.collection("verification_logs").insertOne({
            pnr_number: pnrNumber,
            passenger_id: passengerId,
            verified_by: session.userId,
            verification_status: decisionStatus,
            confidence_score: Number(avgConfidence.toFixed(2)),
            decision_source: "BIOMETRIC",
            frames_analyzed: liveEmbeddings.length,
            thresholds: {
                auto_verify: autoVerifyThreshold,
                manual_review: manualReviewThreshold,
            },
            notes: `Biometric verification (${liveEmbeddings.length} frame(s)): ${decisionStatus}`,
            timestamp,
        });

        return NextResponse.json({
            success: true,
            confidenceScore: avgConfidence,
            status: decisionStatus,
            bookingStatus,
            actionRequired,
            framesAnalyzed: liveEmbeddings.length,
            frameSimilarities: percentages,
            rawSimilarities: similarities,
            thresholds: {
                autoVerify: autoVerifyThreshold,
                manualReview: manualReviewThreshold,
            },
        });
    } catch {
        console.error("Verification API error");
        return NextResponse.json({ error: "Internal server error" }, { status: 500 });
    }
}
