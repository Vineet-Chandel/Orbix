import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { createElement, createRef } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { Provider } from "react-redux";
import { store } from "../../store/index.js";
import { ToastProvider } from "../../context/ToastContext.js";
import { PublicProfileTopSection } from "./PublicProfileTopSection.js";
import { MobileBioPreview } from "./profileShowcaseShared.js";
import { LinkedInCard } from "./CardStudio/LinkedInCard.js";
import { CARD_THEMES } from "./CardStudio/types.js";
import { demoConnectedPortals, demoPublicProfile } from "../../data/demoProfileData.js";
import { DEFAULT_AVATAR_URL } from "../../utils/avatarConstants.js";
import type { PublicProfileData } from "../../utils/profileApi.js";
import {
    aggregateCodingStats,
    getCoderType,
    resolveShowcasedPlatforms,
    resolveShowcasedContests,
    getAllConnectedPlatforms,
    extractGitHubStats,
} from "../../utils/cardStatsAggregator.js";

function renderWithProviders(element: React.ReactElement) {
    return renderToStaticMarkup(
        createElement(
            Provider,
            { store, children: null },
            createElement(ToastProvider, null, element)
        )
    );
}

function renderTopSection(profileOverrides: Partial<PublicProfileData> = {}, inExplore = true) {
    const profile: PublicProfileData = {
        ...demoPublicProfile,
        isOwner: false,
        isPublic: true,
        ...profileOverrides,
    };
    const stats = aggregateCodingStats(demoConnectedPortals);
    const coderType = getCoderType(stats.totalSolved, stats.contests);
    const showcasedPlatforms = resolveShowcasedPlatforms(demoConnectedPortals, [], 3, false, profile.username);
    const allConnectedPlatforms = getAllConnectedPlatforms(demoConnectedPortals);
    const showcasedContests = resolveShowcasedContests([], demoConnectedPortals, [], 3, profile.username);
    const githubStats = extractGitHubStats(demoConnectedPortals, profile.username);

    return renderWithProviders(
        createElement(PublicProfileTopSection, {
            profile,
            avatarSrc: profile.photoUrl || profile.avatarUrl || DEFAULT_AVATAR_URL,
            stats,
            coderType,
            showcasedPlatforms,
            allConnectedPlatforms,
            showcasedContests,
            githubStats,
            connectedPortals: demoConnectedPortals,
            profilePageUrl: `https://orbix.dev/profile/u/${profile.username}`,
            displayLinks: Array.isArray(profile.links) ? profile.links.slice(0, 4) : [],
            contentWidth: "w-full",
            inExplore,
            containerWidth: 960,
            cardScale: 0.8,
            cardFace: "front",
            cardContainerRef: createRef<HTMLDivElement>(),
            developerInfoRef: createRef<HTMLDivElement>(),
            onFlipCard: () => {},
            onOpenCardModal: () => {},
            onOpenHireModal: () => {},
            onOpenResumePreview: () => {},
            onBlockUser: () => {},
        })
    );
}

