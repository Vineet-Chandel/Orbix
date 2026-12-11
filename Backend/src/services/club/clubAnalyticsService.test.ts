import test, { describe, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import { pool } from "../../database/client.js";
import redis from "../../redis/client.js";
import { ClubTeamService } from "./clubTeamService.js";
import {
    ClubAnalyticsService,
    computeActiveRegistrations,
    computeConfirmedParticipants,
    computeCapacityOccupiedSeats,
    computeAttendanceRate,
    computeCapacityUtilization,
    computeFormCompletionRate,
    computePeriodChangePct,
    resolveEffectiveCapacity,
    splitAttendanceOutcome,
    isEventEnded,
} from "./clubAnalyticsService.js";

const originalPoolQuery = pool.query;
const originalResolvePerms = ClubTeamService.resolveUserClubPermissions;

const CLUB_A_ID = "11111111-1111-4111-8111-111111111111";
const CLUB_B_ID = "22222222-2222-4222-8222-222222222222";
const EVENT_B_ID = "33333333-3333-4333-8333-333333333333";
const USER_A_ID = "44444444-4444-4444-8444-444444444444";

describe("ClubAnalyticsService pure calculation rules (Phase 4)", () => {
    test("active registrations exclude cancelled, rejected, and blocked statuses", () => {
        const counts = {
            pending: 4,
            registered: 12,
            attended: 8,
            waitlisted: 3,
            cancelled: 5,
            rejected: 2,
            blocked: 1,
        };
        assert.equal(computeActiveRegistrations(counts), 27);
        assert.equal(computeConfirmedParticipants(counts), 20);
    });

    test("attendance rate uses confirmed participants as denominator and never divides by zero", () => {
        assert.equal(computeAttendanceRate(0, 0), null);
        assert.equal(computeAttendanceRate(5, 0), null);
        assert.equal(computeAttendanceRate(15, 20), 75);
        assert.equal(computeAttendanceRate(2, 3), 66.7);
        // Caps safely at 100 even if corrupted inputs are passed
        assert.equal(computeAttendanceRate(25, 20), 100);
    });

    test("capacity utilization handles null, zero, defined capacity, and excludes waitlisted registrations", () => {
        assert.equal(computeCapacityUtilization(10, null), null);
        assert.equal(computeCapacityUtilization(10, undefined), null);
        assert.equal(computeCapacityUtilization(10, 0), null);
        assert.equal(computeCapacityUtilization(45, 50), 90);
        assert.equal(resolveEffectiveCapacity(null, { maxResponses: 120 }), 120);
        assert.equal(resolveEffectiveCapacity(80, { maxResponses: 120 }), 80);
        assert.equal(resolveEffectiveCapacity(0, { responses: { maxResponses: 60 } }), 60);
        assert.equal(resolveEffectiveCapacity(null, null), null);

        // Waitlisted, cancelled, rejected, and blocked registrations do not consume event capacity seats
        const occupied = computeCapacityOccupiedSeats({
            pending: 5,
            registered: 30,
            attended: 10,
            waitlisted: 15,
            cancelled: 4,
            rejected: 3,
            blocked: 1,
        });
        assert.equal(occupied, 45);
        assert.equal(computeCapacityUtilization(occupied, 50), 90);
    });

    test("form completion distinguishes completed submissions from unfinished drafts", () => {
        // Zero denominator
        assert.equal(computeFormCompletionRate(0, 0), null);
        // Drafts alone never count as completed submissions
        assert.equal(computeFormCompletionRate(0, 12), 0);
        // 15 completed + 5 drafts = 75%
        assert.equal(computeFormCompletionRate(15, 5), 75);
        // No drafts remaining = 100%
        assert.equal(computeFormCompletionRate(18, 0), 100);
    });

    test("period comparison suppresses percentage change when baseline is zero or insufficient", () => {
        assert.equal(computePeriodChangePct(10, 0), null);
        assert.equal(computePeriodChangePct(0, 0), null);
        assert.equal(computePeriodChangePct(15, 10), 50);
        assert.equal(computePeriodChangePct(5, 10), -50);
    });

    test("attendance reconciliation splits registered-only participants into absent vs pending check-in", () => {
        const now = Date.parse("2026-12-03T12:00:00Z");
        const ended = splitAttendanceOutcome(
            { attended: 12, registered: 8 },
            "completed",
            "2026-12-01T10:00:00Z",
            "2026-12-01T12:00:00Z",
            now
        );
        assert.equal(ended.checkedIn, 12);
        assert.equal(ended.absent, 8);
        assert.equal(ended.pendingCheckin, 0);
        assert.equal(ended.attendanceRate, 60);

        const upcoming = splitAttendanceOutcome(
            { attended: 2, registered: 18 },
            "published",
            "2026-12-10T10:00:00Z",
            "2026-12-10T12:00:00Z",
            now
        );
        assert.equal(upcoming.checkedIn, 2);
        assert.equal(upcoming.absent, 0);
        assert.equal(upcoming.pendingCheckin, 18);
        assert.equal(upcoming.attendanceRate, 10);

        assert.equal(isEventEnded("published", "2026-12-01T10:00:00Z", null, now), true);
        assert.equal(isEventEnded("published", "2026-12-10T10:00:00Z", null, now), false);
    });
});

describe("ClubAnalyticsService authorization and club isolation", () => {
    beforeEach(() => {
        ClubTeamService.resolveUserClubPermissions = originalResolvePerms;
        (pool as any).query = originalPoolQuery;
    });

    after(async () => {
        ClubTeamService.resolveUserClubPermissions = originalResolvePerms;
        (pool as any).query = originalPoolQuery;
        redis.disconnect();
        await pool.end();
    });

    test("dashboard excludes upcoming and cancelled events from completed attendance conversion", async () => {
        ClubTeamService.resolveUserClubPermissions = async () => ({
            clubId: CLUB_A_ID, clubName: "Club A", clubSlug: "club-a", userRole: "owner",
            isOwner: true, isAdmin: true, isTeamLead: false, canManageTeams: true,
            canInviteMembers: true, canManageMembers: true, canTransferOwnership: true, assignedTeamIds: [],
        });
        const past = new Date(Date.now() - 86400000).toISOString();
        const future = new Date(Date.now() + 86400000).toISOString();
        const row = (eventId: string, status: string, startsAt: string, confirmedCount: number, attendeesCount: number) => ({
            eventId, status, startsAt, endsAt: startsAt, title: eventId, timezone: "UTC",
            registrationsCount: confirmedCount, confirmedCount, attendeesCount,
            registeredOnlyCount: confirmedCount - attendeesCount, pendingCount: 0, cancelledCount: 0,
        });
        (pool as any).query = async (sql: string, params: unknown[]) => {
            assert.equal(params[0], CLUB_A_ID);
            if (sql.includes('AS "registeredOnlyCount"')) return { rows: [
                row("past", "published", past, 10, 8),
                row("future", "published", future, 20, 0),
                row("cancelled", "cancelled", past, 10, 0),
            ] };
            return { rows: [] };
        };
        const result = await ClubAnalyticsService.getClubDashboardIntelligence(USER_A_ID, { requestedClubId: CLUB_A_ID });
        assert.equal(result.kpis.averageAttendanceRate, 80);
        assert.equal(result.eventPerformance.find(e => e.eventId === "past")?.isEnded, true);
        assert.equal(result.eventPerformance.find(e => e.eventId === "future")?.attendanceRate, null);
        assert.equal(result.eventPerformance.find(e => e.eventId === "cancelled")?.isEnded, false);
        assert.deepEqual(result.upcomingEvents.map(e => e.eventId), ["future"]);
    });

    test("rejects non-member or regular member without admin/lead permissions", async () => {
        ClubTeamService.resolveUserClubPermissions = async () => ({
            clubId: CLUB_A_ID,
            clubName: "Club A",
            clubSlug: "club-a",
            userRole: "member",
            isOwner: false,
            isAdmin: false,
            isTeamLead: false,
            canManageTeams: false,
            canInviteMembers: false,
            canManageMembers: false,
            canTransferOwnership: false,
            assignedTeamIds: [],
        });

        await assert.rejects(
            () => ClubAnalyticsService.assertAuthorizedClubStaff(USER_A_ID, CLUB_A_ID),
            (err: any) => err?.statusCode === 403
        );
    });

    test("prevents Club A administrator from accessing Club B event analytics", async () => {
        (pool as any).query = async (sql: string) => {
            if (sql.includes("FROM club_events e")) {
                return {
                    rows: [
                        {
                            id: EVENT_B_ID,
                            clubId: CLUB_B_ID,
                            title: "Club B Private Event",
                            status: "published",
                            startsAt: "2026-12-10T10:00:00Z",
                        },
                    ],
                };
            }
            return { rows: [] };
        };

        // Case 1: Caller explicitly passes Club A id while querying Club B's event
        await assert.rejects(
            () => ClubAnalyticsService.assertAuthorizedEvent(USER_A_ID, EVENT_B_ID, CLUB_A_ID),
            (err: any) => err?.statusCode === 403
        );

        // Case 2: Caller omits clubId, but has no admin permissions on Club B
        ClubTeamService.resolveUserClubPermissions = async () => ({
            clubId: CLUB_B_ID,
            clubName: "Club B",
            clubSlug: "club-b",
            userRole: "none",
            isOwner: false,
            isAdmin: false,
            isTeamLead: false,
            canManageTeams: false,
            canInviteMembers: false,
            canManageMembers: false,
            canTransferOwnership: false,
            assignedTeamIds: [],
        });

        await assert.rejects(
            () => ClubAnalyticsService.assertAuthorizedEvent(USER_A_ID, EVENT_B_ID),
            (err: any) => err?.statusCode === 403
        );
    });

    test("allows authorized club owner/admin to access their own club's event", async () => {
        (pool as any).query = async (sql: string) => {
            if (sql.includes("FROM club_events e")) {
                return {
                    rows: [
                        {
                            id: EVENT_B_ID,
                            clubId: CLUB_A_ID,
                            title: "Club A Event",
                            status: "published",
                            startsAt: "2026-12-10T10:00:00Z",
                        },
                    ],
                };
            }
            return { rows: [] };
        };

        ClubTeamService.resolveUserClubPermissions = async () => ({
            clubId: CLUB_A_ID,
            clubName: "Club A",
            clubSlug: "club-a",
            userRole: "owner",
            isOwner: true,
            isAdmin: true,
            isTeamLead: true,
            canManageTeams: true,
            canInviteMembers: true,
            canManageMembers: true,
            canTransferOwnership: true,
            assignedTeamIds: [],
        });

        const result = await ClubAnalyticsService.assertAuthorizedEvent(USER_A_ID, EVENT_B_ID, CLUB_A_ID);
        assert.equal(result.event.clubId, CLUB_A_ID);
        assert.equal(result.perms.isOwner, true);
    });
});
