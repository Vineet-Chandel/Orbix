import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { PORTALS, judgePortalInput } from "./portalParser";
import { PLATFORM_REGISTRY } from "./platformRegistry";
import { normalizePortalError } from "../LandingPages/Auth-Pages/portalErrorMapping";
import { resolveConnectedAccounts } from "../app/Profile/connectedAccounts";

describe("InterviewBit Frontend URL Extraction & Connection Parsing", () => {
    const ib = PORTALS.interviewbit;

    it("extracts usernames from all valid InterviewBit and Scaler URL variants", () => {
        assert.equal(ib.extractFromUrl("https://www.interviewbit.com/profile/prashant_kumar"), "prashant_kumar");
        assert.equal(ib.extractFromUrl("https://www.interviewbit.com/profile/prashant_kumar/"), "prashant_kumar");
        assert.equal(ib.extractFromUrl("https://interviewbit.com/profile/prashant_kumar/?ref=navbar#stats"), "prashant_kumar");
        assert.equal(ib.extractFromUrl("https://www.interviewbit.com/profile/_211_938/submissions"), "_211_938");
        assert.equal(ib.extractFromUrl("https://www.interviewbit.com/user/coder_one/"), "coder_one");
        assert.equal(ib.extractFromUrl("https://www.interviewbit.com/users/coder_two"), "coder_two");
        assert.equal(ib.extractFromUrl("https://www.interviewbit.com/u/coder_three/"), "coder_three");
        assert.equal(ib.extractFromUrl("https://www.scaler.com/academy/profile/scaler_dev/"), "scaler_dev");
        assert.equal(ib.extractFromUrl("https://www.interviewbit.com/prashant_kumar"), "prashant_kumar");
        assert.equal(ib.extractFromUrl("https://www.interviewbit.com/profile/john%2Edoe/"), "john.doe");
    });

    it("rejects reserved InterviewBit routes, foreign domains, spoofed hosts, and malformed inputs", () => {
        const invalidUrls = [
            "https://www.interviewbit.com/profile/",
            "https://www.interviewbit.com/profile/settings/",
            "https://www.interviewbit.com/profile/edit",
            "https://www.interviewbit.com/profile/privacy/",
            "https://www.interviewbit.com/problems/two-sum/",
            "https://www.interviewbit.com/problems/",
            "https://www.interviewbit.com/dashboard/",
            "https://www.interviewbit.com/leaderboard/",
            "https://www.interviewbit.com/courses/",
            "https://www.interviewbit.com/v2/",
            "https://github.com/octocat",
            "https://evilinterviewbit.com/profile/prashant_kumar",
            "https://not-interviewbit.com/profile/prashant_kumar",
            "https://www.interviewbit.com/profile/%E0%A4%A",
        ];

        for (const url of invalidUrls) {
            assert.equal(ib.extractFromUrl(url), null, `Expected null for ${url}`);
        }
    });

    it("judgePortalInput handles plain handles, URLs, invalid handles, and empty inputs accurately", () => {
        const plain = judgePortalInput("interviewbit", "prashant_kumar");
        assert.equal(plain.isValid, true);
        assert.equal(plain.username, "prashant_kumar");
        assert.equal(plain.normalizedUrl, "https://www.interviewbit.com/profile/prashant_kumar");

        const atHandle = judgePortalInput("interviewbit", "@_211_938");
        assert.equal(atHandle.isValid, true);
        assert.equal(atHandle.username, "_211_938");

        const dottedHandle = judgePortalInput("interviewbit", "john.doe");
        assert.equal(dottedHandle.isValid, true);
        assert.equal(dottedHandle.username, "john.doe");

        const encodedUrl = judgePortalInput("interviewbit", "https://www.interviewbit.com/profile/john%2Edoe/?tab=overview");
        assert.equal(encodedUrl.isValid, true);
        assert.equal(encodedUrl.type, "link");
        assert.equal(encodedUrl.username, "john.doe");
        assert.equal(encodedUrl.normalizedUrl, "https://www.interviewbit.com/profile/john.doe");

        const reservedProfileUrl = judgePortalInput("interviewbit", "https://www.interviewbit.com/profile/");
        assert.equal(reservedProfileUrl.isValid, false);
        assert.equal(reservedProfileUrl.username, "");

        const foreignUrl = judgePortalInput("interviewbit", "https://github.com/octocat");
        assert.equal(foreignUrl.isValid, false);
        assert.equal(foreignUrl.badgeLabel, "Domain Mismatch");

        const badHandle = judgePortalInput("interviewbit", "invalid handle!");
        assert.equal(badHandle.isValid, false);

        const empty = judgePortalInput("interviewbit", "   ");
        assert.equal(empty.type, "empty");
        assert.equal(empty.username, "");
    });

    it("PLATFORM_REGISTRY delegates InterviewBit cleanly and connectedAccounts preserves unverified username", () => {
        const reg = PLATFORM_REGISTRY.find((p) => p.id === "interviewbit");
        assert.ok(reg);
        assert.equal(reg?.extractFromUrl("https://www.interviewbit.com/profile/john%2Edoe/"), "john.doe");
        assert.equal(reg?.extractFromUrl("https://www.interviewbit.com/profile/settings/"), null);

        const accounts = resolveConnectedAccounts(
            [{ portal: "interviewbit", portalUsername: "prashant_kumar", verified: false, ownershipStatus: "CONNECTED_UNVERIFIED", link: "https://www.interviewbit.com/profile/prashant_kumar/" } as any],
            {}
        );
        const mapped = accounts.find((a) => a.portal === "interviewbit");
        assert.ok(mapped);
        assert.equal(mapped?.username, "prashant_kumar");
        assert.equal(mapped?.ownershipStatus, "CONNECTED_UNVERIFIED");
        assert.equal(mapped?.isVerified, false);
    });

    it("normalizePortalError distinguishes InterviewBit error categories cleanly", () => {
        assert.equal(normalizePortalError(404, { code: "ACCOUNT_NOT_FOUND", message: "Not found" }, "InterviewBit").category, "ACCOUNT_NOT_FOUND");
        const priv = normalizePortalError(403, { code: "PROFILE_INACCESSIBLE", message: "Private or inaccessible" }, "InterviewBit");
        assert.equal(priv.category, "PROFILE_INACCESSIBLE");
        assert.equal(priv.badgeLabel, "Private / Inaccessible");
        assert.equal(normalizePortalError(503, { code: "PLATFORM_UNAVAILABLE", message: "Blocked" }, "InterviewBit").category, "PLATFORM_UNAVAILABLE");
        assert.equal(normalizePortalError(429, { code: "RATE_LIMITED", message: "Slow down" }, "InterviewBit").category, "RATE_LIMITED");
        assert.equal(normalizePortalError(504, { code: "NETWORK_ERROR", message: "Timed out" }, "InterviewBit").category, "NETWORK_ERROR");
        assert.equal(normalizePortalError(502, { code: "PARSE_ERROR", message: "Bad HTML" }, "InterviewBit").category, "PARSE_ERROR");
    });
});
