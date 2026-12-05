import assert from "node:assert/strict";
import { test, after } from "node:test";
import { mkdtempSync, writeFileSync, rmSync, readFileSync, chmodSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import tls from "node:tls";
import pg from "pg";
import { resolveDatabaseConfig } from "./config.js";

const directory = mkdtempSync(join(tmpdir(), "orbix-db-tls-"));
after(() => rmSync(directory, { recursive: true, force: true }));
const caPath = join(directory, "ca.pem");
const keyPath = join(directory, "ca.key");
const otherCert = join(directory, "other.pem");
const otherKey = join(directory, "other.key");
for (const [cert, key] of [[caPath, keyPath], [otherCert, otherKey]]) {
    execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", key!, "-out", cert!, "-days", "2", "-subj", "/CN=localhost", "-addext", "basicConstraints=critical,CA:TRUE", "-addext", "subjectAltName=DNS:localhost"], { stdio: "ignore" });
}
const invalidPath = join(directory, "invalid.pem");
writeFileSync(invalidPath, "not a certificate");
const env = {
    DATABASE_URL: "postgresql://fixture:fixture@localhost:5432/orbix_production",
    DB_SSL: "true",
    DB_SSL_REJECT_UNAUTHORIZED: "true",
    DB_SSL_CA_PATH: caPath,
};
const production = (overrides: Record<string, string | undefined> = {}) =>
    resolveDatabaseConfig({ targetEnv: "production", env: { ...env, ...overrides } });

test("production loads the trusted CA and retains verified TLS in actual pg client options", () => {
    const config = production();
    assert.deepEqual(config.ssl, { ca: readFileSync(caPath, "utf8"), rejectUnauthorized: true });
    const client = new pg.Client({ connectionString: config.connectionString, ssl: config.ssl });
    assert.deepEqual((client as any).ssl, config.ssl);
});
test("production fails closed with missing, unreadable, invalid CA or a directory", () => {
    for (const path of [undefined, join(directory, "missing.pem"), invalidPath, directory]) {
        assert.throws(() => production({ DB_SSL_CA_PATH: path }), /DB_SSL_CA_PATH/);
    }
});
test("unreadable CA fails closed for the non-root service user", { skip: process.getuid?.() === 0 }, () => {
    const unreadable = join(directory, "unreadable.pem");
    writeFileSync(unreadable, readFileSync(caPath));
    chmodSync(unreadable, 0);
    try { assert.throws(() => production({ DB_SSL_CA_PATH: unreadable }), /DB_SSL_CA_PATH/); }
    finally { chmodSync(unreadable, 0o600); }
});
test("CA trust rejects an unrelated certificate offline", () => {
    execFileSync("openssl", ["verify", "-CAfile", caPath, caPath], { stdio: "ignore" });
    assert.throws(() => execFileSync("openssl", ["verify", "-CAfile", caPath, otherCert], { stdio: "ignore" }));
});
test("backend API, migration and SSR all consume the shared resolved TLS policy", () => {
    const client = readFileSync(new URL("./client.ts", import.meta.url), "utf8");
    const migration = readFileSync(new URL("./run_migration.ts", import.meta.url), "utf8");
    const ssr = readFileSync(new URL("../seo/server.ts", import.meta.url), "utf8");
    assert.match(client, /resolveDatabaseConfig\(\)/);
    assert.match(client, /ssl: activeDbConfig.ssl/);
    assert.match(migration, /resolveDatabaseConfig\(/);
    assert.match(migration, /ssl: dbConfig.ssl/);
    assert.match(ssr, /from ['"]\.\.\/database\/client\.js['"]/);
});
test("production cannot disable encryption or verification", () => {
    assert.throws(() => production({ DB_SSL: "false" }), /require TLS/);
    assert.throws(() => production({ DB_SSL_REJECT_UNAUTHORIZED: "false" }), /require TLS/);
    assert.throws(() => production({ NODE_TLS_REJECT_UNAUTHORIZED: "0" }), /require TLS/);
    assert.throws(() => production({ DB_SSL: "invalid" }), /must be true or false/);
});
test("URL SSL parameters cannot override the CA, verification or negotiation", () => {
    for (const sslmode of ["disable", "require", "no-verify", "verify-ca", "verify-full"]) {
        const config = production({ DATABASE_URL: env.DATABASE_URL + "?sslmode=" + sslmode + "&ssl=0&sslrootcert=/missing&sslkey=/missing&sslcert=/missing&uselibpqcompat=true&sslnegotiation=direct&application_name=orbix" });
        const parsed = new URL(config.connectionString);
        assert.equal(parsed.search, "?application_name=orbix");
        const client = new pg.Client({ connectionString: config.connectionString, ssl: config.ssl });
        assert.deepEqual((client as any).ssl, config.ssl);
    }
});
test("production identity and staging isolation survive TLS changes", () => {
    assert.throws(() => production({ EXPECTED_PRODUCTION_DB_IDENTITY: "elsewhere.example:5432/orbix_production" }), /identity mismatch/);
    const stagingEnv = { ...env, STAGING_DATABASE_URL: "postgresql://fixture@staging-db.orbix.local:5432/orbix_staging", EXPECTED_STAGING_DB_IDENTITY: "staging-db.orbix.local:5432/orbix_staging" };
    const staging = (overrides: Record<string, string | undefined>) => resolveDatabaseConfig({ targetEnv: "staging", env: { ...stagingEnv, ...overrides } });
    assert.equal((staging({}).ssl as tls.ConnectionOptions).rejectUnauthorized, true);
    assert.throws(() => staging({ STAGING_DATABASE_URL: undefined }), /STAGING_DATABASE_URL/);
    assert.throws(() => staging({ STAGING_DATABASE_URL: "postgresql://fixture@bhixamqnpcbstfwvmmog.supabase.co:5432/postgres" }), /forbidden/);
    assert.throws(() => staging({ DB_SSL_CA_PATH: undefined }), /DB_SSL_CA_PATH/);
    assert.throws(() => staging({ DB_SSL_REJECT_UNAUTHORIZED: "false" }), /require TLS/);
});
test("local development works without the production certificate", () => {
    const config = resolveDatabaseConfig({ targetEnv: "development", env: { DATABASE_URL: "postgresql://localhost:5432/orbix_dev" } });
    assert.equal(config.ssl, false);
});
test("verified TLS rejects a server signed by an unrelated CA and accepts the configured CA", async t => {
    const config = production().ssl as tls.ConnectionOptions;
    for (const [cert, key, trusted] of [[caPath, keyPath, true], [otherCert, otherKey, false]] as const) {
        const server = tls.createServer({ cert: readFileSync(cert), key: readFileSync(key) }, socket => socket.end());
        server.on("tlsClientError", () => {});
        try {
            await new Promise<void>((resolve, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", resolve); });
        } catch (error: any) {
            if (["EPERM", "EACCES"].includes(error.code)) { t.skip("Local socket binding restricted by execution environment"); return; }
            throw error;
        }
        try {
            const address = server.address() as { port: number };
            const handshake = new Promise<void>((resolve, reject) => {
                const socket = tls.connect({ ...config, host: "127.0.0.1", servername: "localhost", port: address.port }, () => { socket.end(); resolve(); });
                socket.once("error", reject);
            });
            if (trusted) await handshake;
            else await assert.rejects(handshake, /self.signed|unable to verify|certificate/i);
        } finally {
            await new Promise<void>(resolve => server.close(() => resolve()));
        }
    }
});
