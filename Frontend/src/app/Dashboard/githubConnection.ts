import { judgePortalInput } from "../../utils/portalParser";

export function normalizeGithubHandle(value: unknown): string {
    if (typeof value !== "string" || !value.trim()) return "";
    const result = judgePortalInput("github", value.trim().replace(/^@/, ""));
    return result.isValid ? result.username || "" : "";
}

export function getGithubConnection(platforms: unknown) {
    if (!Array.isArray(platforms)) throw new Error("Connection status unavailable");
    const github = platforms.find(p => String(p?.portal || "").trim().toLowerCase() === "github");
    if (!github) return null;
    const username = normalizeGithubHandle(github.portalUsername || github.portal_username || github.username || github.link || github.profileUrl);
    if (!username) throw new Error("GitHub profile identifier unavailable");
    return { ...github, username, ownershipStatus: github.ownershipStatus || github.ownership_status || "CONNECTED_UNVERIFIED" };
}
