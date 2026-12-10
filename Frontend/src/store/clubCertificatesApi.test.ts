import { test } from "node:test";
import assert from "node:assert/strict";
import { store, setUser, clearUser } from "./index.ts";
import { clubCertificatesApi } from "./clubCertificatesApi.ts";

const user = { id: "user-1", username: "club-lead", gmail: "lead@example.com", firstName: "Club", lastName: "Lead" };

test("distributed certificate template endpoints fetch independently, deduplicate, and cache in Redux", async () => {
    const originalFetch = globalThis.fetch;
    const requestedUrls: string[] = [];

    globalThis.fetch = async (input) => {
        const url = String(input);
        requestedUrls.push(url);
        if (url.includes("/templates/system")) {
            return Response.json({ success: true, systemTemplates: [{ id: "sys-1", name: "System 1" }] });
        }
        if (url.includes("/templates/club")) {
            return Response.json({ success: true, clubTemplates: [{ id: "club-tpl-1", name: "Club 1" }] });
        }
        if (url.includes("/templates/discovery/activity")) {
            return Response.json({ recentlyViewedIds: ["sys-1"], recentlyUsedIds: ["club-tpl-1"], usedOfficialIds: ["sys-1"] });
        }
        if (url.includes("/templates/discovery/trending")) {
            return Response.json({ trendingIds: ["sys-1"], popularIds: ["sys-1"] });
        }
        throw new Error(`Unexpected request: ${url}`);
    };

    try {
        store.dispatch(setUser({ ...user }));

        const sys1 = store.dispatch(clubCertificatesApi.endpoints.getSystemCertificateTemplates.initiate("club-a"));
        const sys2 = store.dispatch(clubCertificatesApi.endpoints.getSystemCertificateTemplates.initiate("club-a"));
        const club1 = store.dispatch(clubCertificatesApi.endpoints.getClubCertificateTemplates.initiate("club-a"));
        const act1 = store.dispatch(clubCertificatesApi.endpoints.getCertificateTemplateActivity.initiate("club-a"));
        const rank1 = store.dispatch(clubCertificatesApi.endpoints.getCertificateTemplateRankings.initiate("club-a"));

        const [sysRes, , clubRes, actRes, rankRes] = await Promise.all([sys1, sys2, club1, act1, rank1]);
        assert.equal(sysRes.data?.length, 1);
        assert.equal(clubRes.data?.length, 1);
        assert.deepEqual(actRes.data?.recentlyUsedIds, ["club-tpl-1"]);
        assert.deepEqual(rankRes.data?.popularIds, ["sys-1"]);

        // Concurrent duplicate system template request was deduplicated (4 distinct endpoints total).
        assert.equal(requestedUrls.length, 4);

        sys1.unsubscribe();
        sys2.unsubscribe();
        club1.unsubscribe();
        act1.unsubscribe();
        rank1.unsubscribe();

        // Revisiting Overview reuses cached Redux state with zero additional network requests.
        const sysCached = store.dispatch(clubCertificatesApi.endpoints.getSystemCertificateTemplates.initiate("club-a", { forceRefetch: false }));
        const clubCached = store.dispatch(clubCertificatesApi.endpoints.getClubCertificateTemplates.initiate("club-a", { forceRefetch: false }));
        await Promise.all([sysCached, clubCached]);
        assert.equal(requestedUrls.length, 4);
        sysCached.unsubscribe();
        clubCached.unsubscribe();

        // Targeted invalidation of club templates leaves system templates and rankings cached.
        store.dispatch(clubCertificatesApi.util.invalidateTags([{ type: "CertificateClubTemplates", id: "club-a" }]));
        const clubRefetch = store.dispatch(clubCertificatesApi.endpoints.getClubCertificateTemplates.initiate("club-a", { forceRefetch: false }));
        const sysStillCached = store.dispatch(clubCertificatesApi.endpoints.getSystemCertificateTemplates.initiate("club-a", { forceRefetch: false }));
        await Promise.all([clubRefetch, sysStillCached]);
        assert.equal(requestedUrls.length, 5);
        assert.ok(requestedUrls[4]?.includes("/templates/club"));
        clubRefetch.unsubscribe();
        sysStillCached.unsubscribe();

        // Identity change wipes cached club certificate state.
        store.dispatch(clearUser());
        assert.equal(clubCertificatesApi.endpoints.getClubCertificateTemplates.select("club-a")(store.getState()).data, undefined);
    } finally {
        store.dispatch(clearUser());
        store.dispatch(clubCertificatesApi.util.resetApiState());
        globalThis.fetch = originalFetch;
    }
});
