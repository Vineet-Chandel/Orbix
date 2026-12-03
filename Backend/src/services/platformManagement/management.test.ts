import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { PoolClient } from 'pg';
import type { ValidatedAdminSession } from '../adminAuth/adminSessionService.js';
import { buildDirectoryCsv, parseManagementFilters, readDirectory } from './query.js';
import { performManagementAction, readActionInput, readTarget, validateCurrentAction } from './operations.js';
import { ManagementError, type Detail, type Domain } from './types.js';

const record: Detail = {
    title: 'Fictional account', status: 'active', version: '2', tabs: [], links: [],
    actions: [{ id: 'revoke-sessions', label: 'Revoke sessions', impact: 'Active sessions end.', checklist: ['Sessions reviewed'] }],
};

test('directory validates dates, paging, repeated filters and sort allowlists', () => {
    const value = parseManagementFilters({ from: '2026-02-28', to: '2026-03-01', limit: '50' });
    assert.equal(value.to, '2026-03-02T00:00:00.000Z');
    assert.equal(value.limit, 50);
    for (const invalid of [
        { sort: 'fields' }, { to: '2026-02-31' }, { page: '1001' }, { limit: '501' }, { status: ['active', 'inactive'] },
    ]) assert.throws(() => parseManagementFilters(invalid), ManagementError);
});

test('directory keeps wildcard text literal and checks an extra bounded row', async () => {
    type Args = [string, unknown[]];
    let received: Args | undefined;
    const db = { async query(...args: Args) { received = args; return { rows: Array.from({ length: 26 }, () => ({})) }; } } as unknown as PoolClient;
    const domain: Domain = { directory: 'SELECT allowed_projection', summary: async () => ({ kpis: [], charts: [] }), detail: async () => null };
    const result = await readDirectory(db, domain, parseManagementFilters({ search: 'Demo_100%', status: 'in_review', page: '2' }));
    assert.equal(result.rows.length, 25);
    assert.equal(result.hasMore, true);
    assert.ok(received);
    assert.equal(received[1][1], 'Demo\\_100\\%');
    assert.deepEqual(received[1].slice(-2), [26, 25]);
    assert.match(received[0], /NULLS LAST, id ASC/);
    await assert.rejects(readDirectory(db, domain, parseManagementFilters({ view: 'toString' })), /unavailable/);
});

test('CSV exports only selected fields and neutralizes formula prefixes', () => {
    const csv = buildDirectoryCsv([{
        id: 'fixture-id', title: '  =1+1', status: 'active', group: 'Demo, Inc',
        created: null, fields: { Email: 'private@example.invalid' },
    }]);
    assert.match(csv, /'  =1\+1/);
    assert.match(csv, /"Demo, Inc"/);
    assert.doesNotMatch(csv, /private@example/);
});

test('operation preparation requires the exact version, target, allowlisted action and confirmation', () => {
    const target = readTarget('users', 'creator:fixture', 'revoke-sessions', '2');
    assert.equal(validateCurrentAction(record, target).label, 'Revoke sessions');
    assert.throws(() => validateCurrentAction(record, { ...target, version: '1' }), /changed/);
    assert.throws(() => validateCurrentAction(record, { ...target, action: 'edit-password' }), /unavailable/);
    assert.throws(() => readActionInput({ confirmation: 'other', reason: 'Case review' }, target, 'admin'), /confirmation/);
});

test('a completed operation proof returns the prior result and rejects a modified retry', async () => {
    const session = { sessionId: 'session', adminId: 'admin' } as ValidatedAdminSession;
    const target = readTarget('users', 'creator:fixture', 'revoke-sessions', '2');
    const command = readActionInput({
        proof: 'a'.repeat(43), confirmation: target.id, reason: 'Case review', checklist: ['Sessions reviewed'],
    }, target, session.adminId);
    let actionCount = 0;
    let auditCount = 0;
    let receipt = { result: null as string | null, request_hash: null as string | null };
    const db = {
        async query(sql: string, args: unknown[]) {
            if (sql.includes('FROM orbix_admin.admin_accounts')) return { rows: [{}] };
            if (sql.includes('SELECT result, request_hash')) return { rows: [receipt] };
            if (sql.startsWith('UPDATE orbix_admin.management_action_proofs')) {
                receipt = { request_hash: String(args[1]), result: String(args[2]) };
                return { rows: [] };
            }
            throw new Error('Unexpected test query.');
        },
    } as unknown as PoolClient;
    const domain: Domain = {
        directory: '', summary: async () => ({ kpis: [], charts: [] }), detail: async () => record,
        act: async () => { actionCount += 1; return 'Sessions revoked.'; },
    };
    const audit = async () => { auditCount += 1; };

    await assert.rejects(performManagementAction(db, domain, session, target,
        { ...command, input: { ...command.input, checklist: [] } }, audit), /checklist/);
    assert.deepEqual(await performManagementAction(db, domain, session, target, command, audit),
        { message: 'Sessions revoked.', repeated: false });
    assert.deepEqual(await performManagementAction(db, domain, session, target, command, audit),
        { message: 'Sessions revoked.', repeated: true });
    await assert.rejects(performManagementAction(db, domain, session, target, { ...command, requestHash: 'changed' }, audit), /already been used/);
    assert.equal(actionCount, 1);
    assert.equal(auditCount, 1);
});
