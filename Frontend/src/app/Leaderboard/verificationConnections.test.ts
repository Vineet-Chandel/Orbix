import test from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
    getVerificationConnections,
    calculateVerificationCounts,
    determineLeaderboardVerificationUIState,
} from "./verificationConnections";
import {
    ZeroVerificationModal,
    VerificationStatusRow,
    PartialVerificationBanner,
} from "./LeaderboardVerificationPrompt";

// ============================================================================
// Existing Invariant Tests (Preserved)
// ============================================================================

test("only explicit ownership proof removes a connected platform from the verification queue", () => {
    const connections = getVerificationConnections([
        { portal: "GitHub", portalUsername: "developer", verified: true, ownershipStatus: "CONNECTED_UNVERIFIED" },
        { portal: "leetcode", portal_username: "coder", ownership_status: "VERIFIED" },
        { portal: "codechef", username: "chef", verified: true },
        { portal: "codeforces", username: "contestant", ownershipStatus: "PENDING" },
        { portal: "missing-handle" },
    ]);
    assert.deepEqual(connections.filter((p) => !p.verified).map((p) => p.portal), ["github", "codechef", "codeforces"]);
    assert.equal(connections.find((p) => p.portal === "leetcode")?.verified, true);
});

test("empty and duplicate platform rows do not create extra verification actions", () => {
    assert.deepEqual(getVerificationConnections(), []);
    assert.deepEqual(getVerificationConnections([
        { portal: " github ", username: "old" },
        { portal: "github", portalUsername: " current ", ownershipStatus: "VERIFIED" },
    ]), [{ portal: "github", username: "current", verified: true }]);
});

test("PartialVerificationBanner alias backwards-compatibility", () => {
    assert.equal(PartialVerificationBanner, VerificationStatusRow);
});

// ============================================================================
// Leaderboard Verification Awareness UI — Verified Logic & Status Row Scenarios
// ============================================================================

test("1. Zero connected accounts → neither component", () => {
    const connections = getVerificationConnections([]);
    const counts = calculateVerificationCounts(connections);
    assert.equal(counts.verifiedCount, 0);
    assert.equal(counts.unverifiedCount, 0);
    assert.equal(counts.totalConnected, 0);

    const state = determineLeaderboardVerificationUIState(counts);
    assert.equal(state.showModal, false);
    assert.equal(state.showStatusRow, false);
    assert.equal(state.reason, "no_connected_accounts");
});

