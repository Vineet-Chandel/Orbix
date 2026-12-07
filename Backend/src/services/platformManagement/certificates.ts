import { certificateReviewVersionSql, certificateStatusSql, revokeIssuedCertificate } from "../club/certificateRevocation.js";
import { distribution, reportingRange, timeSeries } from "./clubEventMetrics.js";
import { ManagementError, type Domain, type Detail } from "./types.js";

const certificateDirectory = (where = "") => `
    SELECT c.id::text AS id, c.title, ${certificateStatusSql} AS status,
           c.certificate_type AS "group", c.issue_date AS created,
           jsonb_build_object(
               'Credential code', c.credential_code,
               'Issuer', vc.name,
               'Event', e.title,
               'Verification lookups', c.verification_count,
               'Version', COALESCE(c.version, 1)
           ) AS fields
    FROM public.club_certificates c
    JOIN public.verified_clubs vc ON vc.id = c.club_id
    LEFT JOIN public.club_events e ON e.id = c.event_id
    ${where}
`;

const jobsDirectory = `
    SELECT 'job:' || b.id AS id, b.title, b.status, b.issuance_source AS "group",
           b.created_at AS created,
           jsonb_build_object('Issuer', vc.name, 'Recipients', b.total_recipients,
               'Generated', b.successful_count, 'Failed', b.failed_count) AS fields
    FROM public.certificate_batches b
    JOIN public.verified_clubs vc ON vc.id = b.club_id
`;

const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;

