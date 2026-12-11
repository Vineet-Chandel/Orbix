import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { ToastProvider } from "../../context/ToastContext.js";
import type { CollegeEventItem } from "../../api/collegeEventsApi.js";
import { EventCard, adaptClubEvent, clubEventOrganizerOptions } from "../../components/EventCard/index.js";
import { CollegeEventsPureView } from "./CollegeEventsPureView.js";
import { partitionHubEvents } from "./collegeEventsHubUtils.js";

function makeEvent(overrides: Partial<CollegeEventItem> & { id: string; title: string }): CollegeEventItem {
    return {
        clubId: "club-aws-sbg",
        slug: overrides.id,
        summary: `${overrides.title} summary`,
        description: `${overrides.title} description`,
        startsAt: "2026-11-15T10:00:00+05:30",
        endsAt: "2026-11-15T18:00:00+05:30",
        timezone: "Asia/Kolkata",
        locationType: "in_person",
        venueOrLocation: "Campus Hall",
        registrationUrl: null,
        coverImageUrl: "https://example.com/banner.jpg",
        status: "completed",
        scope: "CAMPUS",
        isTeamEvent: false,
        minTeamSize: 1,
        maxTeamSize: 1,
        publishedAt: "2026-11-01T10:00:00+05:30",
        createdAt: "2026-11-01T10:00:00+05:30",
        clubName: "AWS SBG",
        clubSlug: "aws-sbg",
        clubLogoUrl: "",
        clubBannerUrl: "",
        collegeName: "Pranveer Singh Institute of Technology, Kanpur",
        collegeId: "psit-kanpur",
        clubCategory: "Technical & Coding",
        likesCount: 0,
        hasLiked: false,
        isRegistered: false,
        registrationStatus: null,
        ticketCode: null,
        registrationsCount: 0,
        ...overrides,
    };
}

function renderHub(events: CollegeEventItem[]) {
    return renderToStaticMarkup(
        createElement(
            ToastProvider,
            null,
            createElement(
                MemoryRouter,
                null,
                createElement(CollegeEventsPureView, {
                    events,
                    collegeName: "Pranveer Singh Institute of Technology, Kanpur",
                    collegeId: "psit-kanpur",
                    staticEngagement: true,
                    showBottomIllustration: false,
                })
            )
        )
    );
}

const FIXED_NOW_MS = new Date("2026-12-10T14:00:00Z").getTime();

