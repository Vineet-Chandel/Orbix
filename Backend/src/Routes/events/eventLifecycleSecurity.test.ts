import { test, describe, before, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import express from "express";
import cookieParser from "cookie-parser";
import jwt from "jsonwebtoken";
import { pool } from "../../database/client.js";
import redis from "../../redis/client.js";
import { EventNotificationService } from "../../services/events/eventNotificationService.js";

const JWT_SECRET = process.env.JWT_SECRET || "test-jwt-secret-at-least-32-chars-long";
process.env.JWT_SECRET = JWT_SECRET;

const { eventLifecycleRouter } = await import("./eventLifecycleRoutes.js");

const CLUB_A_OWNER_USER_ID = "11111111-1111-4111-8111-111111111111";
const CLUB_A_MEMBER_USER_ID = "11111111-1111-4111-8111-111111111112";
const CLUB_B_OWNER_USER_ID = "22222222-2222-4222-8222-222222222222";
const JUDGE_USER_ID = "33333333-3333-4333-8333-333333333333";
const RANDOM_PERSONAL_USER_ID = "44444444-4444-4444-8444-444444444444";

const CLUB_A_ID = "aaaa1111-1111-4111-8111-111111111111";
const CLUB_B_ID = "bbbb2222-2222-4222-8222-222222222222";
const EVENT_A_ID = "eeee1111-1111-4111-8111-111111111111";
const EVENT_B_ID = "eeee2222-2222-4222-8222-222222222222";
const STAGE_A1_ID = "55551111-1111-4111-8111-111111111111";
const STAGE_A2_ID = "55552222-2222-4222-8222-222222222222";
const STAGE_B1_ID = "55553333-3333-4333-8333-333333333333";
const SUB_A1_ID = "66661111-1111-4111-8111-111111111111";
const SUB_A2_ID = "66662222-2222-4222-8222-222222222222";
const REG_A1_ID = "77771111-1111-4111-8111-111111111111";
const REG_B1_ID = "77772222-2222-4222-8222-222222222222";
const CRITERION_A1_ID = "88881111-1111-4111-8111-111111111111";

function signToken(sub: string, accountType: "personal" | "club", username: string): string {
    return jwt.sign(
        { sub, gmail: `${username}@orbix.test`, username, accountType },
        JWT_SECRET,
        { expiresIn: "1h", issuer: "orbix", audience: "orbix-users" }
    );
}

describe("SEC-03 & SEC-04 Event Lifecycle & Judge Evaluation Security", () => {
    const originalPoolQuery = pool.query.bind(pool);
    const originalPoolConnect = pool.connect.bind(pool);
    const originalRedisGet = redis.get.bind(redis);
    const originalDispatchEventEmail = EventNotificationService.dispatchEventEmail;

    let server: http.Server;
    let baseUrl = "";
    let txEvents: string[] = [];
    let evaluationWrites: Array<{ stageId: string; submissionId: string; judgeId: string }> = [];
    let submissionStatusUpdates: Array<{ submissionId: string; stageId: string; eventId: string }> = [];
    let advancementInserts: Array<{ eventId: string; registrationId: string }> = [];
    let dispatchedEmails: any[] = [];
    let stageBatchInserts: Array<{ eventId: string; clubId: string }> = [];

    const users = new Map<string, { id: string; username: string; email: string; accountType: "personal" | "club" }>([
        [CLUB_A_OWNER_USER_ID, { id: CLUB_A_OWNER_USER_ID, username: "club-a", email: "cluba@club.orbix", accountType: "club" }],
        [CLUB_A_MEMBER_USER_ID, { id: CLUB_A_MEMBER_USER_ID, username: "club-a-member", email: "member@club.orbix", accountType: "club" }],
        [CLUB_B_OWNER_USER_ID, { id: CLUB_B_OWNER_USER_ID, username: "club-b", email: "clubb@club.orbix", accountType: "club" }],
        [JUDGE_USER_ID, { id: JUDGE_USER_ID, username: "judge1", email: "judge1@example.com", accountType: "personal" }],
        [RANDOM_PERSONAL_USER_ID, { id: RANDOM_PERSONAL_USER_ID, username: "random1", email: "random1@example.com", accountType: "personal" }],
    ]);

    const events = new Map<string, { eventId: string; clubId: string; eventTitle: string; clubOwnerId: string; clubName: string; startsAt: string; endsAt: string }>([
        [EVENT_A_ID, { eventId: EVENT_A_ID, clubId: CLUB_A_ID, eventTitle: "Hackathon A", clubOwnerId: CLUB_A_OWNER_USER_ID, clubName: "Club A", startsAt: "2026-01-01T00:00:00Z", endsAt: "2027-01-01T00:00:00Z" }],
        [EVENT_B_ID, { eventId: EVENT_B_ID, clubId: CLUB_B_ID, eventTitle: "Hackathon B", clubOwnerId: CLUB_B_OWNER_USER_ID, clubName: "Club B", startsAt: "2026-01-01T00:00:00Z", endsAt: "2027-01-01T00:00:00Z" }],
    ]);

    const stages = new Map<string, { id: string; eventId: string; clubId: string; name: string; status: string }>([
        [STAGE_A1_ID, { id: STAGE_A1_ID, eventId: EVENT_A_ID, clubId: CLUB_A_ID, name: "Round 1", status: "evaluating" }],
        [STAGE_A2_ID, { id: STAGE_A2_ID, eventId: EVENT_A_ID, clubId: CLUB_A_ID, name: "Finals", status: "active" }],
        [STAGE_B1_ID, { id: STAGE_B1_ID, eventId: EVENT_B_ID, clubId: CLUB_B_ID, name: "Club B Round 1", status: "evaluating" }],
    ]);

    const submissions = new Map<string, { id: string; stageId: string; eventId: string; status: string }>([
        [SUB_A1_ID, { id: SUB_A1_ID, stageId: STAGE_A1_ID, eventId: EVENT_A_ID, status: "submitted" }],
        [SUB_A2_ID, { id: SUB_A2_ID, stageId: STAGE_A2_ID, eventId: EVENT_A_ID, status: "submitted" }],
    ]);

    const registrations = new Map<string, { id: string; eventId: string; applicantName: string; applicantEmail: string; userId: string }>([
        [REG_A1_ID, { id: REG_A1_ID, eventId: EVENT_A_ID, applicantName: "Alice", applicantEmail: "alice@example.com", userId: RANDOM_PERSONAL_USER_ID }],
        [REG_B1_ID, { id: REG_B1_ID, eventId: EVENT_B_ID, applicantName: "Bob", applicantEmail: "bob@example.com", userId: RANDOM_PERSONAL_USER_ID }],
    ]);

    before(async () => {
        const app = express();
        app.use(cookieParser());
        app.use(express.json());
        app.use("/api", eventLifecycleRouter);

        await new Promise<void>((resolve) => {
            server = app.listen(0, "127.0.0.1", () => {
                const addr = server.address();
                if (addr && typeof addr === "object") {
                    baseUrl = `http://127.0.0.1:${addr.port}`;
                }
                resolve();
            });
        });
    });

    function runMockQuery(sql: string, values: any[] = []) {
        if (sql === "BEGIN;" || sql === "COMMIT;" || sql === "ROLLBACK;") {
            txEvents.push(sql);
            return { rows: [], rowCount: 0 };
        }

        if (sql.includes("FROM users") && sql.includes("WHERE id = $1::uuid")) {
            const u = users.get(String(values[0]));
            return {
                rows: u
                    ? [{ id: u.id, firstName: u.username, middleName: null, lastName: "", gmail: u.email, username: u.username, termsAccepted: true, accountType: u.accountType }]
                    : [],
                rowCount: u ? 1 : 0,
            };
        }

        if (sql.includes("FROM club_events e") && sql.includes("JOIN verified_clubs vc")) {
            const ev = events.get(String(values[0]));
            return {
                rows: ev ? [{ ...ev, title: ev.eventTitle, club_name: ev.clubName }] : [],
                rowCount: ev ? 1 : 0,
            };
        }

        if (sql.includes("SELECT starts_at, ends_at FROM club_events WHERE id = $1")) {
            const ev = events.get(String(values[0]));
            return { rows: ev ? [{ starts_at: ev.startsAt, ends_at: ev.endsAt }] : [], rowCount: ev ? 1 : 0 };
        }

        if (sql.includes("FROM club_event_stages") && sql.includes("WHERE id = $1::uuid AND event_id = $2::uuid")) {
            const st = stages.get(String(values[0]));
            if (st && st.eventId === String(values[1])) {
                return { rows: [{ id: st.id, eventId: st.eventId, clubId: st.clubId, status: st.status }], rowCount: 1 };
            }
            return { rows: [], rowCount: 0 };
        }

        if (sql.includes("FROM public.verified_clubs WHERE id = $1")) {
            const cid = String(values[0]);
            if (cid === CLUB_A_ID) return { rows: [{ id: CLUB_A_ID, name: "Club A", slug: "club-a", auth_user_id: CLUB_A_OWNER_USER_ID, is_active: true }], rowCount: 1 };
            if (cid === CLUB_B_ID) return { rows: [{ id: CLUB_B_ID, name: "Club B", slug: "club-b", auth_user_id: CLUB_B_OWNER_USER_ID, is_active: true }], rowCount: 1 };
            return { rows: [], rowCount: 0 };
        }

        if (sql.includes("FROM public.club_memberships WHERE club_id = $1 AND user_id = $2")) {
            if (String(values[0]) === CLUB_A_ID && String(values[1]) === CLUB_A_MEMBER_USER_ID) {
                return { rows: [{ id: "mem-1", club_role: "member", access_role: "member", title: "Member", status: "active" }], rowCount: 1 };
            }
            return { rows: [], rowCount: 0 };
        }

        if (sql.includes("FROM public.club_teams WHERE club_id = $1")) {
            return { rows: [], rowCount: 0 };
        }

        if (sql.includes("FROM club_event_judges") && sql.includes("user_id = $2::uuid")) {
            // requireEventOrganizerOrAssignedJudge
            if (String(values[0]) === EVENT_A_ID && String(values[1]) === JUDGE_USER_ID && String(values[2]) === STAGE_A1_ID) {
                return { rows: [{ id: "judge-row-1" }], rowCount: 1 };
            }
            return { rows: [], rowCount: 0 };
        }

        if (sql.includes("FROM club_event_judges") && sql.includes("user_id = $1::uuid")) {
            // submitEvaluation judge check
            if (String(values[0]) === JUDGE_USER_ID && String(values[1]) === EVENT_A_ID && String(values[2]) === STAGE_A1_ID) {
                return { rows: [{ id: "judge-row-1", role: "judge" }], rowCount: 1 };
            }
            return { rows: [], rowCount: 0 };
        }

        if (sql.includes("FROM club_event_stages s") && sql.includes("WHERE s.event_id = $1")) {
            if (sql.includes("scheduled") || sql.includes("active")) return { rows: [], rowCount: 0 };
            return {
                rows: Array.from(stages.values()).filter((s) => s.eventId === String(values[0])),
                rowCount: 1,
            };
        }

        if (sql.includes("INSERT INTO club_event_stages")) {
            stageBatchInserts.push({ eventId: String(values[0]), clubId: String(values[1]) });
            return { rows: [{ id: STAGE_A1_ID, event_id: values[0], club_id: values[1], name: values[2] }], rowCount: 1 };
        }

        if (sql.includes("FROM club_event_stage_submissions sub") && sql.includes("FOR UPDATE OF sub")) {
            const sub = submissions.get(String(values[0]));
            if (!sub) return { rows: [], rowCount: 0 };
            const st = stages.get(sub.stageId)!;
            return {
                rows: [
                    {
                        submission_id: sub.id,
                        submission_stage_id: sub.stageId,
                        submission_event_id: sub.eventId,
                        stage_id: st.id,
                        stage_event_id: st.eventId,
                        stage_status: st.status,
                    },
                ],
                rowCount: 1,
            };
        }

        if (sql.includes("FROM club_event_stage_submissions sub") && sql.includes("WHERE sub.stage_id = $1 AND sub.event_id = $2")) {
            const isRestricted = !sql.includes("r.applicant_email");
            const baseRow: any = {
                id: SUB_A1_ID,
                stage_id: STAGE_A1_ID,
                event_id: EVENT_A_ID,
                registration_id: REG_A1_ID,
                team_id: null,
                user_id: RANDOM_PERSONAL_USER_ID,
                title: "Orbix AI Project",
                description: "Summary",
                github_url: "https://github.com/alice/repo",
                live_url: "https://demo.example.com",
                video_url: null,
                status: "submitted",
                version: 1,
                receipt_code: "SUB-1234",
                submitted_at: new Date().toISOString(),
                updated_at: new Date().toISOString(),
                applicant_name: "Alice",
                institution_name: "MIT",
                team_name: null,
                username: "alice",
                evaluation_count: 0,
                average_score: null,
            };
            if (!isRestricted) {
                baseRow.applicant_email = "alice@example.com";
                baseRow.phone_number = "+919999999999";
                baseRow.answers = { q1: "Secret applicant answer" };
                baseRow.assets = [{ id: "asset-1", originalFilename: "pitch.pdf" }];
            }
            return { rows: [baseRow], rowCount: 1 };
        }

        if (sql.includes("FROM club_event_judging_criteria")) {
            return {
                rows: [{ id: CRITERION_A1_ID, title: "Innovation", max_score: 10, weight_percent: 100 }],
                rowCount: 1,
            };
        }

        if (sql.includes("FROM club_event_judges j") && sql.includes("WHERE j.stage_id = $1::uuid")) {
            const includeContact = sql.includes("j.email");
            const row: any = {
                id: "judge-row-1",
                event_id: EVENT_A_ID,
                stage_id: STAGE_A1_ID,
                user_id: JUDGE_USER_ID,
                name: "Judge One",
                role: "judge",
                created_at: new Date().toISOString(),
                username: "judge1",
                user_name: "Judge One",
            };
            if (includeContact) {
                row.email = "judge1@example.com";
                row.user_email = "judge1@example.com";
            }
            return { rows: [row], rowCount: 1 };
        }

        if (sql.includes("FROM club_event_stage_advancements a")) {
            const includeSensitive = sql.includes("a.notes");
            const row: any = {
                id: "adv-1",
                event_id: EVENT_A_ID,
                from_stage_id: STAGE_A1_ID,
                to_stage_id: STAGE_A2_ID,
                registration_id: REG_A1_ID,
                team_id: null,
                status: "shortlisted",
                rank: 1,
                award_title: "Finalist",
                created_at: new Date().toISOString(),
                applicant_name: "Alice",
                institution_name: "MIT",
                team_name: null,
            };
            if (includeSensitive) {
                row.notes = "Private organizer note";
                row.applicant_email = "alice@example.com";
            }
            return { rows: [row], rowCount: 1 };
        }

        if (sql.includes("INSERT INTO club_event_evaluations")) {
            evaluationWrites.push({
                stageId: String(values[0]),
                submissionId: String(values[1]),
                judgeId: String(values[2]),
            });
            return {
                rows: [{ id: "eval-1", stage_id: values[0], submission_id: values[1], judge_id: values[2], total_score: values[4], weighted_score: values[5] }],
                rowCount: 1,
            };
        }

        if (sql.includes("UPDATE club_event_stage_submissions") && sql.includes("SET status = 'evaluated'")) {
            submissionStatusUpdates.push({
                submissionId: String(values[0]),
                stageId: String(values[1]),
                eventId: String(values[2]),
            });
            return { rows: [{ id: values[0] }], rowCount: 1 };
        }

        if (sql.includes("SELECT id, name FROM club_event_stages WHERE event_id = $1::uuid AND id IN")) {
            return {
                rows: [
                    { id: STAGE_A1_ID, name: "Round 1" },
                    { id: STAGE_A2_ID, name: "Finals" },
                ],
                rowCount: 2,
            };
        }

        if (sql.includes("FROM club_event_registrations") && sql.includes("WHERE id = $1::uuid AND event_id = $2::uuid")) {
            const reg = registrations.get(String(values[0]));
            if (reg && reg.eventId === String(values[1])) {
                return {
                    rows: [{ id: reg.id, team_id: null, applicant_name: reg.applicantName, applicant_email: reg.applicantEmail, user_id: reg.userId }],
                    rowCount: 1,
                };
            }
            return { rows: [], rowCount: 0 };
        }

        if (sql.includes("INSERT INTO club_event_stage_advancements")) {
            advancementInserts.push({ eventId: String(values[0]), registrationId: String(values[3]) });
            return { rows: [{ id: "adv-new", event_id: values[0], registration_id: values[3] }], rowCount: 1 };
        }

        return { rows: [], rowCount: 0 };
    }

    beforeEach(() => {
        txEvents = [];
        evaluationWrites = [];
        submissionStatusUpdates = [];
        advancementInserts = [];
        dispatchedEmails = [];
        stageBatchInserts = [];

        redis.disconnect();
        (redis as any).status = "close";
        (redis as any).get = async () => null;

        EventNotificationService.dispatchEventEmail = async (payload: any) => {
            dispatchedEmails.push(payload);
            return { success: true };
        };

        (pool as any).query = async (sql: string, values: any[] = []) => runMockQuery(sql, values);
        (pool as any).connect = async () => ({
            query: async (sql: string, values: any[] = []) => runMockQuery(sql, values),
            release: () => {},
        });
    });

    after(async () => {
        (pool as any).query = originalPoolQuery;
        (pool as any).connect = originalPoolConnect;
        (redis as any).get = originalRedisGet;
        EventNotificationService.dispatchEventEmail = originalDispatchEventEmail;
        await new Promise<void>((resolve) => server.close(() => resolve()));
        redis.disconnect();
        await pool.end();
    });

    test("SEC-03: rejects cross-club access across all club event lifecycle endpoints", async () => {
        const clubBToken = signToken(CLUB_B_OWNER_USER_ID, "club", "club-b");
        const personalToken = signToken(RANDOM_PERSONAL_USER_ID, "personal", "random1");

        const clubRequests: Array<{ method: string; path: string; body?: any }> = [
            { method: "GET", path: `/api/club/events/${EVENT_A_ID}/stages` },
            { method: "POST", path: `/api/club/events/${EVENT_A_ID}/stages/batch`, body: { stages: [] } },
            { method: "PATCH", path: `/api/club/events/${EVENT_A_ID}/stages/${STAGE_A1_ID}`, body: { name: "Hacked" } },
            { method: "DELETE", path: `/api/club/events/${EVENT_A_ID}/stages/${STAGE_A1_ID}` },
            { method: "POST", path: `/api/club/events/${EVENT_A_ID}/stages/reorder`, body: { stageOrders: [] } },
            { method: "POST", path: `/api/club/events/${EVENT_A_ID}/stages/${STAGE_A1_ID}/override`, body: { action: "close" } },
            { method: "GET", path: `/api/club/events/${EVENT_A_ID}/stages/${STAGE_A1_ID}/form` },
            { method: "PUT", path: `/api/club/events/${EVENT_A_ID}/stages/${STAGE_A1_ID}/form`, body: { title: "Form", fields: [] } },
            { method: "GET", path: `/api/club/events/${EVENT_A_ID}/stages/${STAGE_A1_ID}/submissions` },
            { method: "GET", path: `/api/club/events/${EVENT_A_ID}/stages/${STAGE_A1_ID}/criteria` },
            { method: "PUT", path: `/api/club/events/${EVENT_A_ID}/stages/${STAGE_A1_ID}/criteria`, body: { criteria: [] } },
            { method: "GET", path: `/api/club/events/${EVENT_A_ID}/stages/${STAGE_A1_ID}/judges` },
            { method: "POST", path: `/api/club/events/${EVENT_A_ID}/stages/${STAGE_A1_ID}/judges`, body: { judges: [] } },
            { method: "POST", path: `/api/club/events/${EVENT_A_ID}/stages/${STAGE_A1_ID}/shortlist`, body: { toStageId: STAGE_A2_ID, advancements: [] } },
            { method: "GET", path: `/api/club/events/${EVENT_A_ID}/stages/${STAGE_A1_ID}/advancements` },
        ];

        for (const reqSpec of clubRequests) {
            const res = await fetch(`${baseUrl}${reqSpec.path}`, {
                method: reqSpec.method,
                headers: {
                    Authorization: `Bearer ${clubBToken}`,
                    ...(reqSpec.body ? { "Content-Type": "application/json" } : {}),
                },
                ...(reqSpec.body ? { body: JSON.stringify(reqSpec.body) } : {}),
            });
            assert.equal(res.status, 403, `Cross-club ${reqSpec.method} ${reqSpec.path} must return 403`);
        }

        // Standard personal user (not an assigned judge) cannot read criteria or advancements
        const criteriaRes = await fetch(`${baseUrl}/api/club/events/${EVENT_A_ID}/stages/${STAGE_A1_ID}/criteria`, {
            headers: { Authorization: `Bearer ${personalToken}` },
        });
        assert.equal(criteriaRes.status, 403);

        const advRes = await fetch(`${baseUrl}/api/club/events/${EVENT_A_ID}/stages/${STAGE_A1_ID}/advancements`, {
            headers: { Authorization: `Bearer ${personalToken}` },
        });
        assert.equal(advRes.status, 403);

        // Assigned personal judge CAN read rubric criteria for their assigned stage
        const judgeToken = signToken(JUDGE_USER_ID, "personal", "judge1");
        const judgeCriteriaRes = await fetch(`${baseUrl}/api/club/events/${EVENT_A_ID}/stages/${STAGE_A1_ID}/criteria`, {
            headers: { Authorization: `Bearer ${judgeToken}` },
        });
        assert.equal(judgeCriteriaRes.status, 200);
    });

    test("SEC-03: enforces role capabilities and projects sensitive fields only for organizer leadership", async () => {
        const memberToken = signToken(CLUB_A_MEMBER_USER_ID, "club", "club-a-member");
        const ownerToken = signToken(CLUB_A_OWNER_USER_ID, "club", "club-a");

        // Non-lead member cannot perform organizer mutations
        const mutateRes = await fetch(`${baseUrl}/api/club/events/${EVENT_A_ID}/stages/${STAGE_A1_ID}/shortlist`, {
            method: "POST",
            headers: { "Content-Type": "application/json", Authorization: `Bearer ${memberToken}` },
            body: JSON.stringify({ toStageId: STAGE_A2_ID, advancements: [{ registrationId: REG_A1_ID }] }),
        });
        assert.equal(mutateRes.status, 403);

        // Non-lead member reads submissions without applicant_email, phone_number, answers, or assets
        const memberSubsRes = await fetch(`${baseUrl}/api/club/events/${EVENT_A_ID}/stages/${STAGE_A1_ID}/submissions`, {
            headers: { Authorization: `Bearer ${memberToken}` },
        });
        assert.equal(memberSubsRes.status, 200);
        const memberSubsBody: any = await memberSubsRes.json();
        const restrictedSub = memberSubsBody.submissions[0];
        assert.equal(restrictedSub.title, "Orbix AI Project");
        assert.equal(restrictedSub.applicant_name, "Alice");
        assert.equal(restrictedSub.applicant_email, undefined);
        assert.equal(restrictedSub.phone_number, undefined);
        assert.equal(restrictedSub.answers, undefined);
        assert.equal(restrictedSub.assets, undefined);

        // Non-lead member reads judges & advancements without email or internal notes
        const memberJudgesRes = await fetch(`${baseUrl}/api/club/events/${EVENT_A_ID}/stages/${STAGE_A1_ID}/judges`, {
            headers: { Authorization: `Bearer ${memberToken}` },
        });
        assert.equal(memberJudgesRes.status, 200);
        const memberJudgesBody: any = await memberJudgesRes.json();
        assert.equal(memberJudgesBody.judges[0].email, undefined);
        assert.equal(memberJudgesBody.judges[0].user_email, undefined);

        const memberAdvRes = await fetch(`${baseUrl}/api/club/events/${EVENT_A_ID}/stages/${STAGE_A1_ID}/advancements`, {
            headers: { Authorization: `Bearer ${memberToken}` },
        });
        assert.equal(memberAdvRes.status, 200);
        const memberAdvBody: any = await memberAdvRes.json();
        assert.equal(memberAdvBody.advancements[0].applicant_email, undefined);
        assert.equal(memberAdvBody.advancements[0].notes, undefined);

        // Club owner receives full organizer fields and batch stage creation resolves authoritative clubId
        const ownerSubsRes = await fetch(`${baseUrl}/api/club/events/${EVENT_A_ID}/stages/${STAGE_A1_ID}/submissions`, {
            headers: { Authorization: `Bearer ${ownerToken}` },
        });
        assert.equal(ownerSubsRes.status, 200);
        const ownerSubsBody: any = await ownerSubsRes.json();
        assert.equal(ownerSubsBody.submissions[0].applicant_email, "alice@example.com");
        assert.equal(ownerSubsBody.submissions[0].phone_number, "+919999999999");
        assert.deepEqual(ownerSubsBody.submissions[0].answers, { q1: "Secret applicant answer" });
        assert.equal(ownerSubsBody.submissions[0].assets.length, 1);

        const batchRes = await fetch(`${baseUrl}/api/club/events/${EVENT_A_ID}/stages/batch`, {
            method: "POST",
            headers: { "Content-Type": "application/json", Authorization: `Bearer ${ownerToken}` },
            body: JSON.stringify({
                stages: [{ name: "Round 1", startsAt: "2026-06-01T00:00:00Z", endsAt: "2026-06-10T00:00:00Z" }],
            }),
        });
        assert.equal(batchRes.status, 200);
        assert.equal(stageBatchInserts[0]?.clubId, CLUB_A_ID);

        // Cross-event stageId IDOR and cross-event registrationId shortlist IDOR are rejected
        const crossStageRes = await fetch(`${baseUrl}/api/club/events/${EVENT_A_ID}/stages/${STAGE_B1_ID}/submissions`, {
            headers: { Authorization: `Bearer ${ownerToken}` },
        });
        assert.equal(crossStageRes.status, 404);

        const crossShortlistRes = await fetch(`${baseUrl}/api/club/events/${EVENT_A_ID}/stages/${STAGE_A1_ID}/shortlist`, {
            method: "POST",
            headers: { "Content-Type": "application/json", Authorization: `Bearer ${ownerToken}` },
            body: JSON.stringify({ toStageId: STAGE_A2_ID, advancements: [{ registrationId: REG_B1_ID }] }),
        });
        assert.equal(crossShortlistRes.status, 400);
        assert.equal(advancementInserts.length, 0);
        assert.equal(dispatchedEmails.length, 0);
    });

    test("SEC-04: enforces assigned judge and matching submission-stage relation inside a transaction", async () => {
        const unassignedToken = signToken(RANDOM_PERSONAL_USER_ID, "personal", "random1");
        const clubOwnerToken = signToken(CLUB_A_OWNER_USER_ID, "club", "club-a");
        const judgeToken = signToken(JUDGE_USER_ID, "personal", "judge1");

        // 1. Unassigned user cannot evaluate
        const unassignedRes = await fetch(`${baseUrl}/api/judging/stages/${STAGE_A1_ID}/submissions/${SUB_A1_ID}/evaluate`, {
            method: "POST",
            headers: { "Content-Type": "application/json", Authorization: `Bearer ${unassignedToken}` },
            body: JSON.stringify({ scores: { [CRITERION_A1_ID]: 8 } }),
        });
        assert.equal(unassignedRes.status, 403);
        assert.equal(evaluationWrites.length, 0);
        assert.equal(submissionStatusUpdates.length, 0);
        assert.ok(txEvents.includes("ROLLBACK;"));

        // 2. Club account not in club_event_judges cannot evaluate
        const clubEvalRes = await fetch(`${baseUrl}/api/judging/stages/${STAGE_A1_ID}/submissions/${SUB_A1_ID}/evaluate`, {
            method: "POST",
            headers: { "Content-Type": "application/json", Authorization: `Bearer ${clubOwnerToken}` },
            body: JSON.stringify({ scores: { [CRITERION_A1_ID]: 8 } }),
        });
        assert.equal(clubEvalRes.status, 403);
        assert.equal(evaluationWrites.length, 0);

        // 3. Assigned judge for Stage A1 cannot evaluate a submission belonging to Stage A2
        txEvents = [];
        const mismatchRes = await fetch(`${baseUrl}/api/judging/stages/${STAGE_A1_ID}/submissions/${SUB_A2_ID}/evaluate`, {
            method: "POST",
            headers: { "Content-Type": "application/json", Authorization: `Bearer ${judgeToken}` },
            body: JSON.stringify({ scores: { [CRITERION_A1_ID]: 9 } }),
        });
        assert.equal(mismatchRes.status, 409);
        assert.equal(evaluationWrites.length, 0);
        assert.equal(submissionStatusUpdates.length, 0);
        assert.ok(txEvents.includes("ROLLBACK;"));

        // 4. Out-of-range score rejected and rolled back
        txEvents = [];
        const badScoreRes = await fetch(`${baseUrl}/api/judging/stages/${STAGE_A1_ID}/submissions/${SUB_A1_ID}/evaluate`, {
            method: "POST",
            headers: { "Content-Type": "application/json", Authorization: `Bearer ${judgeToken}` },
            body: JSON.stringify({ scores: { [CRITERION_A1_ID]: 50 } }),
        });
        assert.equal(badScoreRes.status, 400);
        assert.equal(evaluationWrites.length, 0);
        assert.ok(txEvents.includes("ROLLBACK;"));

        // 5. Assigned judge evaluating matching stage submission commits atomically
        txEvents = [];
        const okRes = await fetch(`${baseUrl}/api/judging/stages/${STAGE_A1_ID}/submissions/${SUB_A1_ID}/evaluate`, {
            method: "POST",
            headers: { "Content-Type": "application/json", Authorization: `Bearer ${judgeToken}` },
            body: JSON.stringify({ scores: { [CRITERION_A1_ID]: 9 }, feedback: "Solid build" }),
        });
        assert.equal(okRes.status, 200);
        assert.deepEqual(txEvents, ["BEGIN;", "COMMIT;"]);
        assert.equal(evaluationWrites.length, 1);
        assert.deepEqual(submissionStatusUpdates, [
            { submissionId: SUB_A1_ID, stageId: STAGE_A1_ID, eventId: EVENT_A_ID },
        ]);
    });
});