test("2. Zero verified, multiple unverified → modal on entry + persistent status row", () => {
    const platforms = [
        { portal: "leetcode", portalUsername: "coder", ownershipStatus: "CONNECTED_UNVERIFIED" },
        { portal: "codeforces", portalUsername: "cf_coder", ownershipStatus: "PENDING" },
    ];
    const connections = getVerificationConnections(platforms);
    const counts = calculateVerificationCounts(connections);
    assert.equal(counts.verifiedCount, 0);
    assert.equal(counts.unverifiedCount, 2);
    assert.equal(counts.totalConnected, 2);

    const state = determineLeaderboardVerificationUIState(counts);
    assert.equal(state.showModal, true);
    assert.equal(state.showStatusRow, true);

    // Modal renders with accurate split-layout copy and dynamic count
    const modalHtml = renderToStaticMarkup(
        React.createElement(ZeroVerificationModal, {
            isOpen: true,
            hasConnectedPlatforms: true,
            verifiedCount: state.verifiedCount,
            unverifiedCount: state.unverifiedCount,
            totalConnected: state.totalConnected,
            unverifiedAccounts: connections.filter((c) => !c.verified),
            onClose: () => {},
        })
    );
    assert.match(modalHtml, /LEADERBOARD ACCESS/);
    assert.match(modalHtml, /Your score is waiting\./);
    assert.match(modalHtml, /OWNERSHIP STATUS/);
    assert.match(modalHtml, /0 \/ 2/);
    assert.match(modalHtml, /PLATFORMS VERIFIED/);
    assert.match(modalHtml, /waiting for ownership verification/);
    assert.match(modalHtml, /AWAITING VERIFICATION/);
    assert.match(modalHtml, /Ownership pending/);
    assert.match(modalHtml, /LeetCode/);
    assert.match(modalHtml, /Codeforces/);
    assert.match(modalHtml, /Verify a platform/);
    assert.doesNotMatch(modalHtml, /Maybe later/);
    assert.match(modalHtml, /aria-label="Close modal"/);
    assert.match(modalHtml, /shadow-\[2px_2px_0px_#000\]/);

    // Compact status row renders behind modal with accurate counts and explanation
    const rowHtml = renderToStaticMarkup(
        React.createElement(VerificationStatusRow, {
            verifiedCount: state.verifiedCount,
            unverifiedCount: state.unverifiedCount,
        })
    );
    assert.match(rowHtml, /Verification incomplete/);
    assert.match(rowHtml, /0 of 2 connected platforms verified/);
    assert.match(rowHtml, /2 pending/);
    assert.match(rowHtml, /Review/);
    assert.match(rowHtml, /Unverified accounts don&#x27;t contribute to your score\.|Unverified accounts don't contribute to your score\./);
});

test("3. Modal dismissed → status row remains visible", () => {
    let isDismissed = false;
    const counts = { verifiedCount: 0, unverifiedCount: 2 };
    const state = determineLeaderboardVerificationUIState(counts);
    assert.equal(state.showModal, true);
    assert.equal(state.showStatusRow, true);

    // On entry: modal is open, status row is visible
    let modalHtml = renderToStaticMarkup(
        React.createElement(ZeroVerificationModal, {
            isOpen: !isDismissed,
            hasConnectedPlatforms: true,
            onClose: () => { isDismissed = true; },
        })
    );
    assert.ok(modalHtml.length > 0, "Modal renders on initial entry");

    let rowHtml = renderToStaticMarkup(
        React.createElement(VerificationStatusRow, {
            verifiedCount: state.verifiedCount,
            unverifiedCount: state.unverifiedCount,
        })
    );
    assert.match(rowHtml, /Verification incomplete/);

    // User dismisses modal
    isDismissed = true;

    // After dismissal: modal is closed, status row remains visible in DOM
    modalHtml = renderToStaticMarkup(
        React.createElement(ZeroVerificationModal, {
            isOpen: !isDismissed,
            hasConnectedPlatforms: true,
            onClose: () => { isDismissed = true; },
        })
    );
    assert.equal(modalHtml, "", "Dismissed modal remains closed");

    rowHtml = renderToStaticMarkup(
        React.createElement(VerificationStatusRow, {
            verifiedCount: state.verifiedCount,
            unverifiedCount: state.unverifiedCount,
        })
    );
    assert.match(rowHtml, /Verification incomplete/);
    assert.match(rowHtml, /0 of 2 connected platforms verified/);
});

test("4. At least one verified and one unverified → persistent status row only", () => {
    const platforms = [
        { portal: "github", portalUsername: "dev", ownershipStatus: "VERIFIED" },
        { portal: "leetcode", portalUsername: "coder", ownershipStatus: "CONNECTED_UNVERIFIED" },
    ];
    const connections = getVerificationConnections(platforms);
    const counts = calculateVerificationCounts(connections);
    assert.equal(counts.verifiedCount, 1);
    assert.equal(counts.unverifiedCount, 1);
    assert.equal(counts.totalConnected, 2);

    const state = determineLeaderboardVerificationUIState(counts);
    assert.equal(state.showModal, false);
    assert.equal(state.showStatusRow, true);

    const rowHtml = renderToStaticMarkup(
        React.createElement(VerificationStatusRow, {
            verifiedCount: state.verifiedCount,
            unverifiedCount: state.unverifiedCount,
        })
    );
    assert.match(rowHtml, /Verification incomplete/);
    assert.match(rowHtml, /1 of 2 connected platforms verified/);
    assert.match(rowHtml, /1 pending/);
    assert.match(rowHtml, /Review/);
});

test("5. Multiple verified and unverified platforms → correct counts summary in status row", () => {
    const platforms = [
        { portal: "github", portalUsername: "gh", ownershipStatus: "VERIFIED" },
        { portal: "leetcode", portalUsername: "lc", ownershipStatus: "VERIFIED" },
        { portal: "codeforces", portalUsername: "cf", ownershipStatus: "CONNECTED_UNVERIFIED" },
        { portal: "codechef", portalUsername: "cc", ownershipStatus: "PENDING" },
        { portal: "atcoder", portalUsername: "ac", ownershipStatus: "CONNECTED_UNVERIFIED" },
    ];
    const connections = getVerificationConnections(platforms);
    const counts = calculateVerificationCounts(connections);
    assert.equal(counts.verifiedCount, 2);
    assert.equal(counts.unverifiedCount, 3);
    assert.equal(counts.totalConnected, 5);

    const state = determineLeaderboardVerificationUIState(counts);
    assert.equal(state.showModal, false);
    assert.equal(state.showStatusRow, true);

    const rowHtml = renderToStaticMarkup(
        React.createElement(VerificationStatusRow, {
            verifiedCount: state.verifiedCount,
            unverifiedCount: state.unverifiedCount,
        })
    );
    assert.match(rowHtml, /Verification incomplete/);
    assert.match(rowHtml, /2 of 5 connected platforms verified/);
    assert.match(rowHtml, /3 pending/);
});

test("6. All connected platforms verified → neither component", () => {
    const platforms = [
        { portal: "github", portalUsername: "gh", ownershipStatus: "VERIFIED" },
        { portal: "leetcode", portalUsername: "lc", ownershipStatus: "VERIFIED" },
    ];
    const connections = getVerificationConnections(platforms);
    const counts = calculateVerificationCounts(connections);
    assert.equal(counts.verifiedCount, 2);
    assert.equal(counts.unverifiedCount, 0);

    const state = determineLeaderboardVerificationUIState(counts);
    assert.equal(state.showModal, false);
    assert.equal(state.showStatusRow, false);
    assert.equal(state.reason, "all_verified");
});

test("7. Verification completion → status row disappears when no unverified accounts remain", () => {
    let platforms = [
        { portal: "github", portalUsername: "gh", ownershipStatus: "VERIFIED" },
        { portal: "leetcode", portalUsername: "lc", ownershipStatus: "CONNECTED_UNVERIFIED" },
    ];
    let counts = calculateVerificationCounts(getVerificationConnections(platforms));
    let state = determineLeaderboardVerificationUIState(counts);
    assert.equal(state.showStatusRow, true);

    // Second platform verified
    platforms = [
        { portal: "github", portalUsername: "gh", ownershipStatus: "VERIFIED" },
        { portal: "leetcode", portalUsername: "lc", ownershipStatus: "VERIFIED" },
    ];
    counts = calculateVerificationCounts(getVerificationConnections(platforms));
    state = determineLeaderboardVerificationUIState(counts);

    assert.equal(state.showModal, false);
    assert.equal(state.showStatusRow, false);
    assert.equal(state.reason, "all_verified");
});

test("8. Ownership revocation → status row returns", () => {
    // Starts with 1 verified, 0 unverified (no warning)
    let platforms = [
        { portal: "leetcode", portalUsername: "coder", ownershipStatus: "VERIFIED" },
    ];
    let counts = calculateVerificationCounts(getVerificationConnections(platforms));
    let state = determineLeaderboardVerificationUIState(counts);
    assert.equal(state.showModal, false);
    assert.equal(state.showStatusRow, false);

    // Platform ownership is revoked
    platforms = [
        { portal: "leetcode", portalUsername: "coder", ownershipStatus: "REVOKED" },
    ];
    counts = calculateVerificationCounts(getVerificationConnections(platforms));
    assert.equal(counts.verifiedCount, 0);
    assert.equal(counts.unverifiedCount, 1);

    state = determineLeaderboardVerificationUIState(counts);
    assert.equal(state.showModal, true);
    assert.equal(state.showStatusRow, true);
});

test("9. Account disconnection → counts and visibility update", () => {
    let platforms = [
        { portal: "github", portalUsername: "gh", ownershipStatus: "VERIFIED" },
        { portal: "leetcode", portalUsername: "lc", ownershipStatus: "VERIFIED" },
        { portal: "codeforces", portalUsername: "cf", ownershipStatus: "CONNECTED_UNVERIFIED" },
        { portal: "codechef", portalUsername: "cc", ownershipStatus: "CONNECTED_UNVERIFIED" },
    ];
    let counts = calculateVerificationCounts(getVerificationConnections(platforms));
    let state = determineLeaderboardVerificationUIState(counts);
    assert.equal(state.showStatusRow, true);
    assert.equal(state.unverifiedCount, 2);

    // Unlink codeforces
    platforms = platforms.filter((p) => p.portal !== "codeforces");
    counts = calculateVerificationCounts(getVerificationConnections(platforms));
    state = determineLeaderboardVerificationUIState(counts);
    assert.equal(state.showStatusRow, true);
    assert.equal(state.unverifiedCount, 1);

    // Unlink codechef (last unverified account removed)
    platforms = platforms.filter((p) => p.portal !== "codechef");
    counts = calculateVerificationCounts(getVerificationConnections(platforms));
    state = determineLeaderboardVerificationUIState(counts);
    assert.equal(state.showModal, false);
    assert.equal(state.showStatusRow, false);
    assert.equal(state.reason, "all_verified");
});

test("10. Missing or unknown ownership status is treated as unverified once authoritative data is loaded", () => {
    const unverifiedCandidates = [
        { portal: "leetcode", portalUsername: "u1", ownershipStatus: null },
        { portal: "codeforces", portalUsername: "u2", ownershipStatus: undefined },
        { portal: "codechef", portalUsername: "u3", ownershipStatus: "CONNECTED_UNVERIFIED" },
        { portal: "atcoder", portalUsername: "u4", ownershipStatus: "PENDING" },
        { portal: "spoj", portalUsername: "u5", ownershipStatus: "VERIFICATION_PENDING" },
        { portal: "geeksforgeeks", portalUsername: "u6", ownershipStatus: "VERIFICATION_FAILED" },
        { portal: "medium", portalUsername: "u7", ownershipStatus: "REVOKED" },
        { portal: "kaggle", portalUsername: "u8", ownershipStatus: "EXPIRED" },
        { portal: "hackerrank", portalUsername: "u9", ownershipStatus: "UNKNOWN_CUSTOM_STRING" },
        // Disconnected or missing handle should be excluded completely
        { portal: "github", portalUsername: "", ownershipStatus: "VERIFIED" },
        { portal: "topcoder", portalUsername: "tc", disconnected: true, ownershipStatus: "VERIFIED" },
        // Legacy sync status or verified boolean without ownership status
        { portal: "codingninjas", portalUsername: "cn", verified: true, stats: [{ label: "Score", value: "9000" }] },
    ];

    const connections = getVerificationConnections(unverifiedCandidates);
    assert.equal(connections.length, 10);
    assert.equal(connections.every((c) => c.verified === false), true);

    const counts = calculateVerificationCounts(connections);
    assert.equal(counts.verifiedCount, 0);
    assert.equal(counts.unverifiedCount, 10);

    const state = determineLeaderboardVerificationUIState(counts);
    assert.equal(state.showModal, true);
    assert.equal(state.showStatusRow, true);
});

test("11. Loading state does not trigger false modal or status row", () => {
    const state = determineLeaderboardVerificationUIState({
        verifiedCount: 0,
        unverifiedCount: 2,
        loading: true,
    });
    assert.equal(state.showModal, false);
    assert.equal(state.showStatusRow, false);
    assert.equal(state.reason, "loading");
});

test("12. API error does not get interpreted as zero verified platforms", () => {
    const state = determineLeaderboardVerificationUIState({
        verifiedCount: 0,
        unverifiedCount: 2,
        error: true,
    });
    assert.equal(state.showModal, false);
    assert.equal(state.showStatusRow, false);
    assert.equal(state.reason, "error");
});

test("13. ZeroVerificationModal renders dynamic counts accurately (e.g. 0 / 3)", () => {
    const modalHtml = renderToStaticMarkup(
        React.createElement(ZeroVerificationModal, {
            isOpen: true,
            hasConnectedPlatforms: true,
            verifiedCount: 0,
            unverifiedCount: 3,
            totalConnected: 3,
            onClose: () => {},
        })
    );
    assert.match(modalHtml, /0 \/ 3/);
    assert.match(modalHtml, /PLATFORMS VERIFIED/);
    assert.match(modalHtml, /Your score is waiting\./);
});

test("14. ZeroVerificationModal shows +N more awaiting verification when > 2 accounts are unverified", () => {
    const accounts = [
        { portal: "leetcode", username: "lc_coder" },
        { portal: "codeforces", username: "cf_coder" },
        { portal: "codechef", username: "cc_coder" },
        { portal: "atcoder", username: "ac_coder" },
    ];
    const modalHtml = renderToStaticMarkup(
        React.createElement(ZeroVerificationModal, {
            isOpen: true,
            hasConnectedPlatforms: true,
            verifiedCount: 0,
            unverifiedCount: 4,
            totalConnected: 4,
            unverifiedAccounts: accounts,
            onClose: () => {},
        })
    );
    assert.match(modalHtml, /0 \/ 4/);
    assert.match(modalHtml, /AWAITING VERIFICATION/);
    assert.match(modalHtml, /LeetCode/);
    assert.match(modalHtml, /Codeforces/);
    assert.doesNotMatch(modalHtml, /CodeChef/); // sliced at 2
    assert.match(modalHtml, /\+2 more awaiting verification/);
});

test("15. ZeroVerificationModal gracefully omits account list when unverifiedAccounts is empty or omitted", () => {
    const modalHtml = renderToStaticMarkup(
        React.createElement(ZeroVerificationModal, {
            isOpen: true,
            hasConnectedPlatforms: true,
            verifiedCount: 0,
            unverifiedCount: 2,
            totalConnected: 2,
            onClose: () => {},
        })
    );
    assert.match(modalHtml, /0 \/ 2/);
    assert.doesNotMatch(modalHtml, /AWAITING VERIFICATION/);
});