describe("College & National Events Hub - Redesign, Quick Filters & Horizontal Carousels", () => {
    test("partitionHubEvents places completed Pan-India & Campus events into Recent without duplicates when active events exist", () => {
        const events: CollegeEventItem[] = [
            makeEvent({
                id: "active-pan",
                title: "National AI Summit '27",
                scope: "PAN_INDIA",
                status: "published",
                startsAt: "2027-02-10T10:00:00+05:30",
                endsAt: "2027-02-10T18:00:00+05:30",
            }),
            makeEvent({
                id: "active-campus",
                title: "Campus React Workshop",
                scope: "CAMPUS",
                status: "published",
                startsAt: "2027-02-12T10:00:00+05:30",
                endsAt: "2027-02-12T13:00:00+05:30",
            }),
            makeEvent({
                id: "done-pan-newer",
                title: "fvrbvrd",
                scope: "PAN_INDIA",
                status: "completed",
                startsAt: "2026-11-18T22:22:00+05:30",
                endsAt: "2026-11-19T10:00:00+05:30",
            }),
            makeEvent({
                id: "done-campus-newest",
                title: "RGEGGEGEGE",
                scope: "CAMPUS",
                status: "completed",
                startsAt: "2026-11-22T19:26:00+05:30",
                endsAt: "2026-11-23T10:00:00+05:30",
            }),
        ];

        const result = partitionHubEvents({
            events,
            timeFilter: "live",
            quickFilter: "all",
            selectedClubId: "all",
            searchQuery: "",
            nowMs: FIXED_NOW_MS,
        });

        assert.deepEqual(result.panIndiaEvents.map((e) => e.id), ["active-pan"]);
        assert.deepEqual(result.campusEvents.map((e) => e.id), ["active-campus"]);
        assert.deepEqual(result.recentEvents.map((e) => e.id), ["done-campus-newest", "done-pan-newer"]);

        const panOnly = partitionHubEvents({
            events,
            timeFilter: "live",
            quickFilter: "pan_india",
            selectedClubId: "all",
            searchQuery: "",
            nowMs: FIXED_NOW_MS,
        });
        assert.deepEqual(panOnly.panIndiaEvents.map((e) => e.id), ["active-pan"]);
        assert.equal(panOnly.campusEvents.length, 0);
        assert.deepEqual(panOnly.recentEvents.map((e) => e.id), ["done-pan-newer"]);

        const openNowOnly = partitionHubEvents({
            events,
            timeFilter: "live",
            quickFilter: "open_now",
            selectedClubId: "all",
            searchQuery: "",
            nowMs: FIXED_NOW_MS,
        });
        assert.deepEqual(openNowOnly.panIndiaEvents.map((e) => e.id), ["active-pan"]);
        assert.deepEqual(openNowOnly.campusEvents.map((e) => e.id), ["active-campus"]);
        assert.equal(openNowOnly.recentEvents.length, 0);
    });

    test("partitionHubEvents splits completed-only pool cleanly with zero duplicates and sorted most recent first", () => {
        const events: CollegeEventItem[] = [
            makeEvent({ id: "pan-1", title: "kuch too tabhaii", scope: "PAN_INDIA", startsAt: "2026-11-12T10:00:00+05:30", endsAt: "2026-11-12T18:00:00+05:30", clubId: "club-dholakpur", clubName: "DHOLAKPUR KA CLUB" }),
            makeEvent({ id: "pan-2", title: "PAN HACKATHON", scope: "PAN_INDIA", startsAt: "2026-11-16T10:00:00+05:30", endsAt: "2026-11-16T18:00:00+05:30" }),
            makeEvent({ id: "pan-3", title: "fvrbvrd", scope: "PAN_INDIA", startsAt: "2026-11-18T10:00:00+05:30", endsAt: "2026-11-18T18:00:00+05:30" }),
            makeEvent({ id: "camp-1", title: "heelooo india", scope: "CAMPUS", startsAt: "2026-11-11T10:00:00+05:30", endsAt: "2026-11-11T18:00:00+05:30" }),
            makeEvent({ id: "camp-2", title: "cved", scope: "CAMPUS", startsAt: "2026-11-12T10:00:00+05:30", endsAt: "2026-11-12T18:00:00+05:30" }),
            makeEvent({ id: "camp-3", title: "Build Verse Registration", scope: "CAMPUS", startsAt: "2026-11-15T10:00:00+05:30", endsAt: "2026-11-15T18:00:00+05:30" }),
            makeEvent({ id: "camp-4", title: "CAMPUS HACKATHON", scope: "CAMPUS", startsAt: "2026-11-16T10:00:00+05:30", endsAt: "2026-11-16T18:00:00+05:30" }),
            makeEvent({ id: "camp-5", title: "RGEGGEGEGE", scope: "CAMPUS", startsAt: "2026-11-22T10:00:00+05:30", endsAt: "2026-11-22T18:00:00+05:30" }),
        ];

        const result = partitionHubEvents({
            events,
            timeFilter: "live",
            selectedClubId: "all",
            searchQuery: "",
            nowMs: FIXED_NOW_MS,
        });

        assert.equal(result.recentEvents.length, 4);
        assert.deepEqual(result.recentEvents.map((e) => e.id), ["camp-5", "pan-3", "pan-2", "camp-4"]);
        assert.ok(result.panIndiaEvents.length >= 1);
        assert.ok(result.campusEvents.length >= 1);

        const allIds = result.allFilteredEvents.map((e) => e.id);
        assert.equal(allIds.length, 8);
        assert.equal(new Set(allIds).size, 8, "Every event appears exactly once");
    });

    test("hides Recent Events heading completely when recent list is empty", () => {
        const upcomingOnly: CollegeEventItem[] = [
            makeEvent({
                id: "up-pan",
                title: "Future Pan India Hackathon",
                scope: "PAN_INDIA",
                status: "published",
                startsAt: "2027-03-01T10:00:00+05:30",
                endsAt: "2027-03-02T18:00:00+05:30",
            }),
            makeEvent({
                id: "up-camp",
                title: "Future Campus Workshop",
                scope: "CAMPUS",
                status: "published",
                startsAt: "2027-03-05T10:00:00+05:30",
                endsAt: "2027-03-05T14:00:00+05:30",
            }),
        ];

        const html = renderHub(upcomingOnly);
        assert.ok(html.includes("Inter-College Hackathons"));
        assert.ok(html.includes("Campus Sessions"));
        assert.ok(!html.includes("Recent Events"));
    });

    test("renders aligned header, grounded search bar, untruncated section headers, and unobstructed edge-to-edge event cards", () => {
        const mixedEvents: CollegeEventItem[] = [
            makeEvent({
                id: "live-pan-1",
                title: "Pan India Spring Hackathon",
                scope: "PAN_INDIA",
                status: "published",
                startsAt: "2027-02-10T10:00:00+05:30",
                endsAt: "2027-02-11T18:00:00+05:30",
                registrationsCount: 0,
            }),
            makeEvent({
                id: "live-pan-2",
                title: "Pan India Systems Challenge",
                scope: "PAN_INDIA",
                status: "published",
                startsAt: "2027-02-15T10:00:00+05:30",
                endsAt: "2027-02-16T18:00:00+05:30",
                registrationsCount: 14,
            }),
            makeEvent({
                id: "live-campus-1",
                title: "Cloud Native Workshop",
                scope: "CAMPUS",
                status: "published",
                startsAt: "2027-02-18T10:00:00+05:30",
                endsAt: "2027-02-18T14:00:00+05:30",
                isTeamEvent: true,
                minTeamSize: 2,
                maxTeamSize: 2,
            }),
            makeEvent({
                id: "live-campus-2",
                title: "Docker Deployment Clinic",
                scope: "CAMPUS",
                status: "published",
                startsAt: "2027-02-20T10:00:00+05:30",
                endsAt: "2027-02-20T14:00:00+05:30",
            }),
            makeEvent({
                id: "recent-1",
                title: "Winter Club Sprint Archive",
                scope: "CAMPUS",
                status: "completed",
                startsAt: "2026-11-22T10:00:00+05:30",
                endsAt: "2026-11-22T18:00:00+05:30",
            }),
            makeEvent({
                id: "recent-2",
                title: "Autumn Pan India Arena",
                scope: "PAN_INDIA",
                status: "completed",
                startsAt: "2026-11-18T10:00:00+05:30",
                endsAt: "2026-11-18T18:00:00+05:30",
            }),
        ];

        const html = renderHub(mixedEvents);

        // 1. Aligned Header & Responsive Side-by-Side Search/Filter Card (stacked on < lg, left/right row on lg+)
        assert.ok(html.includes("flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4"));
        assert.ok(html.includes("flex items-start gap-3 min-w-0 lg:flex-1"));
        assert.ok(html.includes("w-11 h-11 shrink-0 mt-0.5 rounded-xl bg-[#FDE047]"));
        assert.ok(html.includes("Illustrative examples of hackathons, hands-on workshops, and inter-college competitions."));
        assert.ok(!html.includes("Campus: <strong"));
        assert.ok(!html.includes("Pan India</span>"));

        // 2. Compact Search & Filter Bar (right on lg+, below header on mobile; quick filter pills & Campus Club dropdown removed)
        const pureViewSource = readFileSync(new URL("./CollegeEventsPureView.tsx", import.meta.url), "utf8");
        assert.ok(html.includes("w-full lg:w-[23rem] xl:w-[27rem] shrink-0 rounded-2xl bg-white border-2 border-black shadow-[3px_3px_0px_#000] p-2 sm:p-2.5"));
        assert.ok(html.includes("Search events, clubs, topics..."));
        assert.ok(html.includes(">Filter<"));
        assert.ok(!html.includes(">All<"));
        assert.ok(!html.includes(">Pan-India<"));
        assert.ok(!html.includes(">Open Now<"));
        assert.ok(!html.includes("border-t border-black/10 flex items-center gap-1.5 overflow-x-auto"));
        assert.ok(!pureViewSource.includes("All Campus Clubs"));
        assert.ok(!pureViewSource.includes("NeoSelect"));

        // 3. Clean Listing Headers (no circular counting tags, full untruncated titles, w-8 h-8 buttons)
        assert.ok(html.includes("Inter-College Hackathons"));
        assert.ok(html.includes("Campus Sessions"));
        assert.ok(html.includes("Recent Events"));
        assert.ok(html.includes("Scroll Recent Events left"));
        assert.ok(html.includes("Scroll Recent Events right"));
        assert.ok(html.includes("w-8 h-8 rounded-full"));

        // Horizontal scroll layout across all 3 tracks
        const trackMatches = html.match(/flex flex-nowrap items-stretch gap-4 sm:gap-5 overflow-x-auto/g) || [];
        assert.equal(trackMatches.length, 3, "All 3 listings must use horizontal scroll tracks");

        // 4. Premium Edge-to-Edge Card Redesign with SVG backdrops, no Pan-India/Campus text tags, no hover lift/underline
        assert.ok(html.includes("w-full aspect-[16/10] sm:aspect-[16/9] overflow-hidden bg-neutral-900 rounded-b-2xl border-b-2 border-black"));
        assert.ok(html.includes("object-cover object-center transition-transform duration-300 group-hover:scale-[1.03]"));
        assert.ok(!html.includes("hover:-translate-y-1"));
        assert.ok(!html.includes("group-hover:underline"));
        assert.ok(!html.includes(">PAN INDIA<"));
        assert.ok(!html.includes(">CAMPUS<"));
        assert.ok(html.includes("id=\"IN-AN\""), "Pan-India card uses IndiaMapBackdrop SVG");
        assert.ok(html.includes("viewBox=\"0 0 20 20\""), "Campus card uses CampusPillarsBackdrop SVG");
        assert.ok(html.includes("OPEN"));
        assert.ok(html.includes("COMPLETED"));
        assert.ok(html.includes("px-2 py-1 rounded-lg bg-[#FAF8F5] border border-black/15 hover:border-black hover:bg-white text-xs font-bold tabular-nums"));
        assert.ok(html.includes("mx-4 mt-3 mb-3.5 p-2.5 rounded-xl bg-[#FAF8F5]/90 border border-black/15 grid grid-cols-2 gap-2 text-xs"));
        assert.ok(html.includes("2–2 Members"));
        assert.ok(html.includes("Be first to join"));
        assert.ok(html.includes("14 registered"));
        assert.ok(html.includes("Register"));
        assert.ok(html.includes("Enroll Now"));
        assert.ok(html.includes("Completed"));
        assert.ok(html.includes("orbix-pixel-button"));
        assert.ok(!html.includes("TEAM SIZE:"));

        // Zero duplicate event headings
        for (const ev of mixedEvents) {
            const cardHeadingMatches = html.match(new RegExp(`<h3[^>]*>${ev.title}</h3>`, "g")) || [];
            assert.equal(cardHeadingMatches.length, 1, `Expected "${ev.title}" card once, saw ${cardHeadingMatches.length}`);
        }
    });

    test("renders PixelButton with distinct colors and animations for every card stage in bottom-right footer", () => {
        const stageEvents: CollegeEventItem[] = [
            makeEvent({
                id: "stage-register-pan",
                title: "National Cloud Cup",
                scope: "PAN_INDIA",
                status: "published",
                startsAt: "2027-03-01T10:00:00+05:30",
                endsAt: "2027-03-01T18:00:00+05:30",
            }),
            makeEvent({
                id: "stage-enroll-campus",
                title: "Campus Systems Lab",
                scope: "CAMPUS",
                status: "published",
                startsAt: "2027-03-02T10:00:00+05:30",
                endsAt: "2027-03-02T14:00:00+05:30",
            }),
            makeEvent({
                id: "stage-view-pass",
                title: "Attended Summit Pass",
                scope: "PAN_INDIA",
                status: "completed",
                isRegistered: true,
                registrationStatus: "registered",
                startsAt: "2026-11-21T10:00:00+05:30",
                endsAt: "2026-11-21T18:00:00+05:30",
            }),
            makeEvent({
                id: "stage-pending",
                title: "Waitlisted AI Jam",
                scope: "CAMPUS",
                status: "published",
                isPending: true,
                registrationStatus: "pending",
                startsAt: "2027-03-05T10:00:00+05:30",
                endsAt: "2027-03-05T18:00:00+05:30",
            }),
            makeEvent({
                id: "stage-rejected",
                title: "Second Chance Hack",
                scope: "CAMPUS",
                status: "published",
                registrationStatus: "rejected",
                startsAt: "2027-03-06T10:00:00+05:30",
                endsAt: "2027-03-06T18:00:00+05:30",
            }),
            makeEvent({
                id: "stage-completed",
                title: "Past Campus Demo Day",
                scope: "CAMPUS",
                status: "completed",
                startsAt: "2026-11-18T10:00:00+05:30",
                endsAt: "2026-11-18T18:00:00+05:30",
            }),
            makeEvent({
                id: "stage-reg-closed",
                title: "Closed Finals Entry",
                scope: "PAN_INDIA",
                status: "published",
                isRegistrationClosed: true,
                startsAt: "2027-03-08T10:00:00+05:30",
                endsAt: "2027-03-08T18:00:00+05:30",
            }),
            makeEvent({
                id: "stage-opens-soon",
                title: "Pre-Registration Preview",
                scope: "CAMPUS",
                status: "published",
                isRegistrationUpcoming: true,
                startsAt: "2027-03-10T10:00:00+05:30",
                endsAt: "2027-03-10T18:00:00+05:30",
            }),
        ];

        const html = renderHub(stageEvents);

        // PixelButton canvas + neo-brutalist signature
        assert.ok(html.includes("<canvas"));
        assert.ok(html.includes("orbix-pixel-button"));

        // Varied palette colors & animations across every status
        assert.ok(html.includes('data-pixel-color="orange" data-pixel-animation="sparkle"'), "Register uses orange sparkle PixelButton");
        assert.ok(html.includes(">Register<"));

        assert.ok(html.includes('data-pixel-color="blue" data-pixel-animation="aurora"'), "Enroll Now uses blue aurora PixelButton");
        assert.ok(html.includes(">Enroll Now<"));

        assert.ok(html.includes('data-pixel-color="lime" data-pixel-animation="sparkle"'), "View Pass uses lime sparkle PixelButton");
        assert.ok(html.includes(">View Pass<"));

        assert.ok(html.includes('data-pixel-color="yellow" data-pixel-animation="wave"'), "Under Review uses yellow wave PixelButton");
        assert.ok(html.includes(">Under Review<"));

        assert.ok(html.includes('data-pixel-color="pink" data-pixel-animation="gather"'), "Re-Apply uses pink gather PixelButton");
        assert.ok(html.includes(">Re-Apply<"));

        assert.ok(html.includes('data-pixel-color="purple" data-pixel-animation="orbit"'), "Completed uses purple orbit PixelButton");
        assert.ok(html.includes(">Completed<"));

        assert.ok(html.includes('data-pixel-color="cyan" data-pixel-animation="aurora"'), "Opens Soon uses cyan aurora PixelButton");
        assert.ok(html.includes(">Opens Soon<"));

        const closedHtml = renderHub([
            makeEvent({
                id: "stage-reg-closed-solo",
                title: "Closed Finals Entry",
                scope: "PAN_INDIA",
                status: "published",
                isRegistrationClosed: true,
                startsAt: "2027-03-08T10:00:00+05:30",
                endsAt: "2027-03-08T18:00:00+05:30",
            }),
        ]);
        assert.ok(closedHtml.includes('data-pixel-color="red" data-pixel-animation="matrix"'), "Reg Closed uses red matrix PixelButton");
        assert.ok(closedHtml.includes(">Reg Closed<"));
    });
});


