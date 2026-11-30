import { validateProfileFieldForToken } from "../verification/challengeCryptoService.js";
import { EducatorError } from "./errors.js";

export function checkOwnershipProof(profile: { id: string; proofText: unknown }, challenge: { external_id: string; token_hash: string }) {
    if (profile.id !== challenge.external_id) {
        throw new EducatorError(409, "PROFILE_CHANGED", "The platform identity changed. Update your profile link and request a new code.");
    }
    if (!validateProfileFieldForToken(profile.proofText, challenge.token_hash).matched) {
        throw new EducatorError(422, "CODE_NOT_FOUND", "The code is missing from the public profile. Save the change on the platform, wait for it to appear, then try again.");
    }
}
