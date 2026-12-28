export interface TicketQrData {
    pnr: string;
    hash: string;
    loc: string;
    auth: string;
}

export function buildTicketQrPayload(params: {
    pnr: string;
    from: string;
    to: string;
}): string {
    const payload: TicketQrData = {
        pnr: params.pnr,
        hash: `SHA256:${params.pnr}`,
        loc: `${params.from}-${params.to}`,
        auth: 'TRUE',
    };
    return JSON.stringify(payload);
}

export function parseTicketQrPayload(rawValue: string): string | null {
    const trimmed = rawValue.trim();
    if (!trimmed) return null;

    if (/^[A-Za-z0-9_-]{4,24}$/.test(trimmed)) {
        return trimmed;
    }

    try {
        const parsed = JSON.parse(trimmed) as Partial<TicketQrData>;
        if (typeof parsed.pnr === 'string' && /^[A-Za-z0-9_-]{4,24}$/.test(parsed.pnr.trim())) {
            return parsed.pnr.trim();
        }
        if (typeof parsed.hash === 'string') {
            const cleaned = parsed.hash.replace(/^SHA256:/i, '').trim();
            if (/^[A-Za-z0-9_-]{4,24}$/.test(cleaned)) {
                return cleaned;
            }
        }
    } catch {
        // Ignore invalid JSON and try regex extraction
    }

    const match = trimmed.match(/SHA256:([A-Za-z0-9_-]{4,24})/i);
    return match?.[1] ?? null;
}

export function buildDeterministicTokenCode(pnr: string): string {
    let acc = 0;
    for (let i = 0; i < pnr.length; i++) {
        acc = (acc * 31 + pnr.charCodeAt(i)) >>> 0;
    }
    return `RSTVS-${acc.toString(36).toUpperCase().padStart(6, '0')}`;
}
