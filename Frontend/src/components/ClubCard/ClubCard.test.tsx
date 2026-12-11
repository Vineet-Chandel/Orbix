import React from "react";
import assert from "node:assert/strict";
import { test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { ClubCard } from "./index";
import { MOCK_CLUBS_DATA } from "../../LandingPages/Main-Landing-Pages/Personal-Account-Landing-Pages/clubs/mockClubs";

const club = {
    ...MOCK_CLUBS_DATA[0],
    name: "AI Innovation Collective",
    slug: "ai-innovation-collective",
    collegeName: "Example Campus",
    memberCount: 28,
    eventsCount: 4,
    achievementsCount: 2,
    foundedYear: 2025,
    focusAreas: ["AI", "Data Science", "Systems", "Research"],
    recruitmentStatus: "open" as const,
    isCurrentClub: true,
};

test("club card renders the event-style layout with club metadata and existing actions", () => {
    const markup = renderToStaticMarkup(
        <MemoryRouter><ClubCard club={club} showCampusName={false} /></MemoryRouter>
    );
    for (const text of ["AI Innovation Collective", "@ai-innovation-collective", "Recruiting", "Your club", "28 members", "4 events", "2 honors", "#AI", "#Data Science", "+2 more", "Est. 2025", "Explore", "Verified Club"]) {
        assert.ok(markup.includes(text), text);
    }
    assert.ok(markup.includes("aspect-[16/10] sm:aspect-[16/9]"));
    assert.ok(markup.includes("rounded-b-2xl border-b-2 border-black"));
    assert.ok(markup.includes('href="/clubs/ai-innovation-collective"'));
    assert.ok(markup.includes('data-pixel-color="green"'));
    assert.doesNotMatch(markup, /Individual Participation|View Pass|RSVPs|Attended/);
});

test("club card renders empty metrics and fallback media without falsely showing recruitment or ownership", () => {
    const markup = renderToStaticMarkup(
        <MemoryRouter><ClubCard club={{ ...club, logoUrl: null, coverImageUrl: null, memberCount: 0, eventsCount: 0, achievementsCount: 0, focusAreas: [], foundedYear: null, isCurrentClub: false, recruitmentStatus: "closed" }} /></MemoryRouter>
    );
    assert.match(markup, /Example Campus/);
    assert.match(markup, /0 members/);
    assert.match(markup, /0 events/);
    assert.match(markup, /Club profile/);
    assert.doesNotMatch(markup, /Recruiting|Your club|0 honors|\+0 more/);
});