export const certificatesDomain: Domain = {
    directory: certificateDirectory(),
    views: {
        jobs: jobsDirectory,
        integrity: certificateDirectory(`WHERE c.is_revoked OR c.status = 'revoked'
            OR NULLIF(c.sha256_hash, '') IS NULL
            OR EXISTS (SELECT 1 FROM public.club_certificates duplicate
                       WHERE duplicate.sha256_hash = c.sha256_hash AND duplicate.id <> c.id
                             AND NULLIF(duplicate.sha256_hash, '') IS NOT NULL)`),
    },
    async summary(db, filters) {
        const range = reportingRange(filters);
        const window = range.slice(0, 2);
        const stats = (await db.query(`
            SELECT COUNT(*)::int AS issued,
                COUNT(*) FILTER (WHERE (${certificateStatusSql}) = 'valid')::int AS valid,
                COUNT(*) FILTER (WHERE (${certificateStatusSql}) = 'revoked')::int AS revoked,
                COUNT(*) FILTER (WHERE c.issue_date >= COALESCE($1::timestamptz, NOW() - INTERVAL '30 days')
                                  AND c.issue_date < COALESCE($2::timestamptz, NOW()))::int AS issued_in_window,
                COUNT(*) FILTER (WHERE c.issue_date >= $3::timestamptz
                                  AND c.issue_date < $1::timestamptz)::int AS issued_previous_period,
                COALESCE(SUM(c.verification_count), 0) AS verification_lookups
            FROM public.club_certificates c
        `, range)).rows[0];
        const batches = (await db.query(`
            SELECT status, COUNT(*)::int AS count FROM public.certificate_batches
            GROUP BY status ORDER BY count DESC, status
        `)).rows;
        const categories = (await db.query(`
            SELECT certificate_type AS category, COUNT(*)::int AS count
            FROM public.club_certificates
            WHERE issue_date >= COALESCE($1::timestamptz, NOW() - INTERVAL '30 days')
              AND issue_date < COALESCE($2::timestamptz, NOW())
            GROUP BY certificate_type ORDER BY count DESC, category LIMIT 20
        `, window)).rows;
        const trend = await timeSeries(db, range, `
            SELECT issue_date AS occurred, 0 AS series FROM public.club_certificates
            UNION ALL
            SELECT revoked_at AS occurred, 1 AS series FROM public.club_certificates WHERE revoked_at IS NOT NULL
        `, "Credential issuance and revocation (UTC)", ["Issued", "Revoked"], "UTC", "area");
        const generation = (await db.query(`
            SELECT (b.created_at AT TIME ZONE 'UTC')::date::text AS day,
                   COALESCE(SUM(b.successful_count), 0)::int AS generated,
                   COALESCE(SUM(b.failed_count), 0)::int AS failed
            FROM public.certificate_batches b
            WHERE b.created_at >= $1::timestamptz AND b.created_at < $2::timestamptz
            GROUP BY 1 ORDER BY 1
        `, window)).rows;
        const issuers = (await db.query<{ label: string; count: number }>(`
            SELECT vc.name AS label, COUNT(*)::int AS count
            FROM public.club_certificates c
            JOIN public.verified_clubs vc ON vc.id = c.club_id
            WHERE c.issue_date >= $1::timestamptz AND c.issue_date < $2::timestamptz
            GROUP BY vc.id, vc.name ORDER BY count DESC, vc.name, vc.id LIMIT 15
        `, window)).rows;
        const durations = (await db.query(`
            SELECT COUNT(*) FILTER (WHERE duration < interval '1 minute')::int AS fast,
                   COUNT(*) FILTER (WHERE duration >= interval '1 minute' AND duration < interval '5 minutes')::int AS medium,
                   COUNT(*) FILTER (WHERE duration >= interval '5 minutes' AND duration < interval '15 minutes')::int AS slow,
                   COUNT(*) FILTER (WHERE duration >= interval '15 minutes')::int AS extended
            FROM (
                SELECT b.updated_at - b.created_at AS duration
                FROM public.certificate_batches b
                WHERE b.status IN ('completed', 'partially_completed', 'partially_failed', 'failed')
                  AND b.created_at >= $1::timestamptz AND b.created_at < $2::timestamptz
                  AND b.updated_at >= b.created_at
            ) finished
        `, window)).rows[0];

        return {
            kpis: [
                { label: "Issued credentials", value: stats.issued },
                { label: "Valid credentials", value: stats.valid },
                { label: "Revoked credentials", value: stats.revoked },
                { label: "Issued in reporting period", value: stats.issued_in_window, previous: stats.issued_previous_period },
                { label: "Stored verification lookups", value: Number(stats.verification_lookups) },
                { label: "Queued or processing batches", value: batches
                    .filter((row) => ["queued", "processing"].includes(row.status))
                    .reduce((total, row) => total + row.count, 0) },
            ],
            charts: [
                trend,
                { title: "Generation outcomes by batch creation date (UTC)", type: "stacked_bar", labels: generation.map((r) => r.day),
                    series: [{ name: "Generated", values: generation.map((r) => r.generated) },
                        { name: "Failed", values: generation.map((r) => r.failed) }] },
                distribution("Issuance by organization (top 15)", "horizontal_bar", "Issued", issuers),
                { title: "Finalized batch elapsed time", type: "histogram", labels: ["Under 1 min", "1–4 min", "5–14 min", "15+ min"],
                    series: [{ name: "Batches", values: [durations.fast, durations.medium, durations.slow, durations.extended] }] },
                { title: "Award categories in reporting period (top 20)", type: "pie", labels: categories.map((r) => r.category),
                    series: [{ name: "Issued", values: categories.map((r) => r.count) }] },
                { title: "Generation batches by current state", type: "bar", labels: batches.map((r) => r.status),
                    series: [{ name: "Batches", values: batches.map((r) => r.count) }] },
            ],
            unavailable: ["Historical verification lookup outcomes", "Delivery outcomes", "Per-recipient processing duration"],
        };
    },
    async detail(db, id) {
        if (id.startsWith("job:")) {
            const batchId = id.slice(4);
            if (!uuid.test(batchId)) return null;
            const batch = (await db.query(`
                SELECT b.title, b.status, b.issuance_source, b.total_recipients,
                       b.successful_count, b.failed_count, b.created_at::text, b.updated_at::text,
                       b.club_id, b.event_id, vc.name AS issuer
                FROM public.certificate_batches b
                JOIN public.verified_clubs vc ON vc.id = b.club_id
                WHERE b.id = $1::uuid
            `, [batchId])).rows[0];
            if (!batch) return null;

            const links: Detail["links"] = [{ label: "Issuing club", path: `/admin/clubs/${batch.club_id}` }];
            if (batch.event_id) links.push({ label: "Event", path: `/admin/events/${batch.event_id}` });
            return {
                title: batch.title, status: batch.status, version: batch.updated_at, links, actions: [],
                tabs: [{ title: "Generation", rows: [{
                    "Batch ID": batchId, "Issuing organization": batch.issuer, Source: batch.issuance_source,
                    Targets: batch.total_recipients, Generated: batch.successful_count, Failed: batch.failed_count,
                    Created: batch.created_at, Updated: batch.updated_at,
                }] }],
            };
        }
        if (!uuid.test(id)) return null;
        const cert = (await db.query(`
            SELECT c.title, ${certificateStatusSql} AS status, ${certificateReviewVersionSql} AS review_version,
                   COALESCE(c.version, 1) AS version, c.credential_code, c.certificate_type,
                   c.issue_date::text, c.updated_at::text, c.sha256_hash, c.user_id, c.team_id,
                   c.revoked_at::text, c.verification_count, c.last_verified_at::text,
                   c.club_id, vc.name AS issuer, c.event_id, e.title AS event_title,
                   ct.name AS template, c.template_version, c.batch_id, c.reissued_from_id, c.superseded_by_id,
                   CASE WHEN jsonb_typeof(c.recipient_snapshot #> '{award,position}') IN ('number','string')
                        THEN LEFT(c.recipient_snapshot #>> '{award,position}', 120) END AS award_position
            FROM public.club_certificates c
            JOIN public.verified_clubs vc ON vc.id = c.club_id
            LEFT JOIN public.club_events e ON e.id = c.event_id
            LEFT JOIN public.certificate_templates ct ON ct.id = c.template_id
            WHERE c.id = $1::uuid
        `, [id])).rows[0];
        if (!cert) return null;
        const history = (await db.query(`
            SELECT action AS "Action", created_at::text AS "Occurred"
            FROM public.certificate_audit_logs
            WHERE entity_type = 'club_certificate' AND entity_id = $1
            ORDER BY created_at DESC, id DESC LIMIT 30
        `, [id])).rows;
        const links: Detail["links"] = [
            { label: "Issuing club", path: `/admin/clubs/${cert.club_id}` },
            { label: "Public credential verification", path: `/certifications/verify/${encodeURIComponent(cert.credential_code)}` },
        ];
        if (cert.user_id) links.push({ label: "Recipient account", path: `/admin/users/personal/${cert.user_id}` });
        if (cert.event_id) links.push({ label: "Event", path: `/admin/events/${cert.event_id}` });
        if (cert.batch_id) links.push({ label: "Issuance batch", path: `/admin/certificates/records/job:${cert.batch_id}` });
        if (cert.reissued_from_id) links.push({ label: "Previous credential", path: `/admin/certificates/${cert.reissued_from_id}` });
        if (cert.superseded_by_id) links.push({ label: "Replacement credential", path: `/admin/certificates/${cert.superseded_by_id}` });

        return {
            title: cert.title, status: cert.status, version: cert.review_version, links,
            tabs: [
                { title: "Overview", rows: [{
                    "Credential code": cert.credential_code, "Award category": cert.certificate_type,
                    "Award position": cert.award_position, Issued: cert.issue_date, Version: cert.version,
                    "Issuing organization": cert.issuer, "Recipient account": cert.user_id,
                    "Recipient team": cert.team_id, Event: cert.event_title,
                }] },
                { title: "Generation", rows: [{
                    Template: cert.template, "Template version": cert.template_version, "Batch ID": cert.batch_id,
                    "Document SHA-256": cert.sha256_hash,
                }] },
                { title: "Verification history", rows: [{
                    "Recorded verification lookups": cert.verification_count, "Last verified": cert.last_verified_at,
                }] },
                { title: "Revocation history", rows: cert.revoked_at ? [{ Revoked: cert.revoked_at }] : [] },
                { title: "Issuance history", rows: history },
            ],
            actions: cert.status === "valid" ? [{
                id: "revoke", label: "Revoke certificate",
                impact: "Public verification will immediately report this credential as revoked. The issued record and document are retained. Revocation is irreversible.",
            }] : [],
        };
    },
    async act(db, id, action, input) {
        if (action !== "revoke" || !uuid.test(id)) throw new ManagementError(404, "Unknown certificate operation.");
        const result = await revokeIssuedCertificate(db, {
            id, publicReason: "This credential was revoked by Orbix.", expectedVersion: input.version,
        });
        if (!result) throw new ManagementError(409, "Certificate changed or is no longer valid. Refresh before reviewing.");
        await db.query(`
            INSERT INTO public.certificate_audit_logs (club_id, action, entity_type, entity_id)
            VALUES ($1, 'CERTIFICATE_REVOKED', 'club_certificate', $2)
        `, [result.clubId, id]);
        return "Certificate revoked. Public verification now reports it as revoked.";
    },
};
