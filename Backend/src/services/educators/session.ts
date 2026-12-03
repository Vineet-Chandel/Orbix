import type { PoolClient } from "pg";
import type { Request } from "express";
import { digestSession } from "./credentials.js";

export const educatorSessionCookie = process.env.NODE_ENV === "production"
    ? "__Host-orbixEducatorSession"
    : "orbixEducatorSession";

export function educatorSessionHash(req: Request) {
    const token = req.cookies?.[educatorSessionCookie];
    return typeof token === "string" && /^[\w-]{43}$/.test(token) ? digestSession(token) : null;
}

/** The caller locks the educator account to serialize revocation with session creation. */
export async function revokeEducatorSessions(client: PoolClient, educatorId: string): Promise<number> {
    const result = await client.query("DELETE FROM public.educator_sessions WHERE educator_id = $1", [educatorId]);
    return result.rowCount ?? 0;
}
