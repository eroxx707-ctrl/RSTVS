import { promises as fs } from 'fs';
import path from 'path';
import crypto from 'crypto';

export interface CameraCaptureMeta {
    timestamp: number;
    capturedAt: string;
    sizeBytes: number;
    deviceId: string;
    sha256: string;
}

const PRIVATE_CAMERA_DIR = path.join(process.cwd(), 'private_uploads', 'camera');
const CAMERA_IMAGE_PATH = path.join(PRIVATE_CAMERA_DIR, 'esp32_latest.jpg');
const CAMERA_TMP_PATH = path.join(PRIVATE_CAMERA_DIR, 'esp32_latest.tmp.jpg');
const CAMERA_META_PATH = path.join(PRIVATE_CAMERA_DIR, 'esp32_latest.meta.json');
const CAMERA_META_TMP_PATH = path.join(PRIVATE_CAMERA_DIR, 'esp32_latest.meta.tmp.json');

export function getMaxCaptureAgeMs(): number {
    const parsed = Number(process.env.CAMERA_MAX_AGE_MS ?? 300000);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 300000;
}

export function sanitizeDeviceId(raw: string | null): string {
    const cleaned = (raw || '').trim().replace(/[^A-Za-z0-9_.-]/g, '').slice(0, 48);
    return cleaned || 'ESP32-CAM';
}

export async function saveCameraCapture(
    buffer: Buffer,
    rawDeviceId: string | null
): Promise<CameraCaptureMeta> {
    await fs.mkdir(PRIVATE_CAMERA_DIR, { recursive: true });

    let prevTimestamp = 0;
    try {
        const existingRaw = await fs.readFile(CAMERA_META_PATH, 'utf8');
        const parsed = JSON.parse(existingRaw) as Partial<CameraCaptureMeta>;
        if (typeof parsed.timestamp === 'number' && Number.isFinite(parsed.timestamp)) {
            prevTimestamp = parsed.timestamp;
        }
    } catch {
        // Ignore missing or unreadable prior metadata
    }

    const now = Date.now();
    // Guarantee strictly monotonic timestamps even on exFAT or sub-millisecond uploads
    const timestamp = Math.max(now, prevTimestamp + 1);
    const meta: CameraCaptureMeta = {
        timestamp,
        capturedAt: new Date(timestamp).toISOString(),
        sizeBytes: buffer.length,
        deviceId: sanitizeDeviceId(rawDeviceId),
        sha256: crypto.createHash('sha256').update(buffer).digest('hex'),
    };

    await fs.writeFile(CAMERA_TMP_PATH, buffer);
    await fs.rename(CAMERA_TMP_PATH, CAMERA_IMAGE_PATH);

    await fs.writeFile(CAMERA_META_TMP_PATH, JSON.stringify(meta));
    await fs.rename(CAMERA_META_TMP_PATH, CAMERA_META_PATH);

    return meta;
}

export async function readCameraCaptureMeta(): Promise<
    (CameraCaptureMeta & { ageMs: number; stale: boolean }) | null
> {
    try {
        const stats = await fs.stat(CAMERA_IMAGE_PATH);
        let meta: CameraCaptureMeta | null = null;
        try {
            const raw = await fs.readFile(CAMERA_META_PATH, 'utf8');
            const parsed = JSON.parse(raw) as Partial<CameraCaptureMeta>;
            if (typeof parsed.timestamp === 'number' && Number.isFinite(parsed.timestamp)) {
                meta = {
                    timestamp: parsed.timestamp,
                    capturedAt:
                        typeof parsed.capturedAt === 'string'
                            ? parsed.capturedAt
                            : new Date(parsed.timestamp).toISOString(),
                    sizeBytes: typeof parsed.sizeBytes === 'number' ? parsed.sizeBytes : stats.size,
                    deviceId: typeof parsed.deviceId === 'string' ? parsed.deviceId : 'ESP32-CAM',
                    sha256: typeof parsed.sha256 === 'string' ? parsed.sha256 : '',
                };
            }
        } catch {
            // Fall back to file stat when sidecar is absent
        }

        const timestamp = meta?.timestamp ?? Math.round(stats.mtimeMs);
        const ageMs = Math.max(0, Date.now() - timestamp);
        const stale = ageMs > getMaxCaptureAgeMs();

        return {
            timestamp,
            capturedAt: meta?.capturedAt ?? new Date(timestamp).toISOString(),
            sizeBytes: meta?.sizeBytes ?? stats.size,
            deviceId: meta?.deviceId ?? 'ESP32-CAM',
            sha256: meta?.sha256 ?? '',
            ageMs,
            stale,
        };
    } catch {
        return null;
    }
}

export async function readCameraCaptureBuffer(): Promise<Buffer | null> {
    try {
        return await fs.readFile(CAMERA_IMAGE_PATH);
    } catch {
        return null;
    }
}
