import type { ThreeLeaderboardsResponse } from '../../types/workspaceTypes.js';

/** A workspace-shared cache must never contain the requesting member's position. */
export function sharedLeaderboardData(response: ThreeLeaderboardsResponse): ThreeLeaderboardsResponse {
    const { currentMemberPosition: _privatePosition, ...shared } = response;
    return shared;
}

export function memberLeaderboardPosition(response: ThreeLeaderboardsResponse, userId: string, excludedManager: boolean): ThreeLeaderboardsResponse['currentMemberPosition'] {
    if (excludedManager) return { type: 'excluded_manager' };
    const lead = response.leads.find(entry => entry.userId === userId);
    if (lead) return { type: 'lead', rank: lead.rank, orbits: lead.leadPersonalOrbits, departmentName: lead.departmentName, dpi: lead.departmentPerformanceIndex };
    const contributor = response.contributors.find(entry => entry.userId === userId);
    if (contributor) return { type: 'contributor', rank: contributor.rank, orbits: contributor.orbitsEarned, ...(contributor.departmentName !== undefined ? { departmentName: contributor.departmentName } : {}) };
    return undefined;
}
