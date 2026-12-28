import { NextResponse } from 'next/server';
import { getDb } from '@/lib/mongodb';
import { getSession } from '@/lib/session';

export const dynamic = 'force-dynamic';

function extractStationTerms(input: string): string[] {
    const trimmed = input.trim();
    if (!trimmed) return [];
    const codeMatch = trimmed.match(/\(([A-Za-z0-9]{2,6})\)/);
    const cleanName = trimmed.replace(/\([^)]*\)/g, '').trim();
    const terms = new Set<string>([trimmed]);
    if (cleanName) terms.add(cleanName);
    if (codeMatch?.[1]) terms.add(codeMatch[1].trim());
    return Array.from(terms).filter(Boolean);
}

function escapeRegex(value: string): string {
    return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function buildStationFilter(rawInput: string, stationField: string, codeField: string) {
    const terms = extractStationTerms(rawInput);
    if (terms.length === 0) return null;
    const orClauses = terms.flatMap((term) => {
        const regex = new RegExp(escapeRegex(term), 'i');
        return [{ [stationField]: regex }, { [codeField]: regex }];
    });
    return { $or: orClauses };
}

export async function GET(req: Request) {
    try {
        const session = await getSession();
        if (!session) {
            return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
        }

        const { searchParams } = new URL(req.url);
        const from = searchParams.get('from') || '';
        const to = searchParams.get('to') || '';
        const trainClass = searchParams.get('trainClass') || '';

        const filters: Record<string, unknown>[] = [];
        const fromFilter = buildStationFilter(from, 'source_station', 'source_code');
        const toFilter = buildStationFilter(to, 'destination_station', 'destination_code');

        if (fromFilter) filters.push(fromFilter);
        if (toFilter) filters.push(toFilter);

        if (trainClass && trainClass !== 'All Classes') {
            filters.push({ [`seats.${trainClass}`]: { $exists: true } });
        }

        const query = filters.length > 0 ? { $and: filters } : {};
        const db = await getDb();
        const docs = await db.collection('trains').find(query).sort({ departure_time: 1 }).toArray();

        const trains = docs.map((t) => ({
            id: t.train_id || t._id.toString(),
            train_id: t.train_id,
            name: t.train_name,
            number: t.train_number,
            from: t.source_code ? `${t.source_station} (${t.source_code})` : t.source_station,
            fromCode: t.source_code || t.source_station,
            to: t.destination_code ? `${t.destination_station} (${t.destination_code})` : t.destination_station,
            toCode: t.destination_code || t.destination_station,
            departure: t.departure_time,
            arrival: t.arrival_time,
            duration: t.duration || '8h 00m',
            baseFare: typeof t.base_fare === 'number' ? t.base_fare : 1250,
            seats: t.seats || { SL: 60, '3A': 40, '2A': 20 },
        }));

        return NextResponse.json(trains);
    } catch {
        console.error('Error querying trains');
        return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
    }
}
