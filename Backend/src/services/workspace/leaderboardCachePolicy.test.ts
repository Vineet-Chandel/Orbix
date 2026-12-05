import test from 'node:test';
import assert from 'node:assert/strict';
import { memberLeaderboardPosition, sharedLeaderboardData } from './leaderboardCachePolicy.js';
import type { ThreeLeaderboardsResponse } from '../../types/workspaceTypes.js';

const cached: ThreeLeaderboardsResponse = { period: 'this_month', periodStart: null, periodEnd: null, currentMemberPosition: { type: 'contributor', rank: 1, orbits: 100 }, contributors: [{ rank: 1, userId: 'alice', name: 'Alice', username: 'alice', roleName: 'Member', orbitsEarned: 100, awardsCount: 1, categoryBreakdown: {}, trend: { rankChange: 0, pointsDelta: 0, direction: 'same' } }], leads: [], departments: [], formulaVersion: 'fixture', weights: { approvedTasks: 1, onTime: 0, participation: 0, recognition: 0 } };
test('shared cache never carries a previous viewer position', () => {
    assert.equal(sharedLeaderboardData(cached).currentMemberPosition, undefined);
    assert.equal(memberLeaderboardPosition(cached, 'bob', false), undefined);
    assert.deepEqual(memberLeaderboardPosition(cached, 'alice', false), { type: 'contributor', rank: 1, orbits: 100 });
    assert.deepEqual(memberLeaderboardPosition(cached, 'alice', true), { type: 'excluded_manager' });
});
