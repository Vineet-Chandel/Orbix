import { educatorPlatforms } from "../../../../shared/educatorPlatforms.js";
import type { EducatorPlatform, EducatorPlatformPreview, PlatformCapabilities, VerificationProvider } from "../../../../shared/educatorPlatforms.js";
import { EducatorError } from "./errors.js";

const hosts: Partial<Record<EducatorPlatform, string[]>> = {
    youtube: ["youtube.com", "m.youtube.com"], instagram: ["instagram.com"],
    twitch: ["twitch.tv"], linkedin: ["linkedin.com"],
    facebook: ["facebook.com", "fb.com"], tiktok: ["tiktok.com"], medium: ["medium.com"],
    substack: ["substack.com"],
};

export function parsePlatform(value: unknown): EducatorPlatform {
    if (typeof value === "string" && value !== "x" && Object.hasOwn(educatorPlatforms, value)) return value as EducatorPlatform;
    throw new EducatorError(400, "PLATFORM_REQUIRED", "Choose a primary platform.");
}

export function normalizeReference(platform: EducatorPlatform, input: unknown): string {
    const invalid = () => new EducatorError(400, "INVALID_PROFILE", `Enter a valid ${educatorPlatforms[platform].input.toLowerCase()}.`);
    if (typeof input !== "string" || !input.trim() || input.length > 500) throw invalid();
    const value = input.trim();
    const isUrl = /^https?:\/\//i.test(value) || /^(?:www\.)?[\w.-]+\.[a-z]{2,}\//i.test(value)
        || (["website", "other"].includes(platform) && /^(?:[a-z0-9-]+\.)+[a-z]{2,}$/i.test(value));
    let url: URL | undefined;
    if (isUrl) {
        try { url = new URL(/^https?:\/\//i.test(value) ? value : `https://${value}`); } catch { throw invalid(); }
        const host = url.hostname.replace(/^www\./, "");
        if (!["https:", "http:"].includes(url.protocol) || url.username || url.password || url.port
            || !host.includes(".") || /[<>"'\s]/.test(value)) throw invalid();
        if (hosts[platform] && !hosts[platform]!.some(domain => host === domain ||
            ((platform === "medium" || platform === "substack") && host.endsWith(`.${domain}`)))) throw invalid();
    }
    let path: string;
    try { path = url ? decodeURIComponent(url.pathname.replace(/^\/|\/$/g, "")) : value; } catch { throw invalid(); }

    if (platform === "youtube") {
        path = path.replace(/\/(?:featured|about|videos|shorts|streams|playlists|community|live)$/, "");
        const channel = path.replace(/^channel\//, "");
        if (/^UC[A-Za-z0-9_-]{22}$/.test(channel)) return `channel/${channel}`;
        if (/^user\/[A-Za-z0-9_-]{1,100}$/.test(path)) return path;
        if ((!url || path.startsWith("@")) && /^@?[\p{L}\p{M}\p{N}_.·-]{3,30}$/u.test(path)) return `@${path.replace(/^@/, "")}`;
        throw invalid();
    }
    if (platform === "facebook" && !url && /^\d{1,30}$/.test(path)) return `https://www.facebook.com/${path}`;
    const bare = path.replace(/^@/, "").toLowerCase();
    if (platform === "instagram" || platform === "twitch") {
        const pattern = platform === "instagram" ? /^[a-z0-9_.]{1,30}$/ : /^[a-z0-9_]{1,25}$/;
        if (!pattern.test(bare) || (platform === "instagram" && /^(p|reel|reels|stories|explore|accounts|direct|tv)$/.test(bare))) throw invalid();
        return bare;
    }
    if (platform === "tiktok" && !url && /^[a-z0-9_.]{1,30}$/.test(bare)) {
        return `https://www.tiktok.com/@${bare}`;
    }
    if (!url || (hosts[platform] && !path && ["facebook", "linkedin", "tiktok"].includes(platform))) throw invalid();
    url.hash = "";
    if (platform !== "facebook" || !url.pathname.endsWith("/profile.php")) url.search = "";
    return url.href;
}

export function platformCapabilities(env = process.env): PlatformCapabilities {
    return {
        youtube: Boolean(env.EDUCATOR_YOUTUBE_API_KEY?.trim()),
        instagram: Boolean(env.EDUCATOR_INSTAGRAM_ACCESS_TOKEN?.trim() && /^\d+$/.test(env.EDUCATOR_INSTAGRAM_ACCOUNT_ID || "")
            && /^v\d+\.\d+$/.test(env.EDUCATOR_META_API_VERSION || "")),
        facebook: Boolean(facebookConfig(env)),
        twitch: Boolean(env.EDUCATOR_TWITCH_CLIENT_ID?.trim() && env.EDUCATOR_TWITCH_CLIENT_SECRET?.trim()),
    };
}

export function isVerificationProvider(platform: EducatorPlatform): platform is VerificationProvider {
    return platform === "youtube" || platform === "instagram" || platform === "twitch";
}

export interface ResolvedProfile {
    id: string;
    lookupReference: string;
    preview: EducatorPlatformPreview;
    proofText: unknown;
}

const unavailable = (providerStatus?: number) => new EducatorError(503, "PROVIDER_UNAVAILABLE", "The platform lookup is temporarily unavailable. You can try again later.", providerStatus);
const notFound = () => new EducatorError(404, "PROFILE_NOT_FOUND", "The platform could not find an eligible public profile. Check the handle or URL.");
// Do not publish temporary ownership codes in cached previews.
const profileDescription = (value: unknown) => typeof value === "string"
    ? value.replace(/orbix-v-[A-Za-z0-9]{22}/g, "").trim().slice(0, 480) || undefined : undefined;
const audienceCount = (value: unknown) => {
    if (typeof value !== "number" && (typeof value !== "string" || !/^\d+$/.test(value))) return null;
    const count = Number(value);
    return Number.isSafeInteger(count) && count >= 0 ? count : null;
};
const avatarUrl = (value: unknown, domains: string[]) => {
    if (typeof value !== "string") return null;
    try {
        const url = new URL(value);
        return url.protocol === "https:" && !url.username && !url.password && !url.port
            && domains.some(domain => url.hostname === domain || url.hostname.endsWith(`.${domain}`)) ? url.href : null;
    } catch { return null; }
};

export async function getProviderJson(fetcher: typeof fetch, url: URL, options: RequestInit = {}) {
    let providerStatus: number | undefined;
    try {
        const response = await fetcher(url, { ...options, redirect: "error", signal: AbortSignal.timeout(6500) });
        providerStatus = response.status;
        if (response.status === 429) {
            await response.body?.cancel();
            throw new EducatorError(503, "PROVIDER_RATE_LIMITED", "The platform is limiting requests. Try again later.", providerStatus);
        }
        if (!response.body) throw unavailable(providerStatus);
        const reader = response.body.getReader();
        const chunks: Uint8Array[] = [];
        let bytes = 0;
        for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            bytes += value.byteLength;
            if (bytes > 512_000) {
                await reader.cancel();
                throw unavailable(providerStatus);
            }
            chunks.push(value);
        }
        const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
        if (response.ok) return body;
        const metaCode = url.hostname === "graph.facebook.com" ? body?.error?.code : null;
        const youtubeReason = url.hostname === "www.googleapis.com" ? body?.error?.errors?.[0]?.reason : null;
        if ([4, 17, 32, 613, 80002].includes(metaCode) ||
            ["quotaExceeded", "dailyLimitExceeded", "rateLimitExceeded", "userRateLimitExceeded"].includes(youtubeReason)) {
            throw new EducatorError(503, "PROVIDER_RATE_LIMITED", "The platform request limit was reached. Try again later or choose another platform.", providerStatus);
        }
        if ([401, 403].includes(response.status) || [10, 190, 200].includes(metaCode)
            || ["keyInvalid", "accessNotConfigured"].includes(youtubeReason)) {
            const metaSubcode = url.hostname === "graph.facebook.com" ? body?.error?.error_subcode : null;
            throw new EducatorError(503, "PROVIDER_ACCESS_REQUIRED",
                "Orbix’s access to the platform needs attention. Contact support or choose another platform.",
                providerStatus, Number.isSafeInteger(metaCode) ? metaCode : undefined,
                Number.isSafeInteger(metaSubcode) ? metaSubcode : undefined);
        }
        if (response.status === 404) throw notFound();
        if (url.hostname === "graph.facebook.com" && url.searchParams.get("fields")?.startsWith("business_discovery.") && response.status === 400) {
            throw new EducatorError(422, "INSTAGRAM_PROFILE_UNAVAILABLE", "Check the Instagram username and make sure the account is a public Creator or Business account.");
        }
        throw unavailable(providerStatus);
    } catch (error) {
        if (error instanceof EducatorError) throw error;
        throw unavailable(providerStatus);
    }
}

export async function requestTwitchToken(fetcher: typeof fetch, env: NodeJS.ProcessEnv) {
    const data = await getProviderJson(fetcher, new URL("https://id.twitch.tv/oauth2/token"), {
        method: "POST",
        body: new URLSearchParams({ client_id: env.EDUCATOR_TWITCH_CLIENT_ID!.trim(),
            client_secret: env.EDUCATOR_TWITCH_CLIENT_SECRET!.trim(), grant_type: "client_credentials" }),
    });
    if (typeof data?.access_token !== "string" || !data.access_token) throw unavailable();
    return { token: data.access_token as string, expiresIn: Number(data.expires_in) || 60 };
}

function youtubeHandle(value: unknown) {
    if (typeof value !== "string") return undefined;
    try {
        const decoded = decodeURIComponent(value);
        // A legacy custom URL does not identify a modern @handle.
        if (!decoded.startsWith("@") && !decoded.includes("/@")) return undefined;
        const reference = normalizeReference("youtube", decoded.startsWith("/@") ? `https://www.youtube.com${decoded}` : decoded);
        return reference.startsWith("@") ? reference : undefined;
    } catch { return undefined; }
}

export async function resolvePlatform(
    platform: VerificationProvider,
    reference: string,
    fetcher = fetch,
    env = process.env,
    appToken?: string,
): Promise<ResolvedProfile> {
    if (!platformCapabilities(env)[platform]) {
        throw new EducatorError(503, "PROVIDER_NOT_CONFIGURED", "Orbix hasn’t enabled verification for this platform on this server. Choose another platform or contact support.");
    }
    if (platform === "youtube") {
        const url = new URL("https://www.googleapis.com/youtube/v3/channels");
        url.searchParams.set("part", "snippet,statistics");
        url.searchParams.set("key", env.EDUCATOR_YOUTUBE_API_KEY!);
        const [type, id] = reference.split("/");
        url.searchParams.set(type === "channel" ? "id" : type === "user" ? "forUsername" : "forHandle", id ?? reference);
        const channel = (await getProviderJson(fetcher, url))?.items?.[0];
        if (!channel || typeof channel.id !== "string" || !/^UC[A-Za-z0-9_-]{22}$/.test(channel.id) || typeof channel.snippet?.title !== "string") throw notFound();
        const canonical = `channel/${channel.id}`;
        const handle = youtubeHandle(channel.snippet.customUrl);
        const hidden = channel.statistics?.hiddenSubscriberCount === true;
        const count = hidden ? null : audienceCount(channel.statistics?.subscriberCount);
        return {
            id: channel.id, lookupReference: canonical, proofText: channel.snippet.description,
            preview: { name: channel.snippet.title,
                ...(handle ? { handle } : {}),
                description: profileDescription(channel.snippet.description), url: `https://www.youtube.com/${canonical}`,
                avatar: avatarUrl(channel.snippet.thumbnails?.default?.url, ["ytimg.com", "googleusercontent.com", "ggpht.com"]),
                count, metric: "subscribers", countStatus: hidden ? "hidden" : count === null ? "unavailable" : "approximate" },
        };
    }
    if (platform === "instagram") {
        if (!/^[a-z0-9_.]{1,30}$/.test(reference)) throw notFound();
        const url = new URL(`https://graph.facebook.com/${env.EDUCATOR_META_API_VERSION}/${env.EDUCATOR_INSTAGRAM_ACCOUNT_ID}`);
        url.searchParams.set("fields", `business_discovery.username(${reference}){id,username,name,profile_picture_url,biography,followers_count}`);
        const profile = (await getProviderJson(fetcher, url, { headers: { Authorization: `Bearer ${env.EDUCATOR_INSTAGRAM_ACCESS_TOKEN}` } }))?.business_discovery;
        if (!profile || typeof profile.id !== "string" || !/^\d+$/.test(profile.id)
            || typeof profile.username !== "string" || profile.username.toLowerCase() !== reference) throw notFound();
        const count = audienceCount(profile.followers_count);
        return {
            id: profile.id, lookupReference: reference, proofText: profile.biography,
            preview: { handle: `@${profile.username}`, description: profileDescription(profile.biography), name: typeof profile.name === "string" && profile.name ? profile.name : profile.username, url: `https://www.instagram.com/${reference}/`,
                avatar: avatarUrl(profile.profile_picture_url, ["cdninstagram.com", "fbcdn.net"]),
                count, metric: "followers", countStatus: count === null ? "unavailable" : "available" },
        };
    }
    const token = appToken ?? (await requestTwitchToken(fetcher, env)).token;
    const url = new URL("https://api.twitch.tv/helix/users");
    const byId = reference.startsWith("id:");
    const lookup = byId ? reference.slice(3) : reference;
    url.searchParams.set(byId ? "id" : "login", lookup);
    const profile = (await getProviderJson(fetcher, url, {
        headers: { Authorization: `Bearer ${token}`, "Client-Id": env.EDUCATOR_TWITCH_CLIENT_ID!.trim() },
    }))?.data?.[0];
    if (!profile || typeof profile.id !== "string" || !/^\d+$/.test(profile.id)
        || typeof profile.login !== "string" || !/^[a-z0-9_]{1,25}$/.test(profile.login)
        || (byId ? profile.id !== lookup : profile.login !== lookup)) throw notFound();
    return {
        id: profile.id, lookupReference: `id:${profile.id}`, proofText: profile.description,
        preview: { handle: `@${profile.login}`, description: profileDescription(profile.description), name: typeof profile.display_name === "string" && profile.display_name ? profile.display_name : profile.login, url: `https://www.twitch.tv/${profile.login}`,
            avatar: avatarUrl(profile.profile_image_url, ["ttvnw.net", "jtvnw.net"]),
            count: null, metric: "followers", countStatus: "unavailable" },
    };
}

export async function facebookPageMetadata(id: string, fetcher = fetch, env = process.env): Promise<EducatorPlatformPreview | null> {
    const version = env.EDUCATOR_META_API_VERSION;
    const token = env.EDUCATOR_FACEBOOK_PAGE_READ_TOKEN;
    if (!token || !version || !/^v\d+\.\d+$/.test(version) || !/^\d{1,30}$/.test(id)) return null;
    const url = new URL(`https://graph.facebook.com/${version}/${id}`);
    url.searchParams.set("fields", "id,name,username,picture,followers_count");
    const page = await getProviderJson(fetcher, url, { headers: { Authorization: `Bearer ${token}` } });
    if (page?.id !== id || typeof page.name !== "string") return null;
    const count = audienceCount(page.followers_count);
    return {
        name: page.name,
        ...(typeof page.username === "string" && /^[A-Za-z0-9.]{1,100}$/.test(page.username) ? { handle: `@${page.username}` } : {}),
        url: `https://www.facebook.com/${id}`,
        avatar: avatarUrl(page.picture?.data?.url, ["fbcdn.net", "facebook.com"]),
        count, metric: "followers", countStatus: count === null ? "unavailable" : "available",
    };
}

export function facebookConfig(env = process.env) {
    const { EDUCATOR_FACEBOOK_APP_ID: id, EDUCATOR_FACEBOOK_APP_SECRET: secret,
        EDUCATOR_FACEBOOK_REDIRECT_URI: redirect, EDUCATOR_FACEBOOK_CONFIG_ID: configId,
        EDUCATOR_META_API_VERSION: version } = env;
    if (!id || !/^\d+$/.test(id) || !secret || !redirect || !version || !/^v\d+\.\d+$/.test(version)
        || (configId && !/^\d+$/.test(configId))) return null;
    try {
        const uri = new URL(redirect);
        if (uri.username || uri.password || uri.hash || uri.search ||
            (uri.protocol !== "https:" && !(env.NODE_ENV !== "production" && uri.protocol === "http:"
                && ["localhost", "127.0.0.1"].includes(uri.hostname)))) return null;
        return { id, secret, redirect, version, configId };
    } catch { return null; }
}

export function facebookAuthorize(config: NonNullable<ReturnType<typeof facebookConfig>>, state: string) {
    const url = new URL(`https://www.facebook.com/${config.version}/dialog/oauth`);
    url.search = new URLSearchParams({ client_id: config.id, redirect_uri: config.redirect, state, response_type: "code",
        ...(config.configId ? { config_id: config.configId } : { scope: "pages_show_list,pages_read_engagement" }) }).toString();
    return url.href;
}

export async function facebookManagedPages(config: NonNullable<ReturnType<typeof facebookConfig>>, code: string, fetcher = fetch) {
    const root = `https://graph.facebook.com/${config.version}`;
    const exchange = new URL(`${root}/oauth/access_token`);
    exchange.search = new URLSearchParams({ client_id: config.id, client_secret: config.secret,
        redirect_uri: config.redirect, code }).toString();
    const { access_token: token } = await getProviderJson(fetcher, exchange);
    if (typeof token !== "string" || !token) throw unavailable();
    const { createHmac } = await import("node:crypto");
    const proof = createHmac("sha256", config.secret).update(token).digest("hex");
    const url = new URL(`${root}/me/accounts`);
    url.search = new URLSearchParams({ fields: "id,name,tasks", limit: "100", appsecret_proof: proof }).toString();
    const headers = { Authorization: `Bearer ${token}` };
    const pages = new Map<string, { id: string; name: string }>();
    for (let i = 0; i < 5; i++) {
        const result = await getProviderJson(fetcher, url, { headers });
        if (!Array.isArray(result.data)) throw unavailable();
        for (const page of result.data) {
            if (typeof page?.id === "string" && /^\d{1,30}$/.test(page.id) && typeof page.name === "string"
                && Array.isArray(page.tasks) && page.tasks.some((task: string) =>
                    ["MANAGE", "PROFILE_PLUS_FULL_CONTROL", "PROFILE_PLUS_MANAGE"].includes(task))) {
                pages.set(page.id, { id: page.id, name: page.name.slice(0, 200) });
            }
        }
        const after = result.paging?.cursors?.after;
        if (!result.paging?.next || typeof after !== "string" || after.length > 2048) break;
        url.searchParams.set("after", after); // Never follow a provider-supplied URL.
    }
    return [...pages.values()];
}
