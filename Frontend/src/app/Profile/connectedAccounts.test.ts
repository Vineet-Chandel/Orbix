import { describe, test } from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";

// Frontend package.json "test" runs tsx without --tsconfig tsconfig.app.json,
// so existing .tsx modules compiled under classic JSX expect global React.
(globalThis as any).React = React;
import {
    resolveAccountOwnershipStatus,
    resolveConnectedAccounts,
} from "./connectedAccounts.ts";
import { ConnectedAccountsSection } from "./ConnectedAccountsSection.tsx";
import { demoPublicProfile, demoConnectedPortals } from "../../data/demoProfileData.ts";
import type { PublicProfilePlatform } from "../../utils/profileApi.ts";

describe("connectedAccounts - ownership verification resolution", () => {
    test("returns empty list when no accounts are connected", () => {
        assert.deepEqual(resolveConnectedAccounts([], {}), []);
        assert.deepEqual(resolveConnectedAccounts(undefined, undefined), []);
    });

    test("prefers explicit ownershipStatus over legacy verified boolean", () => {
        assert.equal(
            resolveAccountOwnershipStatus({ ownershipStatus: "CONNECTED_UNVERIFIED", verified: true }),
            "CONNECTED_UNVERIFIED"
        );
        assert.equal(
            resolveAccountOwnershipStatus({ ownershipStatus: "REVOKED", verified: true }),
            "REVOKED"
        );
        assert.equal(
            resolveAccountOwnershipStatus({ ownershipStatus: "VERIFIED", verified: false }),
            "VERIFIED"
        );
        assert.equal(
            resolveAccountOwnershipStatus({ verified: true }),
            "VERIFIED"
        );
        assert.equal(
            resolveAccountOwnershipStatus({ verified: false }),
            "CONNECTED_UNVERIFIED"
        );
    });

    test("resolves mixed verified, unverified, and revoked accounts in canonical order", () => {
        const platforms: PublicProfilePlatform[] = [
            {
                portal: "github",
                portalUsername: "alice-dev",
                link: "https://github.com/alice-dev",
                verified: false,
                ownershipStatus: "CONNECTED_UNVERIFIED",
                stats: [],
                isPublic: true,
            },
            {
                portal: "leetcode",
                portalUsername: "alice_lc",
                link: "https://leetcode.com/u/alice_lc",
                verified: true,
                ownershipStatus: "VERIFIED",
                stats: [],
                isPublic: true,
            },
            {
                portal: "codeforces",
                portalUsername: "alice_cf",
                link: "https://codeforces.com/profile/alice_cf",
                verified: false,
                ownershipStatus: "REVOKED",
                stats: [],
                isPublic: true,
            },
        ];

        const accounts = resolveConnectedAccounts(platforms);
        assert.deepEqual(
            accounts.map((a) => ({ portal: a.portal, isVerified: a.isVerified, status: a.ownershipStatus })),
            [
                { portal: "leetcode", isVerified: true, status: "VERIFIED" },
                { portal: "codeforces", isVerified: false, status: "REVOKED" },
                { portal: "github", isVerified: false, status: "CONNECTED_UNVERIFIED" },
            ]
        );
    });

    test("rejects dangerous URL schemes in account links", () => {
        const platforms: PublicProfilePlatform[] = [
            {
                portal: "leetcode",
                portalUsername: "alice",
                link: "javascript:alert(1)",
                verified: false,
                ownershipStatus: "CONNECTED_UNVERIFIED",
                stats: [],
                isPublic: true,
            },
        ];
        const accounts = resolveConnectedAccounts(platforms);
        assert.equal(accounts.length, 1);
        assert.equal(accounts[0].link, "");
    });
});

describe("ConnectedAccountsSection - rendering and demo profile", () => {
    test("renders nothing when zero accounts are connected", () => {
        const html = renderToStaticMarkup(
            React.createElement(ConnectedAccountsSection, { platforms: [], connectedPortals: {} })
        );
        assert.equal(html, "");
    });

    test("renders verified and unverified square blocks with distinct background colors", () => {
        const platforms: PublicProfilePlatform[] = [
            {
                portal: "leetcode",
                portalUsername: "verified_user",
                link: "https://leetcode.com/u/verified_user",
                verified: true,
                ownershipStatus: "VERIFIED",
                stats: [],
                isPublic: true,
            },
            {
                portal: "codeforces",
                portalUsername: "larp_user",
                link: "https://codeforces.com/profile/larp_user",
                verified: false,
                ownershipStatus: "CONNECTED_UNVERIFIED",
                stats: [],
                isPublic: true,
            },
        ];

        const html = renderToStaticMarkup(
            React.createElement(ConnectedAccountsSection, { platforms })
        );
        assert.ok(html.includes("Accounts"), "renders Accounts heading");
        assert.ok(html.includes("Verified (1)"), "renders verified legend count");
        assert.ok(html.includes("Unverified (1)"), "renders unverified legend count");
        assert.ok(html.includes("bg-[#C7F9B6]"), "renders verified square background color");
        assert.ok(html.includes("bg-[#FECDD3]"), "renders unverified square background color");
        assert.ok(html.includes("aspect-square"), "renders square blocks");
    });

    test("demo profile data includes both verified and unverified accounts and renders them", () => {
        const accounts = resolveConnectedAccounts(demoPublicProfile.platforms, demoConnectedPortals);
        const verifiedCount = accounts.filter((a) => a.isVerified).length;
        const unverifiedCount = accounts.filter((a) => !a.isVerified).length;

        assert.ok(accounts.length >= 1, "demo profile has connected accounts");
        assert.ok(verifiedCount >= 1, "demo profile has verified accounts");
        assert.ok(unverifiedCount >= 1, "demo profile has unverified accounts for transparency");

        const html = renderToStaticMarkup(
            React.createElement(ConnectedAccountsSection, {
                platforms: demoPublicProfile.platforms,
                connectedPortals: demoConnectedPortals,
            })
        );
        assert.ok(html.includes(`Verified (${verifiedCount})`));
        assert.ok(html.includes(`Unverified (${unverifiedCount})`));
        assert.ok(html.includes("LeetCode"));
        assert.ok(html.includes("Code360"));
        assert.ok(html.includes("InterviewBit"));
    });
});
