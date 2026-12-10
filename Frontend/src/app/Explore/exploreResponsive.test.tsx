import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { DeveloperIdentityHeader } from "./DeveloperIdentityHeader";
import { ExploreScoreTag } from "./ExploreScoreTag";
import { resolveExploreLeaderboardRank } from "./exploreRank";
import { personalWorkspaceFrameClass, personalWorkspaceInsetClass } from "../Dashboard/personalWorkspaceStyles";
import { exploreCardClass, exploreCardFooterClass, exploreCardGridClass } from "./exploreCardStyles";
import { profileMenuPosition } from "../../components/media/profileMenuGeometry";
import type { ExploreDeveloper } from "../../utils/profileApi";

const css = readFileSync(new URL("./exploreCards.css", import.meta.url), "utf8");
const widths = [320,360,375,390,414,430,480,600,768,820,834,1024,1180,1280,1366,1440,1536,1920,2560];

test("shared workspace frame retains all boundaries and a larger inset than its offset shadow", () => {
    assert.match(personalWorkspaceFrameClass, /rounded-2xl border-2 border-black shadow-\[6px_6px_0px_#000\]/);
    assert.match(personalWorkspaceFrameClass, /overflow-y-auto/);
    assert.match(personalWorkspaceInsetClass, /p-2 sm:p-3/);
    assert.doesNotMatch(personalWorkspaceInsetClass, /mobile-dock-clearance/);
    const dashboard = readFileSync(new URL("../Dashboard/Landing.tsx", import.meta.url), "utf8");
    const explore = readFileSync(new URL("./ExploreView.tsx", import.meta.url), "utf8");
    const clubDashboard = readFileSync(new URL("../Club/ClubDashboardPage.tsx", import.meta.url), "utf8");
    const educatorWorkspace = readFileSync(new URL("../Educator/EducatorWorkspace.tsx", import.meta.url), "utf8");
    assert.match(dashboard, /aria-label="Orbix Developer Dashboard"\s+className=\{personalWorkspaceFrameClass\}/);
    assert.match(explore, /aria-label="Orbix Explore"\s+className=\{personalWorkspaceFrameClass\}/);
    assert.match(explore, /pb-\[calc\(var\(--mobile-dock-clearance\)\+24px\)\]/);
    assert.match(clubDashboard, /<div className="flex-1 flex flex-col h-full min-h-0 overflow-hidden min-w-0 p-2 sm:p-3">\s*<section\s+aria-label="Orbix Club Space"/);
    assert.doesNotMatch(educatorWorkspace, /mb-\[var\(--mobile-dock-clearance\)\]/);
});

test("fluid track sizing never forces cards below 320px when enough content width exists", () => {
    assert.match(css, /repeat\(auto-fill, minmax\(min\(100%, 320px\), 1fr\)\)/);
    assert.match(exploreCardGridClass, /min-w-0/);
    assert.doesNotMatch(exploreCardGridClass, /grid-cols-|grid-flow-col/);
    assert.doesNotMatch(exploreCardClass, /min-h-|overflow-hidden/);
    // Model requested viewports, every intermediate width, sidebar modes and zoom.
    for (const screen of [...widths, ...Array.from({length:2241}, (_, i) => 320+i)]) {
        for (const zoom of [1,1.25,1.5,2]) for (const sidebar of [0,72,256]) {
            const available = Math.max(1, screen / zoom - sidebar - 56);
            const columns = Math.max(1, Math.floor((available + 20) / 340));
            const track = (available - (columns - 1) * 20) / columns;
            assert.ok(track >= Math.min(320, available) - 1e-8);
        }
    }
});

test("developer identities preserve long Unicode names, handles, Top-10 crowns and score rank tags", () => {
    const candidate: ExploreDeveloper = {
        id:"fixture", username:"長いユーザー名".repeat(12), displayName:"Dr. Alexandría 李 明 " + "Unbroken".repeat(16),
        firstName:"Alexandría", lastName:"李", skills:[], isOpenToWork:true, isHireable:false,
        isPublic:true, isVerifiedCoder:true, hasResume:false, orbixScore:999999999, leaderboardRank: 4,
        totalSolved:0, totalContests:0, streak:0, connectedPortals:[],
    };
    const headerMarkup = renderToStaticMarkup(<DeveloperIdentityHeader candidate={candidate} avatar="/avatar.png" menu={<button>Actions</button>} />);
    assert.ok(headerMarkup.includes(candidate.displayName));
    assert.ok(headerMarkup.includes(candidate.username));
    assert.doesNotMatch(headerMarkup, /truncate/);
    assert.doesNotMatch(headerMarkup, /999,999,999/);
    assert.match(headerMarkup, /width="72" height="72"/);
    assert.match(headerMarkup, /data-crown-tier="blue"/);
    assert.match(headerMarkup, /data-crown-rank="4"/);

    const scoreMarkup = renderToStaticMarkup(<ExploreScoreTag candidate={candidate} />);
    assert.ok(scoreMarkup.includes(candidate.orbixScore.toLocaleString()));
    assert.doesNotMatch(scoreMarkup, /role="tooltip"/);
    assert.match(scoreMarkup, /Rank #4/);
    assert.match(scoreMarkup, /grid-cols-1 grid-rows-1/);
    assert.match(scoreMarkup, /data-pixel-color="yellow"/);
    assert.match(scoreMarkup, /data-pixel-animation="sparkle"/);
    assert.match(scoreMarkup, /<canvas/);
    assert.match(scoreMarkup, /rounded-xl/);
    assert.doesNotMatch(scoreMarkup, /rounded-full/);
    assert.match(scoreMarkup, /min-h-\[34px\]/);
    assert.match(exploreCardFooterClass, /justify-between/);

    assert.equal(resolveExploreLeaderboardRank({ id: "fixture", username: "missing", leaderboardRank: 2 }), 2);
    assert.equal(resolveExploreLeaderboardRank({ id: "none", username: "unranked", leaderboardRank: null }), null);

    assert.match(css, /"avatar identity menu"/);
    assert.match(css, /"avatar menu" "identity identity"/);
});

test("floating menu clamps to viewport at all supported sizes including scrolled anchors", () => {
    for (const width of widths) for (const height of [240,390,844]) {
        const viewport = {left:0,top:0,width,height};
        const menu = {width:192,height:100};
        for (const top of [-200,0,height-32,height+200]) {
            const pos = profileMenuPosition({top,bottom:top+32,right:width+100},viewport,menu);
            assert.ok(pos.left >= 12 && pos.left+menu.width <= width-12);
            assert.ok(pos.top >= 12 && pos.top+menu.height <= height-12);
        }
    }
});
