import React from "react";
import assert from "node:assert/strict";
import { test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { ToastProvider } from "../../../../context/ToastContext";
import { ClubsShowcase } from "./Landing";
import { StudentCampusClubsPureView } from "../../../../app/Club/CollegeClubs/StudentCampusClubsPureView";
import { CollegeEventsPureView } from "../../../../app/Events/CollegeEventsPureView";
import { OrbixOverview } from "../../../../seo/PublicAnswers";
import { SHOWCASE_CLUBS, SHOWCASE_EVENTS, SHOWCASE_COLLEGE } from "./landingShowcaseData";

test("landing club and event previews omit their internal headers and filters but keep cards", () => {
    const html = renderToStaticMarkup(<MemoryRouter><ToastProvider><ClubsShowcase /></ToastProvider></MemoryRouter>);
    const preview = html.slice(html.indexOf('aria-label="Campus Clubs and Chapters"'));
    const visibleText = preview.replace(/<[^>]*>/g, " ");
    assert.doesNotMatch(visibleText, /Campus Clubs &amp; Chapters|Discover example student communities|Illustrative examples|College &amp; National Events Hub|Showing\s+3\s+of\s+3/);
    assert.doesNotMatch(html, /placeholder="Search by club name|placeholder="Search events, clubs, topics|aria-label="Filter events and invite club leads/);
    for (const club of SHOWCASE_CLUBS) assert.ok(html.includes(club.name));
    for (const event of SHOWCASE_EVENTS) assert.ok(visibleText.includes(event.title.replace(/&/g, "&amp;")), event.title);
    assert.match(html, /Inter-College Hackathons/);
    assert.match(html, /Campus Sessions/);
});

test("internal views retain directory headers and controls by default", () => {
    const html = renderToStaticMarkup(<MemoryRouter><ToastProvider>
        <StudentCampusClubsPureView clubs={SHOWCASE_CLUBS} collegeData={{ collegeName: SHOWCASE_COLLEGE.officialName }} />
        <CollegeEventsPureView events={SHOWCASE_EVENTS} collegeName={SHOWCASE_COLLEGE.officialName} staticEngagement />
    </ToastProvider></MemoryRouter>);
    assert.match(html, /Campus Clubs &amp; Chapters/);
    assert.match(html, /Search by club name/);
    assert.match(html, /College &amp; National Events Hub/);
    assert.match(html, /Search events, clubs, topics/);
});

test("brand overview precedes frequently asked questions", () => {
    const html = renderToStaticMarkup(<MemoryRouter><OrbixOverview /></MemoryRouter>);
    const overview = html.indexOf("What is Orbix?");
    const faq = html.indexOf("Frequently asked questions");
    assert.ok(overview >= 0 && faq > overview);
    assert.match(html, /w-full bg-\[#FAF6EE\] overflow-hidden/);
    assert.match(html, /w-full bg-\[#FAF6EE\] relative z-10 font-sans/);
    assert.match(html, /max-w-\[1550px\] mx-auto/);
    assert.match(html, /Orbix, also known as The Orbix World, lets developers connect coding accounts like GitHub and LeetCode/);
    for (const href of ["/platforms", "/events", "/leaderboard", "/about"]) assert.ok(html.includes(`href="${href}"`));
    const scallops = html.indexOf("M0 36A36 36 0 0 1 72 36Z");
    const darkPanel = html.indexOf("w-full bg-black text-white");
    assert.ok(overview < scallops && scallops < darkPanel && darkPanel < faq);
    assert.match(html, /bg-\[#171717\] border-\[#a2ff86\]/);
    assert.match(html, /aria-expanded="true"/);
    assert.match(html, /text-neutral-300/);
    assert.match(html, /data-faq-model="keyboard"/);
    assert.equal((html.match(/data-faq-model=/g) || []).length, 1);
    assert.match(html, /fill-white group-hover:fill-/);
});
