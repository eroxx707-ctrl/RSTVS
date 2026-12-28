import { SignJWT, jwtVerify } from "jose";
import { cookies } from "next/headers";
import { getEncodedJwtSecret } from "./auth-secret";

export interface SessionPayload {
    userId: string;
    role: "PASSENGER" | "TTR";
}

export async function createSession(userId: string, role: "PASSENGER" | "TTR") {
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000); // 7 days
    const session = await new SignJWT({ userId, role })
        .setProtectedHeader({ alg: "HS256" })
        .setIssuedAt()
        .setExpirationTime("7d")
        .sign(getEncodedJwtSecret());

    cookies().set("session", session, {
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        expires: expiresAt,
        sameSite: "lax",
        path: "/",
    });
}

export async function getSession(): Promise<SessionPayload | null> {
    const session = cookies().get("session")?.value;
    if (!session) return null;
    try {
        const { payload } = await jwtVerify(session, getEncodedJwtSecret(), {
            algorithms: ["HS256"],
        });
        if (
            typeof payload.userId !== "string" ||
            (payload.role !== "PASSENGER" && payload.role !== "TTR")
        ) {
            return null;
        }
        return {
            userId: payload.userId,
            role: payload.role,
        };
    } catch {
        return null;
    }
}

export function deleteSession() {
    cookies().delete("session");
}
