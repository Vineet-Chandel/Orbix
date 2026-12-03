import { after, test } from "node:test";
import assert from "node:assert/strict";
import type { PoolClient } from "pg";

process.env.TARGET_ENV = "test";
process.env.SUPABASE_DB_URL = "postgresql://localhost:1/orbix_certificate_test";
process.env.REDIS_CACHE_URL = "redis://127.0.0.1:1";

const { pool } = await import("../../database/client.js");
const { default: redis } = await import("../../redis/client.js");
redis.disconnect();
const { CertificateVerificationService } = await import("./certificateVerificationService.js");
const { revokeIssuedCertificate } = await import("./certificateRevocation.js");

const id = "42aba747-b156-4e25-a58d-c36aa3eb531a";
const credentialCode = "ORB-DEMO-TEST";
const staleCache = JSON.stringify({
    verified: true, status: "valid",
    certificate: { credentialCode, verificationCount: 3 },
});

after(async () => {
    redis.disconnect();
    await pool.end();
});

test("cached public verification reads fail closed after an issued credential is revoked", async (t) => {
    t.mock.property(redis, "status", "ready");
    t.mock.method(redis, "get", async () => staleCache);
    const statements: string[] = [];
    t.mock.method(pool, "query", async (sql: string) => {
        statements.push(sql);
        if (sql.includes("RETURNING verification_count")) return { rows: [], rowCount: 0 };
        if (sql.includes("FROM public.club_certificates c")) {
            return {
                rowCount: 1,
                rows: [{
                    id, credentialCode, title: "Demo Credential", certificateType: "participation",
                    recipientName: "Demo Student", issueDate: "2026-01-01T00:00:00Z",
                    status: "revoked", isRevoked: true, version: 1, verificationCount: 3,
                    clubId: id, clubName: "Demo Club", clubSlug: "demo",
                }],
            };
        }
        if (sql.startsWith("UPDATE")) return { rows: [], rowCount: 1 };
        throw new Error("Unexpected query");
    });

    const result = await CertificateVerificationService.verifyPublic(id);
    assert.equal(result.verified, false);
    assert.equal(result.status, "revoked");
    assert.equal(statements.length, 3);
    assert.match(statements[0] ?? "", /c\.is_revoked OR c\.status = 'revoked'/);
});

test("a current cached credential preserves the authoritative verification counter", async (t) => {
    t.mock.property(redis, "status", "ready");
    t.mock.method(redis, "get", async () => staleCache);
    const lastVerified = "2026-01-01T00:00:00Z";
    const queries = t.mock.method(pool, "query", async () => ({
        rows: [{ verification_count: 42, last_verified_at: lastVerified }],
    }));

    const result = await CertificateVerificationService.verifyPublic(id);
    assert.equal(result.verified, true);
    assert.equal(result.certificate?.verificationCount, 42);
    assert.equal(result.certificate?.lastVerifiedAt, lastVerified);
    assert.equal(queries.mock.callCount(), 1);
});

test("administrator revocation conditionally updates a currently valid reviewed revision", async () => {
    const writes: { sql: string; values: unknown[] }[] = [];
    const db = { query: async (sql: string, values: unknown[]) => {
        writes.push({ sql, values });
        return { rows: [] };
    } } as unknown as PoolClient;

    const result = await revokeIssuedCertificate(db, {
        id, expectedVersion: "1767225600.123456", publicReason: "Revoked by Orbix.",
    });
    assert.equal(result, null);
    assert.equal(writes.length, 1);
    assert.match(writes[0]?.sql ?? "", /EXTRACT\(EPOCH FROM c\.updated_at\)::text = \$5/);
    assert.match(writes[0]?.sql ?? "", /END\) = 'valid'/);
    assert.deepEqual(writes[0]?.values, [id, "Revoked by Orbix.", null, null, "1767225600.123456"]);
});
