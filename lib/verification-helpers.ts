import { Db } from 'mongodb';

export const VERIFIED_STATUSES = [
    'Verified',
    'Verified by TTR',
    'Automatically Verified',
    'AUTO_VERIFIED',
    'MANUAL_ACCEPTED',
];

export const REJECTED_STATUSES = [
    'Rejected',
    'Verification Failed / Passenger Rejected',
    'REJECTED',
];

export type StatusTone = 'emerald' | 'rose' | 'blue' | 'amber';

export function isVerifiedStatus(status?: string | null): boolean {
    if (!status) return false;
    return VERIFIED_STATUSES.includes(status);
}

export function isRejectedStatus(status?: string | null): boolean {
    if (!status) return false;
    return REJECTED_STATUSES.includes(status);
}

export function isManualRequiredStatus(status?: string | null): boolean {
    return status === 'MANUAL_REQUIRED';
}

export function getVerificationStatusBadge(status?: string | null): {
    label: string;
    tone: StatusTone;
} {
    if (status === 'AUTO_VERIFIED' || status === 'Automatically Verified') {
        return { label: 'Auto Verified', tone: 'emerald' };
    }
    if (status === 'MANUAL_ACCEPTED' || status === 'Verified by TTR') {
        return { label: 'Manual Accepted', tone: 'emerald' };
    }
    if (isVerifiedStatus(status)) {
        return { label: 'Verified', tone: 'emerald' };
    }
    if (isRejectedStatus(status)) {
        return { label: 'Rejected', tone: 'rose' };
    }
    if (isManualRequiredStatus(status)) {
        return { label: 'Manual Review', tone: 'blue' };
    }
    return { label: 'Pending', tone: 'amber' };
}

export function getBookingStatusBadge(status?: string | null): {
    label: string;
    tone: StatusTone;
} {
    if (status === 'VERIFIED') {
        return { label: 'VERIFIED', tone: 'emerald' };
    }
    if (status === 'REJECTED') {
        return { label: 'REJECTED', tone: 'rose' };
    }
    if (status === 'MANUAL_REQUIRED') {
        return { label: 'MANUAL REQUIRED', tone: 'blue' };
    }
    if (status === 'PARTIALLY_VERIFIED') {
        return { label: 'PARTIAL', tone: 'blue' };
    }
    return { label: status || 'PENDING', tone: 'amber' };
}

/**
 * Reads configurable biometric decision thresholds from environment variables.
 * Note: Default threshold values (80 / 60 on mapped score, 0.45 cosine pivot)
 * are operational heuristics for demonstration and are not scientifically validated.
 */
export function getBiometricConfig() {
    const faceEngineUrl = (process.env.FACE_ENGINE_URL || 'http://127.0.0.1:8000').replace(/\/+$/, '');
    const parsedAuto = Number(process.env.FACE_AUTO_VERIFY_THRESHOLD ?? 80);
    const parsedManual = Number(process.env.FACE_MANUAL_REVIEW_THRESHOLD ?? 60);
    const parsedPivot = Number(process.env.FACE_COSINE_PIVOT ?? 0.45);

    const autoVerifyThreshold = Number.isFinite(parsedAuto) ? Math.min(100, Math.max(0, parsedAuto)) : 80;
    const manualReviewThreshold = Number.isFinite(parsedManual)
        ? Math.min(autoVerifyThreshold, Math.max(0, parsedManual))
        : 60;
    const cosinePivot = Number.isFinite(parsedPivot) && parsedPivot > 0 && parsedPivot < 1 ? parsedPivot : 0.45;

    return {
        faceEngineUrl,
        autoVerifyThreshold,
        manualReviewThreshold,
        cosinePivot,
    };
}

/**
 * Maps InsightFace cosine similarity scores into a 0-100 confidence scale
 * relative to the configurable cosine pivot.
 */
export function computeConfidenceFromSimilarities(similarities: number[], cosinePivot = 0.45) {
    const safePivot = cosinePivot > 0 && cosinePivot < 1 ? cosinePivot : 0.45;
    const percentages = similarities.map((sim: number) => {
        const safeSim = Math.max(0, Math.min(1, Number.isFinite(sim) ? sim : 0));
        if (safeSim <= safePivot) {
            return (safeSim / safePivot) * 80;
        }
        return 80 + ((safeSim - safePivot) / (1 - safePivot)) * 20;
    });
    const avgConfidence =
        percentages.length > 0
            ? percentages.reduce((a, b) => a + b, 0) / percentages.length
            : 0;
    return { percentages, avgConfidence };
}

export function stripImageDataUrlPrefix(input: string): string {
    return input.replace(/^data:image\/[a-zA-Z0-9.+-]+;base64,/, '');
}

export async function syncBookingVerificationStatus(db: Db, bookingId: string) {
    const passengers = await db.collection('passengers').find({ booking_id: bookingId }).toArray();
    if (passengers.length === 0) return null;

    let nextBookingStatus = 'PENDING';
    const statuses = passengers.map((p) => p.verification_status as string);

    if (statuses.every((s) => VERIFIED_STATUSES.includes(s))) {
        nextBookingStatus = 'VERIFIED';
    } else if (statuses.some((s) => REJECTED_STATUSES.includes(s))) {
        nextBookingStatus = 'REJECTED';
    } else if (statuses.some((s) => s === 'MANUAL_REQUIRED')) {
        nextBookingStatus = 'MANUAL_REQUIRED';
    } else if (statuses.some((s) => VERIFIED_STATUSES.includes(s))) {
        nextBookingStatus = 'PARTIALLY_VERIFIED';
    }

    await db.collection('bookings').updateOne(
        { booking_id: bookingId },
        { $set: { status: nextBookingStatus, updated_at: new Date() } }
    );

    return nextBookingStatus;
}
