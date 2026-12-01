import { checkStaticHandleAvailability } from "../../validators/usernamePolicy.js";
import { EducatorError } from "./errors.js";

export function educatorUsername(value: unknown) {
    const check = checkStaticHandleAvailability(typeof value === "string" ? value : "");
    if (!check.available) throw new EducatorError(400, "INVALID_USERNAME", check.reason || "Choose a valid username.");
    return check.normalized;
}

// A Creator keeps the same Orbix identity when their primary platform changes.
export const educatorDisplayName = `COALESCE(NULLIF(trim(v.profile_metadata->>'name'), ''), e.username)`;
