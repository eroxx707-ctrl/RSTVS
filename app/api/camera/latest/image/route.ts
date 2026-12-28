import { NextResponse } from 'next/server';
import { getSession } from '@/lib/session';
import { readCameraCaptureBuffer } from '@/lib/camera-storage';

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

        const imageBuffer = await readCameraCaptureBuffer();
        if (!imageBuffer) {
            return NextResponse.json({ error: 'No camera capture found' }, { status: 404 });
        }

        return new NextResponse(new Uint8Array(imageBuffer), {
            status: 200,
            headers: {
                'Content-Type': 'image/jpeg',
                'Cache-Control': 'private, no-store',
                'X-Content-Type-Options': 'nosniff',
            },
        });
    } catch {
        return NextResponse.json({ error: 'Failed to load camera capture' }, { status: 500 });
    }
}
