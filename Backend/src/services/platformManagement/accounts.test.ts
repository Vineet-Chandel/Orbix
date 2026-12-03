import assert from 'node:assert/strict';
import test from 'node:test';
import type { PoolClient } from 'pg';
import { usersDomain } from './accounts.js';
import { revokeCreatorSessions } from './creators.js';
import { ManagementError } from './types.js';

const accountId = '04000000-0000-4000-8000-000000000101';

function fakeConnection(replies: { rows?: unknown[]; rowCount?: number }[]) {
    const calls: { sql: string; values: unknown[] }[] = [];
    const db = {
        async query(sql: string, values: unknown[]) {
            calls.push({ sql, values });
            const reply = replies.shift();
            assert.ok(reply, 'unexpected query');
            return { rows: reply.rows ?? [], rowCount: reply.rowCount ?? 0 };
        },
    } as unknown as PoolClient;
    return { db, calls };
}

test('account detail limits user lookup to the requested public account type', async () => {
    const { db, calls } = fakeConnection([{ rows: [] }]);
    assert.equal(await usersDomain.detail(db, `club:${accountId}`), null);
    assert.deepEqual(calls[0]?.values, [accountId, 'club']);
    assert.match(calls[0]?.sql ?? '', /account_id = \$1 AND "group" = \$2/);

    await assert.rejects(usersDomain.detail(db, `admin:${accountId}`), { status: 400 });
    assert.equal(calls.length, 1);
});

test('creator session action rejects a changed session set before deleting records', async () => {
    const { db, calls } = fakeConnection([{ rowCount: 1 }, { rows: [{ sessions: 2, version: 'new' }] }]);
    await assert.rejects(revokeCreatorSessions(db, accountId, 'revoke-sessions', 'old'), (error: unknown) => {
        return error instanceof ManagementError && error.status === 409;
    });
    assert.equal(calls.length, 2);
    assert.match(calls[0]?.sql ?? '', /FOR UPDATE/);
    assert.doesNotMatch(calls[1]?.sql ?? '', /DELETE/);
});

test('creator session action uses the existing educator session store for the selected account', async () => {
    const { db, calls } = fakeConnection([
        { rowCount: 1 },
        { rows: [{ sessions: 2, version: 'current' }] },
        { rowCount: 2 },
    ]);
    assert.equal(await revokeCreatorSessions(db, accountId, 'revoke-sessions', 'current'), 'Revoked 2 creator sessions.');
    assert.deepEqual(calls[2], {
        sql: 'DELETE FROM public.educator_sessions WHERE educator_id = $1',
        values: [accountId],
    });
});

test('an in-flight session change makes the command fail for the calling transaction to roll back', async () => {
    const { db } = fakeConnection([
        { rowCount: 1 },
        { rows: [{ sessions: 2, version: 'current' }] },
        { rowCount: 1 },
    ]);
    await assert.rejects(revokeCreatorSessions(db, accountId, 'revoke-sessions', 'current'), { status: 409 });
});