describe("Top Developer Profile Section Refactor", () => {
    test("ExploreView renders compact single-row top navigation toolbar", () => {
        const exploreSource = readFileSync(new URL("../Explore/ExploreView.tsx", import.meta.url), "utf8");
        assert.match(
            exploreSource,
            /flex items-center justify-between gap-2 px-3 py-2\.5 sm:px-4 sm:py-3 rounded-2xl bg-white border-2 border-black shadow-\[3px_3px_0px_#000\]/
        );
        assert.match(exploreSource, /px-3 py-1\.5 rounded-full bg-black text-\[#86EFAC\]/);
        assert.match(exploreSource, /text-xs font-bold whitespace-nowrap/);
        assert.match(exploreSource, /Back to Developers <\/span>Catalog/);
        assert.match(exploreSource, /hidden md:flex items-center gap-2 min-w-0/);
        assert.match(exploreSource, /Public Profile/);
        assert.match(exploreSource, /w-8 h-8 rounded-full/);
        assert.match(exploreSource, /tabular-nums text-xs font-bold/);
    });

    test("renders unified mobile Hero & Stats + About & Skills and desktop 8/4 split for visitor with empty bio", () => {
        const markup = renderTopSection({
            username: "dev_siddharth",
            displayName: "Siddharth Rao",
            headline: "Full Stack Engineer & Competitive Programmer | IIIT Hyderabad",
            bio: "",
            location: "Hyderabad, India",
            college: {
                id: "college-iiit-h",
                officialName: "International Institute of Information Technology, Hyderabad",
                city: "Gachibowli",
                state: "Telangana",
                aisheCode: "U-0014",
            },
            skills: ["React", "Node.js", "C++", "PostgreSQL", "TypeScript"],
            isOwner: false,
            isPublic: true,
        });

        // Unified Mobile Profile Card Architecture (< lg)
        assert.ok(markup.includes("lg:hidden"));
        assert.ok(markup.includes("rounded-2xl bg-white border-2 border-black shadow-[4px_4px_0px_#000] p-4"));
        assert.ok(markup.includes("w-16 h-16 shrink-0 rounded-2xl border-2 border-black shadow-[2px_2px_0px_#000]"));
        assert.ok(markup.includes("grid grid-cols-3 gap-2 mt-4"));
        assert.ok(markup.includes("SOLVED"));
        assert.ok(markup.includes("CONTESTS"));
        assert.ok(markup.includes("PLATFORMS"));
        assert.ok(markup.includes("bg-[#86EFAC]"));
        assert.ok(markup.includes("whitespace-nowrap"));
        assert.ok(markup.includes("tabular-nums"));
        assert.ok(markup.includes("3D Card"));
        assert.ok(markup.includes("About &amp; Skills"));
        assert.ok(markup.includes("Block or report @dev_siddharth"));

        // Desktop Split View (lg:grid-cols-12 -> 8 + 4)
        assert.ok(markup.includes("hidden lg:grid lg:grid-cols-12 gap-6 items-stretch"));
        assert.ok(markup.includes("lg:col-span-8"));
        assert.ok(markup.includes("lg:col-span-4"));
        assert.ok(markup.includes("Developer Info"));
        assert.ok(markup.includes("p-5 flex flex-col justify-between"));
        assert.ok(markup.includes("line-clamp-2"));
        assert.ok(markup.includes("px-2.5 py-1 rounded-lg border-[1.5px] border-black bg-[#FAF8F5] text-xs font-semibold"));
        assert.ok(markup.includes("w-11 h-11"));
        assert.ok(markup.includes("Get the card"));

        // Conditional Bio: hides "No biography provided." and "Bio" section when bio is empty
        assert.ok(!markup.includes("No biography provided."));
        assert.ok(!markup.includes(">Bio<"));

        // Semantic heading inside Explore uses h2
        assert.ok(markup.includes("<h2 class=\"text-lg font-extrabold"));
    });

    test("renders owner view without visitor Connect or block buttons while preserving 3D Card CTA", () => {
        const markup = renderTopSection({ isOwner: true, bio: "" }, false);
        assert.ok(markup.includes("3D Card"));
        assert.ok(markup.includes("Get the card"));
        assert.ok(!markup.includes("Block or report"));
    });

    test("conditionally renders Bio section on both mobile and desktop when bio exists", () => {
        const bioText = "Systems programmer building distributed developer tooling.";
        const markup = renderTopSection({ bio: bioText }, false);

        assert.ok(markup.includes(bioText));
        assert.ok(markup.includes(">Bio<"));
        // Standalone profile uses h1 on mobile hero card
        assert.ok(markup.includes("<h1 class=\"text-lg font-extrabold"));
    });

    test("renders private visitor mode cleanly without empty bio placeholder", () => {
        const markup = renderTopSection({ isPublic: false, isOwner: false, bio: "" });
        assert.ok(markup.includes("Profile (Private Mode)"));
        assert.ok(!markup.includes("No biography provided."));
    });

    test("PublicProfilePage preserves Activity & Performance section untouched", () => {
        const profilePageSource = readFileSync(new URL("./PublicProfilePage.tsx", import.meta.url), "utf8");
        const topSectionSource = readFileSync(new URL("./PublicProfileTopSection.tsx", import.meta.url), "utf8");

        assert.match(profilePageSource, /<PublicProfileTopSection/);
        assert.match(profilePageSource, /PRACTICE & DEVELOPMENT ACTIVITY & PERFORMANCE SECTION/);
        assert.ok(!topSectionSource.includes("No biography provided."));
        assert.ok(!topSectionSource.includes("Developer Identity Block (Hidden on <sm"));
    });

    test("LinkedInCard preserves dark Orbix card structure with min-w-0 responsive safeguards", () => {
        const stats = aggregateCodingStats(demoConnectedPortals);
        const coderType = getCoderType(stats.totalSolved, stats.contests);
        const showcasedPlatforms = resolveShowcasedPlatforms(demoConnectedPortals, [], 3, false, demoPublicProfile.username);
        const allConnectedPlatforms = getAllConnectedPlatforms(demoConnectedPortals);
        const showcasedContests = resolveShowcasedContests([], demoConnectedPortals, [], 3, demoPublicProfile.username);
        const githubStats = extractGitHubStats(demoConnectedPortals, demoPublicProfile.username);

        const cardMarkup = renderWithProviders(
            createElement(LinkedInCard, {
                user: demoPublicProfile,
                stats,
                coderType,
                topPlatforms: showcasedPlatforms,
                allConnectedPlatforms,
                githubStats,
                includeGitHub: false,
                theme: CARD_THEMES.indigo,
                face: "front",
                publicProfileUrl: `https://orbix.dev/profile/u/${demoPublicProfile.username}`,
                connectedPortals: demoConnectedPortals,
                topContests: showcasedContests,
                showSocialLinks: false,
            })
        );

        assert.ok(cardMarkup.includes("min-w-0"));
        assert.ok(cardMarkup.includes("Profile Card"));
        assert.ok(cardMarkup.includes(demoPublicProfile.displayName || demoPublicProfile.username));
    });

    test("MobileBioPreview renders bio text cleanly with dialog support", () => {
        const html = renderToStaticMarkup(
            createElement(MobileBioPreview, {
                bio: "Distributed systems & competitive programming enthusiast.",
            })
        );
        assert.ok(html.includes("Distributed systems &amp; competitive programming enthusiast."));
        assert.ok(html.includes("<dialog"));
    });
});
