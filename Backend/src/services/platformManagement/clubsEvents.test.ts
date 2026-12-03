import assert from 'node:assert/strict';
import test from 'node:test';
import type { PoolClient } from 'pg';
import { checksComplete, reviewClubApplication } from '../club/clubApplicationReviewService.js';
import { clubsDomain } from './clubs.js';
import { eventsDomain } from './events.js';
import { reportingRange, timeSeries } from './clubEventMetrics.js';

const id = '7351a799-8df5-4fc5-a2d8-43eb96d8f455';
const version = '2026-12-03 17:55:07.123456+00';
const checks = {
    college_contact_status: 'confirmed',
    club_existence_confirmed: true,
    college_authorization_confirmed: true,
    representative_authority_confirmed: true,
};

function lockedReview(overrides: object = {}) {
    const calls: { sql: string; args: unknown[] }[] = [];
    const db = {
        query: async (sql: string, args: unknown[] = []) => {
            calls.push({ sql, args });
            if (sql.includes('FOR UPDATE')) return { rows: [{ id, status: 'under_review', version, ...checks, ...overrides }] };
            return { rows: [] };
        },
    } as unknown as PoolClient;
    return { db, calls };
}

test('club promotion requires each institutional check', () => {
    assert.equal(checksComplete(checks), true);
    assert.equal(checksComplete({ ...checks, college_contact_status: 'contacted' }), false);
    assert.equal(checksComplete({ ...checks, club_existence_confirmed: false }), false);
    assert.equal(checksComplete({ ...checks, college_authorization_confirmed: false }), false);
    assert.equal(checksComplete({ ...checks, representative_authority_confirmed: false }), false);
});

test('club review rejects stale versions before performing a write', async () => {
    const { db, calls } = lockedReview();
    await assert.rejects(reviewClubApplication(db, id, 'mark-ready-for-promotion', 'stale'), { status: 409 });
    assert.equal(calls.length, 1);
    assert.match(calls[0]?.sql ?? '', /FOR UPDATE/);
    assert.deepEqual(calls[0]?.args, [id]);
});

test('club approval rejects rejected or incomplete applications even with a current version', async () => {
    for (const overrides of [
        { status: 'rejected' },
        { status: 'ready_for_promotion', college_authorization_confirmed: false },
    ]) {
        const { db, calls } = lockedReview(overrides);
        await assert.rejects(reviewClubApplication(db, id, 'approve-verification', version), { status: 409 });
        assert.equal(calls.length, 1);
    }
});

test('ready-for-promotion transition writes only the targeted review', async () => {
    const { db, calls } = lockedReview();
    await reviewClubApplication(db, id, 'mark-ready-for-promotion', version);
    assert.equal(calls.length, 2);
    assert.match(calls[1]?.sql ?? '', /reviewed_by = NULL/);
    assert.deepEqual(calls[1]?.args, ['ready_for_promotion', id]);
});

test('event and club detail endpoints skip SQL for malformed identifiers', async () => {
    const db = { query: () => { throw new Error('Unexpected query'); } } as unknown as PoolClient;
    assert.equal(await eventsDomain.detail(db, 'invalid'), null);
    assert.equal(await clubsDomain.detail(db, 'verification:invalid'), null);
});

test('reporting periods have equal duration and keep chart series ordered', async () => {
    const range = reportingRange({
        from: '2026-10-02T00:00:00.000Z', to: '2026-10-03T00:00:00.000Z',
        view: '', limit: 25, page: 1, direction: 'asc', sort: 'created', search: '', status: '', group: '',
    });
    assert.deepEqual(range, ['2026-10-02T00:00:00.000Z', '2026-10-03T00:00:00.000Z', '2026-10-01T00:00:00.000Z']);
    const db = {
        query: (_sql: string, args: unknown[]) => {
            assert.deepEqual(args, [range[0], range[1], 2, 'Asia/Kolkata']);
            return Promise.resolve({ rows: [
                { label: '05:00', series: 0, count: 2 }, { label: '05:00', series: 1, count: 0 },
                { label: '06:00', series: 0, count: 0 }, { label: '06:00', series: 1, count: 1 },
            ] });
        },
    } as unknown as PoolClient;
    const result = await timeSeries(db, range, 'SELECT NULL AS occurred, 0 AS series', 'Chart', ['Events', 'Registrations'], 'Asia/Kolkata');
    assert.deepEqual(result.labels, ['05:00', '06:00']);
    assert.deepEqual(result.series, [{ name: 'Events', values: [2, 0] }, { name: 'Registrations', values: [0, 1] }]);
});
