import redis from "../../redis/client.js";
import { digestSession } from "./credentials.js";
import { isVerificationProvider, platformCapabilities, requestTwitchToken, resolvePlatform } from "./platforms.js";
import type { EducatorPlatform, EducatorPlatformPreview, VerificationProvider } from "../../../../shared/educatorPlatforms.js";

const inFlight = new Map<string, Promise<EducatorPlatformPreview | null>>();

export async function previewProfile(platform: EducatorPlatform, reference: string, expectedId?: string) {
    if (!isVerificationProvider(platform) || !platformCapabilities()[platform]) return null;
    const key = `educators:preview:v1:${platform}:${digestSession(JSON.stringify([reference, expectedId]))}`;
    const existing = inFlight.get(key);
    if (existing) return existing;
    const request = (async () => {
        try {
            const cached = await redis.get(key);
            if (cached) return JSON.parse(cached) as EducatorPlatformPreview;
        } catch { /* Profile preview can fall back to the provider. */ }
        const { id, preview } = await fetchEducatorProfile(platform, reference);
        if (expectedId && id !== expectedId) return null;
        await redis.set(key, JSON.stringify(preview), "EX", 120).catch(() => {});
        return preview;
    })();
    inFlight.set(key, request);
    try { return await request; } finally { inFlight.delete(key); }
}


let twitchTokenInFlight: Promise<string> | undefined;
function twitchToken() {
    if (twitchTokenInFlight) return twitchTokenInFlight;
    const request = (async () => {
        const key = `educators:twitch-app:${digestSession(process.env.EDUCATOR_TWITCH_CLIENT_ID || "")}`;
        const existing = await redis.get(key).catch(() => null);
        if (existing) return existing;
        const { token, expiresIn } = await requestTwitchToken(fetch, process.env);
        await redis.set(key, token, "EX", Math.max(1, Math.min(3600, Math.floor(expiresIn) - 60))).catch(() => {});
        return token;
    })();
    twitchTokenInFlight = request;
    return request.finally(() => { twitchTokenInFlight = undefined; });
}

export async function fetchEducatorProfile(platform: VerificationProvider, reference: string) {
    const token = platform === "twitch" && platformCapabilities().twitch ? await twitchToken() : undefined;
    return resolvePlatform(platform, reference, fetch, process.env, token);
}
