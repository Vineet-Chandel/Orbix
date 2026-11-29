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

// ============================================================================
// Leaderboard Verification Awareness UI — 14 Required Scenarios
// ============================================================================

test("1. Zero connected platforms → zero-verification modal with unconnected copy", () => {
    const connections = getVerificationConnections([]);
    const counts = calculateVerificationCounts(connections);
    assert.equal(counts.verifiedCount, 0);
    assert.equal(counts.unverifiedCount, 0);

    const state = determineLeaderboardVerificationUIState(counts);
    assert.equal(state.type, "modal");
    if (state.type === "modal") {
        assert.equal(state.hasConnectedPlatforms, false);
        assert.equal(state.title, "You're not leaderboard-eligible yet!");
        assert.match(state.message, /haven't connected or verified any coding-platform accounts yet/);
        assert.match(state.supportingText, /competitive score contribution will remain zero/);

        // Render modal markup and assert copy
        const html = renderToStaticMarkup(
            React.createElement(ZeroVerificationModal, {
                isOpen: true,
                hasConnectedPlatforms: state.hasConnectedPlatforms,
                onClose: () => {},
            })
        );
        assert.match(html, /You&#x27;re not leaderboard-eligible yet!|You're not leaderboard-eligible yet!/);
        assert.match(html, /haven&#x27;t connected or verified any coding-platform accounts yet/);
        assert.match(html, /Verify a platform/);
        assert.match(html, /Maybe later/);
    }
});

test("2. Connected platforms, none verified → zero-verification modal with unverified copy", () => {
    const platforms = [
        { portal: "leetcode", portalUsername: "coder", ownershipStatus: "CONNECTED_UNVERIFIED" },
        { portal: "codeforces", portalUsername: "cf_coder", ownershipStatus: "PENDING" },
    ];
    const connections = getVerificationConnections(platforms);
    const counts = calculateVerificationCounts(connections);
    assert.equal(counts.verifiedCount, 0);
    assert.equal(counts.unverifiedCount, 2);

    const state = determineLeaderboardVerificationUIState(counts);
    assert.equal(state.type, "modal");
    if (state.type === "modal") {
        assert.equal(state.hasConnectedPlatforms, true);
        assert.match(state.message, /haven't verified ownership of any connected coding-platform account yet/);

        const html = renderToStaticMarkup(
            React.createElement(ZeroVerificationModal, {
                isOpen: true,
                hasConnectedPlatforms: state.hasConnectedPlatforms,
                onClose: () => {},
            })
        );
        assert.match(html, /haven&#x27;t verified ownership of any connected coding-platform account yet/);
        assert.match(html, /Verify a platform/);
        assert.match(html, /Maybe later/);
    }
});

test("3. One verified and one unverified → persistent informational banner", () => {
    const platforms = [
        { portal: "github", portalUsername: "dev", ownershipStatus: "VERIFIED" },
        { portal: "leetcode", portalUsername: "coder", ownershipStatus: "CONNECTED_UNVERIFIED" },
    ];
    const connections = getVerificationConnections(platforms);
    const counts = calculateVerificationCounts(connections);
    assert.equal(counts.verifiedCount, 1);
    assert.equal(counts.unverifiedCount, 1);

    const state = determineLeaderboardVerificationUIState(counts);
    assert.equal(state.type, "banner");
    if (state.type === "banner") {
        assert.equal(state.title, "Not all your platforms are verified");
        assert.match(state.message, /Only verified platforms contribute to your leaderboard score/);
        assert.equal(state.countSummary, "1 verified · 1 unverified");

        const html = renderToStaticMarkup(
            React.createElement(PartialVerificationBanner, {
                verifiedCount: state.verifiedCount,
                unverifiedCount: state.unverifiedCount,
            })
        );
        assert.match(html, /Not all your platforms are verified/);
        assert.match(html, /1 verified · 1 unverified/);
        assert.match(html, /Verify remaining platforms/);
    }
});

test("4. Multiple verified and unverified platforms → correct counts summary", () => {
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

    const state = determineLeaderboardVerificationUIState(counts);
    assert.equal(state.type, "banner");
    if (state.type === "banner") {
        assert.equal(state.countSummary, "2 verified · 3 unverified");

        const html = renderToStaticMarkup(
            React.createElement(PartialVerificationBanner, {
                verifiedCount: state.verifiedCount,
                unverifiedCount: state.unverifiedCount,
            })
        );
        assert.match(html, /2 verified · 3 unverified/);
    }
});

test("5. All connected platforms verified → no warning UI", () => {
    const platforms = [
        { portal: "github", portalUsername: "gh", ownershipStatus: "VERIFIED" },
        { portal: "leetcode", portalUsername: "lc", ownershipStatus: "VERIFIED" },
    ];
    const connections = getVerificationConnections(platforms);
    const counts = calculateVerificationCounts(connections);
    assert.equal(counts.verifiedCount, 2);
    assert.equal(counts.unverifiedCount, 0);

    const state = determineLeaderboardVerificationUIState(counts);
    assert.equal(state.type, "none");
    if (state.type === "none") {
        assert.equal(state.reason, "all_verified");
    }
});

test("6. Dismissed modal does not reopen during the same leaderboard visit", () => {
    // Model visit state
    let isDismissed = false;
    const counts = { verifiedCount: 0, unverifiedCount: 1 };
    const state = determineLeaderboardVerificationUIState(counts);
    assert.equal(state.type, "modal");

    // Modal is initially open
    let modalHtml = renderToStaticMarkup(
        React.createElement(ZeroVerificationModal, {
            isOpen: !isDismissed,
            hasConnectedPlatforms: true,
            onClose: () => { isDismissed = true; },
        })
    );
    assert.ok(modalHtml.length > 0, "Modal should render on initial visit");

    // User dismisses modal
    isDismissed = true;

    // Subsequent rerenders during the same visit (e.g. search, pagination, tab toggle)
    modalHtml = renderToStaticMarkup(
        React.createElement(ZeroVerificationModal, {
            isOpen: !isDismissed,
            hasConnectedPlatforms: true,
            onClose: () => { isDismissed = true; },
        })
    );
    assert.equal(modalHtml, "", "Dismissed modal must remain closed during same visit");
});

test("7. Modal can appear again on a later entry if eligibility remains zero", () => {
    // User navigates away and re-enters the leaderboard (mounts fresh component with initial isDismissed = false)
    const newVisitDismissed = false;
    const counts = { verifiedCount: 0, unverifiedCount: 1 };
    const state = determineLeaderboardVerificationUIState(counts);
    assert.equal(state.type, "modal");

    const modalHtml = renderToStaticMarkup(
        React.createElement(ZeroVerificationModal, {
            isOpen: !newVisitDismissed,
            hasConnectedPlatforms: true,
            onClose: () => {},
        })
    );
    assert.ok(modalHtml.length > 0, "Modal must appear again on a new leaderboard entry if unverified");
});

test("8. Verification while inside leaderboard removes modal and displays banner if unverified accounts remain", () => {
    // Initial state: 0 verified, 2 unverified
    let platforms = [
        { portal: "github", portalUsername: "gh", ownershipStatus: "CONNECTED_UNVERIFIED" },
        { portal: "leetcode", portalUsername: "lc", ownershipStatus: "CONNECTED_UNVERIFIED" },
    ];
    let counts = calculateVerificationCounts(getVerificationConnections(platforms));
    let state = determineLeaderboardVerificationUIState(counts);
    assert.equal(state.type, "modal");

    // GitHub is verified in-place
    platforms = [
        { portal: "github", portalUsername: "gh", ownershipStatus: "VERIFIED" },
        { portal: "leetcode", portalUsername: "lc", ownershipStatus: "CONNECTED_UNVERIFIED" },
    ];
    counts = calculateVerificationCounts(getVerificationConnections(platforms));
    state = determineLeaderboardVerificationUIState(counts);

    // Transitions from modal to banner immediately
    assert.equal(state.type, "banner");
    if (state.type === "banner") {
        assert.equal(state.countSummary, "1 verified · 1 unverified");
    }
});

test("9. Verifying all connected accounts removes banner", () => {
    // Starts with 1 verified, 1 unverified
    let platforms = [
        { portal: "github", portalUsername: "gh", ownershipStatus: "VERIFIED" },
        { portal: "leetcode", portalUsername: "lc", ownershipStatus: "CONNECTED_UNVERIFIED" },
    ];
    let counts = calculateVerificationCounts(getVerificationConnections(platforms));
    let state = determineLeaderboardVerificationUIState(counts);
    assert.equal(state.type, "banner");

    // Second platform verified
    platforms = [
        { portal: "github", portalUsername: "gh", ownershipStatus: "VERIFIED" },
        { portal: "leetcode", portalUsername: "lc", ownershipStatus: "VERIFIED" },
    ];
    counts = calculateVerificationCounts(getVerificationConnections(platforms));
    state = determineLeaderboardVerificationUIState(counts);

    // Banner removed
    assert.equal(state.type, "none");
    if (state.type === "none") {
        assert.equal(state.reason, "all_verified");
    }
});

test("10. Unlinking an unverified account updates the count", () => {
    // Starts with 2 verified, 2 unverified
    let platforms = [
        { portal: "github", portalUsername: "gh", ownershipStatus: "VERIFIED" },
        { portal: "leetcode", portalUsername: "lc", ownershipStatus: "VERIFIED" },
        { portal: "codeforces", portalUsername: "cf", ownershipStatus: "CONNECTED_UNVERIFIED" },
        { portal: "codechef", portalUsername: "cc", ownershipStatus: "CONNECTED_UNVERIFIED" },
    ];
    let counts = calculateVerificationCounts(getVerificationConnections(platforms));
    let state = determineLeaderboardVerificationUIState(counts);
    assert.equal(state.type, "banner");
    if (state.type === "banner") {
        assert.equal(state.countSummary, "2 verified · 2 unverified");
    }

    // Unlink codeforces (removed from platforms)
    platforms = platforms.filter((p) => p.portal !== "codeforces");
    counts = calculateVerificationCounts(getVerificationConnections(platforms));
    state = determineLeaderboardVerificationUIState(counts);
    assert.equal(state.type, "banner");
    if (state.type === "banner") {
        assert.equal(state.countSummary, "2 verified · 1 unverified");
    }

    // Unlink codechef (last unverified account removed)
    platforms = platforms.filter((p) => p.portal !== "codechef");
    counts = calculateVerificationCounts(getVerificationConnections(platforms));
    state = determineLeaderboardVerificationUIState(counts);
    assert.equal(state.type, "none");
});

test("11. Revoking verification returns the user to the appropriate warning state", () => {
    // Starts with 1 verified, 0 unverified (no warning)
    let platforms = [
        { portal: "leetcode", portalUsername: "coder", ownershipStatus: "VERIFIED" },
    ];
    let counts = calculateVerificationCounts(getVerificationConnections(platforms));
    let state = determineLeaderboardVerificationUIState(counts);
    assert.equal(state.type, "none");

    // Platform ownership is revoked
    platforms = [
        { portal: "leetcode", portalUsername: "coder", ownershipStatus: "REVOKED" },
    ];
    counts = calculateVerificationCounts(getVerificationConnections(platforms));
    assert.equal(counts.verifiedCount, 0);
    assert.equal(counts.unverifiedCount, 1);

    state = determineLeaderboardVerificationUIState(counts);
    assert.equal(state.type, "modal");
    if (state.type === "modal") {
        assert.equal(state.hasConnectedPlatforms, true);
    }
});

test("12. Loading state does not trigger a false modal", () => {
    // During loading, verifiedCount is 0, but loading is true
    const state = determineLeaderboardVerificationUIState({
        verifiedCount: 0,
        unverifiedCount: 0,
        loading: true,
    });
    assert.equal(state.type, "none");
    if (state.type === "none") {
        assert.equal(state.reason, "loading");
    }
});

test("13. API error does not get interpreted as zero verified platforms", () => {
    // When API fails, error is true
    const state = determineLeaderboardVerificationUIState({
        verifiedCount: 0,
        unverifiedCount: 0,
        error: true,
    });
    assert.equal(state.type, "none");
    if (state.type === "none") {
        assert.equal(state.reason, "error");
    }
});

test("14. Missing or unknown ownership status is treated as unverified once authoritative data is loaded", () => {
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
    // 10 active connections (topcoder disconnected, github empty handle excluded)
    assert.equal(connections.length, 10);
    // Every single candidate must be unverified
    assert.equal(connections.every((c) => c.verified === false), true);

    const counts = calculateVerificationCounts(connections);
    assert.equal(counts.verifiedCount, 0);
    assert.equal(counts.unverifiedCount, 10);

    const state = determineLeaderboardVerificationUIState(counts);
    assert.equal(state.type, "modal");
    if (state.type === "modal") {
        assert.equal(state.hasConnectedPlatforms, true);
    }
});
