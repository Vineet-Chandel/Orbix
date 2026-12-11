import assert from "node:assert/strict";
import { test } from "node:test";
import { SHOWCASE_CLUBS, SHOWCASE_COLLEGE, SHOWCASE_EVENTS } from "./landingShowcaseData";

test("landing showcase is institution-neutral and event organizers match sample communities", () => {
    assert.equal(SHOWCASE_CLUBS.length, 3);
    assert.equal(SHOWCASE_EVENTS.length, 6);
    const data = JSON.stringify([SHOWCASE_CLUBS, SHOWCASE_EVENTS, SHOWCASE_COLLEGE]);
    assert.doesNotMatch(data, /PSIT|Pranveer|Kanpur|AWS|GDG|Google Developer|vineet|cloudinary/i);
    for (const club of SHOWCASE_CLUBS) {
        assert.equal(club.isCurrentClub, false);
        assert.equal(club.websiteUrl, null);
        assert.equal(club.publicEmail, null);
        assert.equal(club.coordinators.length, 0);
        assert.equal(club.links.length, 0);
    }
    for (const event of SHOWCASE_EVENTS) {
        const club = SHOWCASE_CLUBS.find((item) => item.id === event.clubId);
        assert.ok(club);
        assert.equal(event.clubName, club.name);
        assert.equal(event.clubLogoUrl, club.logoUrl);
    }
    assert.equal(SHOWCASE_EVENTS.filter((event) => event.scope === "PAN_INDIA").length, 3);
    assert.equal(SHOWCASE_EVENTS.filter((event) => event.scope === "CAMPUS").length, 3);
});
