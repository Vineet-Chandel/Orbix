import test, { after, beforeEach, describe } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import redis from "../../redis/client.js";
import { pool } from "../../database/client.js";
import { CertificateTemplateService } from "./certificateTemplateService.js";
import {
    getCertificateTemplateActivity,
    getCertificateTemplateRankings,
    recordOfficialTemplateView,
} from "./certificateTemplateDiscovery.js";
import { SYSTEM_CERTIFICATE_TEMPLATES } from "./systemCertificateTemplates.js";

const originalPoolQuery = pool.query;
const originalRedisGet = redis.get.bind(redis);
const originalRedisSet = redis.set.bind(redis);
const originalRedisDel = redis.del.bind(redis);

const store = new Map<string, string>();
let dbCalls: string[] = [];

function setupFakeRedis() {
    redis.disconnect();
    (redis as any).status = "ready";
    (redis as any).get = async (key: string) => store.get(key) ?? null;
    (redis as any).set = async (key: string, value: string) => {
        store.set(key, value);
        return "OK";
    };
    (redis as any).del = async (...keys: string[]) => {
        let deleted = 0;
        for (const key of keys) {
            if (store.delete(key)) deleted++;
        }
        return deleted;
    };
}

beforeEach(() => {
    store.clear();
    dbCalls = [];
    setupFakeRedis();
});

after(() => {
    (pool as any).query = originalPoolQuery;
    (redis as any).get = originalRedisGet;
    (redis as any).set = originalRedisSet;
    (redis as any).del = originalRedisDel;
    redis.disconnect();
});

