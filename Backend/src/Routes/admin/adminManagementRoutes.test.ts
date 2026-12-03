import assert from 'node:assert/strict';
import { IncomingMessage, ServerResponse } from 'node:http';
import { Socket } from 'node:net';
import test from 'node:test';
import cookieParser from 'cookie-parser';
import express from 'express';
import { pool } from '../../database/client.js';
import { getAdminAuthConfig } from '../../services/adminAuth/adminConfig.js';
import { createDevMemoryRateLimitStore, setAdminRateLimitStoreForTests } from '../../services/adminAuth/adminRateLimitService.js';
import { generateOpaqueAdminToken, hashOpaqueAdminToken } from '../../services/adminAuth/adminSessionService.js';
import { createAdminManagementRouter } from './adminManagementRoutes.js';

function requestInProcess(app: ReturnType<typeof express>, method: string, url: string, headers: Record<string, string> = {}) {
    return new Promise<{ status: number; headers: ReturnType<ServerResponse['getHeaders']> }>((resolve, reject) => {
        const socket = new Socket();
        const req = new IncomingMessage(socket);
        req.method = method;
        req.url = url;
        req.headers = { host: 'localhost', ...headers };
        req.httpVersionMajor = 1;
        req.httpVersionMinor = 1;
        const res = new ServerResponse(req);
        const send = res.end.bind(res);
        res.end = ((...args: Parameters<typeof res.end>) => {
            const result = send(...args);
            resolve({ status: res.statusCode, headers: res.getHeaders() });
            return result;
        }) as typeof res.end;
        const dispatch = app as unknown as (request: IncomingMessage, response: ServerResponse, next: (error: unknown) => void) => void;
        dispatch(req, res, reject);
    });
}

test('management routes require a current admin session and CSRF before handling writes', async () => {
    const token = generateOpaqueAdminToken();
    const now = Date.now();
    let revoked = false;
    const originalQuery = pool.query;
    pool.query = (async (sql: string, parameters: unknown[]) => {
        if (sql.includes('WHERE s.token_hash = $1')) {
            assert.equal(parameters[0], hashOpaqueAdminToken(token));
            return { rows: [{
                session_id: '71111111-1111-4111-8111-111111111111',
                admin_id: '72222222-2222-4222-8222-222222222222',
                email: 'fixture@example.invalid', username: 'fixture-admin',
                first_name: 'Demo', last_name: 'Administrator',
                session_created_at: new Date(now - 60_000), last_activity_at: new Date(now - 5_000),
                expires_at: new Date(now + 60_000), revoked_at: revoked ? new Date(now) : null,
                is_active: true, must_change_password: false, mfa_enrolled: true,
                credentials_invalidated_at: new Date(now - 120_000), password_changed_at: new Date(now - 120_000),
            }] };
        }
        return { rows: [] };
    }) as typeof pool.query;
    setAdminRateLimitStoreForTests(createDevMemoryRateLimitStore());

    const app = express();
    app.use(cookieParser());
    app.use('/admin/management', createAdminManagementRouter());
    const cookie = `${getAdminAuthConfig().cookieNames.session}=${token}`;
    const records = '/admin/management/users/records';
    try {
        assert.equal((await requestInProcess(app, 'GET', records)).status, 401);
        assert.equal((await requestInProcess(app, 'GET', records, { authorization: 'Bearer unrelated-public-session' })).status, 401);
        const exportAttempt = await requestInProcess(app, 'POST', '/admin/management/users/export', {
            cookie, 'content-type': 'application/json', 'content-length': '2',
        });
        assert.equal(exportAttempt.status, 403);
        assert.match(String(exportAttempt.headers['cache-control']), /no-store/);
        assert.equal((await requestInProcess(app, 'GET', '/admin/management/unknown/records', { cookie })).status, 404);
        revoked = true;
        assert.equal((await requestInProcess(app, 'GET', records, { cookie })).status, 401);
    } finally {
        pool.query = originalQuery;
        setAdminRateLimitStoreForTests(null);
    }
});
