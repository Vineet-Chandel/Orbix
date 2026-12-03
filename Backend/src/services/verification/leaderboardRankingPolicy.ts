// Keep operational standings and the public all-time leaderboard on the same cohort and tie-breakers.
export const PUBLIC_PLATFORM_LINK = "is_public IS NOT FALSE";
export const LEADERBOARD_RANK_ORDER = "score DESC, total_solved DESC, username ASC";

const LINKED_PARTICIPANT = `owner.id IN (SELECT user_id FROM user_links WHERE ${PUBLIC_PLATFORM_LINK})`;
const DEMO_PARTICIPANT = `EXISTS (
    SELECT 1 FROM leaderboard_entries demo
    WHERE demo.user_id = owner.id AND demo.score_breakdown @> '{"demoFixture": true}'::jsonb
)`;

export const leaderboardParticipants = (includeDemo: boolean) => `
    SELECT owner.id
    FROM users owner
    WHERE owner.is_public IS NOT FALSE
      AND (${LINKED_PARTICIPANT} ${includeDemo ? "OR" : "AND NOT"} ${DEMO_PARTICIPANT})`;
