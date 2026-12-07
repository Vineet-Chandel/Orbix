import type { PoolClient } from "pg";

export const certificateStatusSql = `CASE
    WHEN c.status = 'superseded' THEN 'superseded'
    WHEN c.is_revoked OR c.status = 'revoked' THEN 'revoked'
    WHEN c.expires_at IS NOT NULL AND c.expires_at <= NOW() THEN 'expired'
    WHEN c.status = 'expired' THEN 'expired'
    ELSE 'valid' END`;

export const certificateReviewVersionSql = `EXTRACT(EPOCH FROM c.updated_at)::text`;

interface RevocationInput {
    id: string;
    publicReason: string;
    clubId?: string;
    staffUserId?: string;
    expectedVersion?: string;
}

interface RevocationResult {
    id: string;
    clubId: string;
    credentialCode: string;
}

export async function revokeIssuedCertificate(db: PoolClient, input: RevocationInput): Promise<RevocationResult | null> {
    const result = await db.query<RevocationResult>(`
        UPDATE public.club_certificates c
        SET status = 'revoked',
            is_revoked = true,
            revocation_reason = $2,
            revoked_by_user_id = $3::uuid,
            revoked_at = NOW(),
            updated_at = NOW()
        WHERE c.id = $1::uuid
          AND ($4::uuid IS NULL OR c.club_id = $4::uuid)
          AND ($5::text IS NULL OR ${certificateReviewVersionSql} = $5)
          AND (${certificateStatusSql}) = 'valid'
        RETURNING c.id, c.club_id AS "clubId", c.credential_code AS "credentialCode"
    `, [input.id, input.publicReason, input.staffUserId ?? null, input.clubId ?? null, input.expectedVersion ?? null]);

    return result.rows[0] ?? null;
}
