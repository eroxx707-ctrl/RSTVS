import { NextResponse } from 'next/server';
import crypto from 'crypto';
import { getSession } from '@/lib/session';
import { saveCameraCapture } from '@/lib/camera-storage';

const MAX_UPLOAD_BYTES = 2 * 1024 * 1024; // 2 MB cap for ESP32-CAM JPEG frames

function isValidToken(provided: string | null, expected: string | undefined): boolean {
    if (!provided || !expected) return false;
    const a = Buffer.from(provided);
    const b = Buffer.from(expected);
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
}

function isJpegBuffer(buffer: Buffer): boolean {
    return buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
}

export async function POST(req: Request) {
    try {
        const configuredToken = process.env.CAMERA_UPLOAD_TOKEN?.trim();
        const headerToken =
            req.headers.get('x-camera-token') ||
            req.headers.get('authorization')?.replace(/^Bearer\s+/i, '') ||
            null;

        const hasValidDeviceToken = isValidToken(headerToken, configuredToken);
        if (!hasValidDeviceToken) {
            const session = await getSession();
            if (!session || session.role !== 'TTR') {
                return NextResponse.json({ error: 'Unauthorized camera upload' }, { status: 401 });
            }
        }

        const contentLength = Number(req.headers.get('content-length') || 0);
        if (contentLength > MAX_UPLOAD_BYTES) {
            return NextResponse.json({ error: 'Payload too large' }, { status: 413 });
        }

        const arrayBuffer = await req.arrayBuffer();
        const buffer = Buffer.from(arrayBuffer);

        if (buffer.length === 0) {
            return NextResponse.json({ error: 'Empty payload' }, { status: 400 });
        }
        if (buffer.length > MAX_UPLOAD_BYTES) {
            return NextResponse.json({ error: 'Payload too large' }, { status: 413 });
        }
        if (!isJpegBuffer(buffer)) {
            return NextResponse.json({ error: 'Invalid image format (JPEG required)' }, { status: 415 });
        }

        const meta = await saveCameraCapture(buffer, req.headers.get('x-device-id'));

        return NextResponse.json({
            success: true,
            message: 'Image uploaded successfully',
            timestamp: meta.timestamp,
            capturedAt: meta.capturedAt,
            sizeBytes: meta.sizeBytes,
            deviceId: meta.deviceId,
        });
    } catch {
        console.error('Error handling camera upload');
        return NextResponse.json({ error: 'Failed to process image' }, { status: 500 });
    }
}
