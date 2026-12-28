import { NextResponse } from 'next/server';
import { getSession } from '@/lib/session';
import { readCameraCaptureMeta } from '@/lib/camera-storage';

export const dynamic = 'force-dynamic';

export async function GET() {
    try {
        const session = await getSession();
        if (!session) {
            return NextResponse.json({ error: 'Unauthorized', success: false }, { status: 401 });
        }
        if (session.role !== 'TTR') {
            return NextResponse.json({ error: 'Forbidden', success: false }, { status: 403 });
        }

        const defaultCameraIp = process.env.ESP32_CAM_DEFAULT_IP?.trim() || '';
        const meta = await readCameraCaptureMeta();

        if (!meta) {
            return NextResponse.json(
                { error: 'No camera capture found', success: false, defaultCameraIp },
                { status: 404, headers: { 'Cache-Control': 'private, no-store' } }
            );
        }

        return NextResponse.json(
            {
                success: true,
                imageUrl: `/api/camera/latest/image?t=${meta.timestamp}`,
                timestamp: meta.timestamp,
                capturedAt: meta.capturedAt,
                sizeBytes: meta.sizeBytes,
                deviceId: meta.deviceId,
                ageMs: meta.ageMs,
                stale: meta.stale,
                defaultCameraIp,
            },
            { headers: { 'Cache-Control': 'private, no-store' } }
        );
    } catch {
        return NextResponse.json({ error: 'Failed to read camera status', success: false }, { status: 500 });
    }
}
