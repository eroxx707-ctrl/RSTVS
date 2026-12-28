const DEV_FALLBACK_SECRET = "dev-only-railway-session-secret-do-not-use-in-prod";

let warnedMissingSecret = false;

export function getEncodedJwtSecret(): Uint8Array {
    const secret = process.env.JWT_SECRET?.trim();

    if (!secret) {
        if (process.env.NODE_ENV === "production") {
            throw new Error("JWT_SECRET environment variable must be configured in production.");
        }
        if (!warnedMissingSecret) {
            warnedMissingSecret = true;
            console.warn("[Auth] JWT_SECRET is not set; using development-only fallback secret.");
        }
        return new TextEncoder().encode(DEV_FALLBACK_SECRET);
    }

    return new TextEncoder().encode(secret);
}
