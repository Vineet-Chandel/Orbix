import type { Request } from "express";
import { digestSession } from "./credentials.js";

export const educatorSessionCookie = process.env.NODE_ENV === "production"
    ? "__Host-orbixEducatorSession"
    : "orbixEducatorSession";

export function educatorSessionHash(req: Request) {
    const token = req.cookies?.[educatorSessionCookie];
    return typeof token === "string" && /^[\w-]{43}$/.test(token) ? digestSession(token) : null;
}