describe("Certificate Studio distributed Redis caching", () => {
    test("system and club templates cache independently in Redis and club mutations invalidate club cache only", async () => {
        const clubTemplateRow = {
            id: "club-tpl-1",
            club_id: "club-1",
            owner_club_name: "Orbix Club",
            creator_name: "Club Lead",
            usage_count: 2,
            is_system: false,
            name: "Club Design",
            category: "event",
            design: { page: { width: 842, height: 595, orientation: "landscape", unit: "pt" }, elements: [] },
            background_asset_url: null,
            background_fit: "cover",
            orientation: "landscape",
            page_width: 842,
            page_height: 595,
            version: 1,
            status: "published",
            thumbnail_url: null,
            created_by: "user-1",
            created_at: "2026-12-01T00:00:00Z",
            updated_at: "2026-12-01T00:00:00Z",
        };

        (pool as any).query = async (sql: string) => {
            dbCalls.push(sql);
            if (sql.includes("FROM certificate_templates\n             WHERE is_system = true")) {
                return {
                    rows: SYSTEM_CERTIFICATE_TEMPLATES.map((t, index) => ({
                        id: `sys-${index}`,
                        name: t.name,
                        category: t.category,
                        orientation: t.orientation,
                        page_width: t.pageWidth,
                        page_height: t.pageHeight,
                        design: t.design,
                    })),
                };
            }
            if (sql.includes("WHERE t.is_system = true AND t.status = 'published'")) {
                return {
                    rows: [
                        {
                            ...clubTemplateRow,
                            id: "sys-1",
                            club_id: null,
                            is_system: true,
                            name: "Official System",
                            owner_club_name: "Orbix Official",
                        },
                    ],
                };
            }
            if (sql.includes("WHERE t.club_id = $1 AND t.status != 'archived'")) {
                return { rows: [clubTemplateRow] };
            }
            if (sql.includes("UPDATE certificate_templates SET status = 'archived'")) {
                return { rows: [{ id: "club-tpl-1" }] };
            }
            return { rows: [] };
        };

        const sys1 = await CertificateTemplateService.getSystemTemplates();
        const sys2 = await CertificateTemplateService.getSystemTemplates();
        assert.equal(sys1.length, 1);
        assert.equal(sys2[0]?.id, "sys-1");

        const sysDbQueriesAfterFirstLoad = dbCalls.filter((q) =>
            q.includes("WHERE t.is_system = true AND t.status = 'published'")
        ).length;
        assert.equal(sysDbQueriesAfterFirstLoad, 1, "Second system templates call must hit Redis");

        const club1 = await CertificateTemplateService.getClubTemplates("club-1");
        const club2 = await CertificateTemplateService.getClubTemplates("club-1");
        assert.equal(club1.length, 1);
        assert.equal(club2[0]?.id, "club-tpl-1");
        assert.equal(
            dbCalls.filter((q) => q.includes("WHERE t.club_id = $1 AND t.status != 'archived'")).length,
            1,
            "Second club templates call must hit Redis"
        );

        await CertificateTemplateService.archiveTemplate("club-tpl-1", "club-1");
        await CertificateTemplateService.getClubTemplates("club-1");
        assert.equal(
            dbCalls.filter((q) => q.includes("WHERE t.club_id = $1 AND t.status != 'archived'")).length,
            2,
            "Archiving club template must invalidate club Redis cache"
        );

        // System templates cache remains intact after club mutation.
        await CertificateTemplateService.getSystemTemplates();
        assert.equal(
            dbCalls.filter((q) => q.includes("WHERE t.is_system = true AND t.status = 'published'")).length,
            1
        );
    });

    test("distributed activity and rankings cache independently in Redis", async () => {
        (pool as any).query = async (sql: string) => {
            dbCalls.push(sql);
            if (sql.includes("INSERT INTO certificate_template_view_history")) {
                return { rows: [{ template_ids: ["sys-2", "sys-1"] }] };
            }
            if (sql.includes("FROM certificate_template_view_history history")) {
                return { rows: [{ template_ids: ["sys-1"] }] };
            }
            if (sql.includes("WITH usage AS")) {
                return { rows: [{ template_id: "club-tpl-1", official_id: "sys-1" }] };
            }
            if (sql.includes("COUNT(DISTINCT issued.club_id) AS clubs")) {
                return { rows: [{ id: "sys-1", clubs: "3", uses: "5" }] };
            }
            return { rows: [] };
        };

        const act1 = await getCertificateTemplateActivity("club-1", "user-1");
        const act2 = await getCertificateTemplateActivity("club-1", "user-1");
        assert.deepEqual(act1, act2);
        assert.equal(
            dbCalls.filter((q) => q.includes("WITH usage AS")).length,
            1,
            "Activity query should hit Redis on subsequent reads"
        );

        const updatedViews = await recordOfficialTemplateView("club-1", "user-1", "sys-2");
        assert.deepEqual(updatedViews, ["sys-2", "sys-1"]);

        const act3 = await getCertificateTemplateActivity("club-1", "user-1");
        assert.deepEqual(act3.recentlyViewedIds, ["sys-2", "sys-1"]);

        const rank1 = await getCertificateTemplateRankings("club-1", null);
        const rank2 = await getCertificateTemplateRankings("club-2", null);
        assert.deepEqual(rank1, { trendingIds: [], popularIds: ["sys-1"] });
        assert.deepEqual(rank2, { trendingIds: [], popularIds: ["sys-1"] });
        assert.equal(
            dbCalls.filter((q) => q.includes("COUNT(DISTINCT issued.club_id) AS clubs")).length,
            1,
            "Global popular rankings should share one Redis cache across clubs"
        );
    });

    test("distributed template routes are registered before :templateId catch-all route", () => {
        const routesSource = fs.readFileSync(
            path.resolve(import.meta.dirname, "../../Routes/club/clubCertificateRoutes.ts"),
            "utf8"
        );
        const paramRouteIdx = routesSource.indexOf('certificateRouter.get("/templates/:templateId"');
        for (const pathSegment of [
            '"/templates/system"',
            '"/templates/club"',
            '"/templates/discovery/activity"',
            '"/templates/discovery/trending"',
            '"/templates/discovery"',
        ]) {
            const idx = routesSource.indexOf(`certificateRouter.get(${pathSegment}`);
            assert.ok(idx !== -1, `${pathSegment} route should exist`);
            assert.ok(idx < paramRouteIdx, `${pathSegment} must be registered before /templates/:templateId`);
        }
    });

    test("updateTemplate sanitizes page dimensions/JSON, casts $9 for null status, and returns typed 4xx errors when not modifiable", async () => {
        let capturedSql = "";
        let capturedParams: any[] = [];
        (pool as any).query = async (sql: string, params: any[] = []) => {
            if (sql.includes("UPDATE certificate_templates SET")) {
                capturedSql = sql;
                capturedParams = params;
                return {
                    rows: [{
                        id: "tpl-1",
                        club_id: "club-1",
                        is_system: false,
                        name: params[0],
                        category: "event",
                        design: JSON.parse(params[2]),
                        background_asset_url: null,
                        background_fit: "cover",
                        orientation: "landscape",
                        page_width: params[6],
                        page_height: params[7],
                        version: 1,
                        status: "published",
                        created_at: new Date(),
                        updated_at: new Date(),
                    }],
                };
            }
            return { rows: [] };
        };

        await CertificateTemplateService.updateTemplate("tpl-1", "club-1", "user-1", {
            name: "  My\u0000 Cert  ",
            design: {
                page: { width: 842.4, height: 595.6, orientation: "landscape", unit: "pt" },
                background: { type: "color", color: "#fff" },
                elements: [{ id: "1", type: "static-text", x: 0, y: 0, width: 10, height: 10, zIndex: 1, text: "hi\u0000" }],
            },
        });

        assert.equal(capturedSql.includes("$9::varchar IS NOT NULL"), true);
        assert.equal(capturedSql.includes("$9 IS NOT NULL"), false);
        assert.equal(capturedParams[8], null);
        assert.equal(capturedParams[6], 842);
        assert.equal(capturedParams[7], 596);
        assert.equal(capturedParams[2].includes("\\u0000"), false);

        for (const [label, row, expectedStatus] of [
            ["missing", undefined, 404],
            ["system", { club_id: null, is_system: true, status: "published" }, 403],
            ["other-club", { club_id: "club-2", is_system: false, status: "published" }, 403],
            ["archived", { club_id: "club-1", is_system: false, status: "archived" }, 409],
        ] as const) {
            (pool as any).query = async (sql: string) => {
                if (sql.includes("SELECT club_id, is_system, status FROM certificate_templates")) {
                    return { rows: row ? [row] : [] };
                }
                return { rows: [] };
            };
            await assert.rejects(
                () => CertificateTemplateService.updateTemplate("tpl-1", "club-1", "user-1", { name: "Test" }),
                (err: any) => err?.statusCode === expectedStatus,
                `Expected ${label} template to fail with statusCode ${expectedStatus}`
            );
        }
    });
});