test("EventCard renders independently of the event hub", () => {
    const event = makeEvent({
        id: "reusable-card",
        title: "Standalone Event",
        scope: "PAN_INDIA",
        status: "published",
        startsAt: "2099-03-01T10:00:00+05:30",
        endsAt: "2099-03-01T18:00:00+05:30",
        registrationsCount: 12,
        registrationUrl: "https://example.com/register",
    });
    const html = renderToStaticMarkup(createElement(
        ToastProvider, null,
        createElement(MemoryRouter, null, createElement(EventCard, {
            event,
            staticEngagement: true,
        }))
    ));
    assert.ok(html.includes("Standalone Event"));
    assert.ok(html.includes("12 registered"));
    assert.ok(html.includes('id="IN-AN"'));
    assert.ok(html.includes(">Register<"));
    assert.ok(html.includes('href="https://example.com/register"'));
    assert.ok(!html.includes("College &amp; National Events Hub"));

    const source = readFileSync(new URL("./CollegeEventsPureView.tsx", import.meta.url), "utf8");
    assert.ok(source.includes("<EventCard"));
    assert.ok(!source.includes("Pinned Action Footer"));
    assert.ok(!source.includes("Compact Logistics Box"));
});

test("shared EventCard preserves organizer workflow and metrics, including draft and cancelled events", () => {
    for (const status of ["draft", "cancelled", "completed"] as const) {
        const event = {
            ...makeEvent({ id: "organizer-event", title: "Organizer Event", status }),
            registrationsCount: 30, attendeesCount: 24, rejectedCount: 4, isOptimistic: true,
        };
        const adapted = adaptClubEvent(event, { name: "Example Club", slug: "example-club" });
        const html = renderToStaticMarkup(createElement(
            ToastProvider, null, createElement(MemoryRouter, null, createElement(EventCard, {
                event: adapted, staticEngagement: true, organizer: clubEventOrganizerOptions(event),
                onSelectEvent: () => {},
            }))
        ));
        assert.ok(html.includes(status.toUpperCase()));
        assert.ok(html.includes(">Open Event<"));
        assert.ok(html.includes("30 RSVPs"));
        assert.ok(html.includes("24 Attended"));
        assert.ok(html.includes("4 Rejected"));
        assert.ok(html.includes("80% Turnout"));
        assert.ok(html.includes("Syncing..."));
        assert.ok(html.includes("Example Club"));
        assert.ok(html.includes("w-full aspect-[16/10] sm:aspect-[16/9]"));
    }
});
