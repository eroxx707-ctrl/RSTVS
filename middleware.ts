import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { jwtVerify } from 'jose';
import { getEncodedJwtSecret } from '@/lib/auth-secret';

export async function middleware(request: NextRequest) {
    const path = request.nextUrl.pathname;
    const isProtectedRoute = path.startsWith('/dashboard') || path.startsWith('/ticket');

    if (isProtectedRoute) {
        const session = request.cookies.get('session')?.value;
        if (!session) {
            return NextResponse.redirect(new URL('/login', request.url));
        }

        try {
            const { payload } = await jwtVerify(session, getEncodedJwtSecret(), {
                algorithms: ["HS256"],
            });

            if (path.startsWith('/dashboard/ttr') && payload.role !== 'TTR') {
                return NextResponse.redirect(new URL('/dashboard/passenger', request.url));
            }
            if (path.startsWith('/dashboard/passenger') && payload.role !== 'PASSENGER') {
                return NextResponse.redirect(new URL('/dashboard/ttr', request.url));
            }
        } catch {
            return NextResponse.redirect(new URL('/login', request.url));
        }
    }

    // Redirect root to login
    if (path === '/') {
        return NextResponse.redirect(new URL('/login', request.url));
    }

    return NextResponse.next();
}

export const config = {
    matcher: ['/((?!api|_next/static|_next/image|favicon.ico|models|uploads).*)'],
};
