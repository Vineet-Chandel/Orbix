export const DEMO_USERNAME = "Vineet-Chandel";

/**
 * Normalizes and checks if a given username corresponds to the demo profile
 */
export function isDemoProfileUsername(username?: string | null): boolean {
    if (!username) return false;
    const clean = username.trim().toLowerCase();
    if (clean === "vineet-chandel" || clean === "demo" || clean === "demo-profile") return true;
    const collapsed = clean.replace(/[-_.\s]/g, "");
    return (
        collapsed === "demoprofile" ||
        collapsed === "demouser" ||
        collapsed === "demoaccount" ||
        collapsed === "demo"
    );
}

