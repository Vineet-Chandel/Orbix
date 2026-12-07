import { query as defaultQuery } from "../../database/client.js";
import redis from "../../redis/client.js";
import { CertificatePdfService } from "./certificatePdfService.js";
import { CertificatePreviewService } from "./certificatePreviewService.js";
import { certificateStatusSql } from "./certificateRevocation.js";
import { CertificateTemplateService } from "./certificateTemplateService.js";
import { buildPublicVerificationUrl, normalizeVerificationIdentifier } from "./publicVerificationUrl.js";
import type { CertificateDesign, DynamicDataSnapshot } from "../../types/certificateStudio.js";

export type PublicCertificationStatus = "valid" | "revoked" | "expired" | "superseded";

export interface PublicCertificationDto {
    verificationId: string;
    credentialCode: string;
    title: string;
    certificateType: string;
    achievement: string;
    description: string;
    issueDate: string;
    expiryDate: string | null;
    status: PublicCertificationStatus;
    version: number;
    recipient: {
        displayName: string;
        isTeam: boolean;
        teamName: string | null;
        teamMembers?: Array<{
            name: string;
            role?: string;
            customPosition?: string;
            isCaptain?: boolean;
        }>;
    };
    issuer: {
        name: string;
        slug: string;
        collegeName: string;
        logoUrl: string;
        signerName: string;
        signerRole: string;
    };
    event: {
        title: string;
        date: string | null;
    } | null;
    revocationReason: string | null;
    revokedAt: string | null;
    supersededBy: {
        verificationId: string;
        credentialCode: string;
        issueDate: string;
        version: number;
    } | null;
    reissuedFrom: {
        verificationId: string;
        credentialCode: string;
        issueDate: string;
        version: number;
    } | null;
    sha256Hash: string | null;
    verificationCount: number;
    lastVerifiedAt: string | null;
    downloadAvailable: boolean;
    previewAvailable: boolean;
    downloadPath: string | null;
    previewPath: string | null;
    signingMetadata: {
        algorithm: string;
        infrastructure: string;
        isAsymmetricKms: boolean;
        kmsKeyId?: string;
    };
}

export interface PublicCertificationVerificationResult {
    ok: boolean;
    httpStatus: number;
    verified: boolean;
    status: PublicCertificationStatus | "not_found" | "invalid_input";
    message: string;
    certificate?: PublicCertificationDto;
}

export interface DbQueryExecutor {
    query: (text: string, params?: any[]) => Promise<{ rows: any[]; rowCount?: number | null }>;
}

const EXCLUDED_UNISSUED_STATUSES = new Set(["draft", "pending", "cancelled", "deleted", "void"]);

/**
 * Sanitizes a download filename so it contains only safe ASCII filename characters.
 */
export function sanitizeCertificateDownloadFilename(identifier: string): string {
    const cleaned = String(identifier || "certificate")
        .replace(/[^A-Za-z0-9._-]+/g, "-")
        .replace(/-+/g, "-")
        .replace(/^-+|-+$/g, "")
        .slice(0, 64);
    const stem = cleaned || "certificate";
    return `orbix-certificate-${stem}.pdf`;
}

function resolveStatusFromRow(row: any): PublicCertificationStatus | null {
    const rawStatus = typeof row?.status === "string" ? row.status.trim().toLowerCase() : "";
    if (EXCLUDED_UNISSUED_STATUSES.has(rawStatus)) {
        return null;
    }
    const computed = typeof row?.computedStatus === "string" ? row.computedStatus.trim().toLowerCase() : "";
    if (computed === "superseded" || rawStatus === "superseded") return "superseded";
    if (computed === "revoked" || row?.isRevoked || rawStatus === "revoked") return "revoked";
    if (computed === "expired" || rawStatus === "expired") return "expired";
    if (row?.expiresAt) {
        const expMs = new Date(row.expiresAt).getTime();
        if (Number.isFinite(expMs) && expMs <= Date.now()) return "expired";
    }
    return "valid";
}

function statusMessage(status: PublicCertificationStatus): string {
    switch (status) {
        case "valid":
            return "This certificate has been verified against official Orbix issuance records.";
        case "revoked":
            return "This certificate has been revoked by the issuing authority and is no longer valid.";
        case "expired":
            return "This certificate has passed its validity expiration date and is no longer active.";
        case "superseded":
            return "This certificate has been superseded by an updated version issued by the authority.";
    }
}

function buildSanitizedTeamInfo(row: any): PublicCertificationDto["recipient"] {
    const isTeam = Boolean(row.teamId || row.recipientType === "team" || row.metadata?.isTeam);
    const rawTeam = row.recipientSnapshot?.team;
    const rawMembers = Array.isArray(rawTeam?.memberSnapshot) ? rawTeam.memberSnapshot : [];
    const teamMembers = isTeam && rawMembers.length > 0
        ? rawMembers.map((m: any) => ({
              name: String(m?.name || m?.userName || "Team Member"),
              ...(m?.role || m?.teamRole ? { role: String(m.role || m.teamRole) } : {}),
              ...(m?.customPosition ? { customPosition: String(m.customPosition) } : {}),
              ...(m?.isCaptain ||
              String(m?.role || "").toLowerCase().includes("captain") ||
              String(m?.role || "").toLowerCase().includes("lead")
                  ? { isCaptain: true }
                  : {}),
          }))
        : undefined;

    return {
        displayName: String(row.recipientName || rawTeam?.name || rawTeam?.teamName || "Certificate Recipient"),
        isTeam,
        teamName: isTeam ? String(rawTeam?.teamName || rawTeam?.name || row.recipientName || "") || null : null,
        ...(teamMembers ? { teamMembers } : {}),
    };
}

function buildDesignAndSnapshot(row: any): {
    designPromise: Promise<CertificateDesign>;
    snapshot: DynamicDataSnapshot;
} {
    const publicId = String(row.publicVerificationId || row.credentialCode);
    const verificationUrl = buildPublicVerificationUrl(publicId);

    const designPromise = (async () => {
        let design: any = row.designSnapshot;
        if (!design || !Array.isArray(design.elements) || design.elements.length === 0) {
            const sysList = await CertificateTemplateService.getTemplates(row.clubId);
            design = sysList.systemTemplates[0]?.design;
        }
        return (design || { page: { orientation: "landscape", width: 842, height: 595 }, elements: [] }) as CertificateDesign;
    })();

    const existingSnapshot = row.recipientSnapshot;
    const snapshot: DynamicDataSnapshot =
        existingSnapshot && existingSnapshot.recipient
            ? {
                  ...existingSnapshot,
                  recipient: {
                      ...existingSnapshot.recipient,
                      // Strip private email before embedding into rendered output metadata
                      email: undefined,
                  },
                  certificate: {
                      ...existingSnapshot.certificate,
                      credentialCode: row.credentialCode,
                      publicVerificationId: row.publicVerificationId || undefined,
                      verificationUrl,
                  },
              }
            : {
                  recipient: {
                      id: "",
                      name: String(row.recipientName || "Recipient"),
                      username: "",
                      collegeName: row.collegeName || undefined,
                  },
                  event: row.eventTitle
                      ? {
                            title: String(row.eventTitle),
                            date: row.eventDate ? new Date(row.eventDate).toLocaleDateString() : undefined,
                        }
                      : undefined,
                  club: {
                      id: String(row.clubId || ""),
                      name: String(row.clubName || "Orbix Issuing Organization"),
                      slug: String(row.clubSlug || "orbix"),
                      collegeName: String(row.collegeName || "Campus Organization"),
                      logoUrl: row.clubLogoUrl || undefined,
                  },
                  award: {
                      title: String(row.title || "Certificate"),
                      type: String(row.certificateType || "achievement"),
                      description: String(row.description || ""),
                  },
                  certificate: {
                      credentialCode: String(row.credentialCode),
                      publicVerificationId: row.publicVerificationId || undefined,
                      issueDate: new Date(row.issueDate).toLocaleDateString("en-US", {
                          year: "numeric",
                          month: "long",
                          day: "numeric",
                      }),
                      verificationUrl,
                      signerName: String(row.signerName || row.clubName || "Issuing Authority"),
                      signerRole: String(row.signerRole || "Authorized Signatory"),
                  },
              };

    return { designPromise, snapshot };
}

export class PublicCertificationService {
    /**
     * Fetches an authoritative public certificate verification record by public_verification_id or credential_code.
     * Strictly returns non-PII whitelisted public fields only.
     */
    static async verifyByIdentifier(
        rawIdentifier: unknown,
        deps: { db?: DbQueryExecutor | undefined } = {}
    ): Promise<PublicCertificationVerificationResult> {
        const normalized = normalizeVerificationIdentifier(rawIdentifier);
        if (!normalized.valid) {
            return {
                ok: false,
                httpStatus: 400,
                verified: false,
                status: "invalid_input",
                message: normalized.reason || "Invalid certificate verification identifier.",
            };
        }

        const execQuery = deps.db?.query ?? defaultQuery;
        const cleanId = normalized.value;

        const certRes = await execQuery(
            `SELECT
                c.id,
                c.credential_code AS "credentialCode",
                c.public_verification_id AS "publicVerificationId",
                c.title,
                c.certificate_type AS "certificateType",
                c.recipient_name AS "recipientName",
                c.recipient_type AS "recipientType",
                COALESCE(c.description, '') AS "description",
                c.signer_name AS "signerName",
                c.signer_role AS "signerRole",
                c.issue_date AS "issueDate",
                c.expires_at AS "expiresAt",
                c.sha256_hash AS "sha256Hash",
                c.status,
                ${certificateStatusSql} AS "computedStatus",
                COALESCE(c.is_revoked, false) AS "isRevoked",
                c.revocation_reason AS "revocationReason",
                c.revoked_at AS "revokedAt",
                COALESCE(c.version, 1) AS "version",
                COALESCE(c.verification_count, 0) AS "verificationCount",
                c.last_verified_at AS "lastVerifiedAt",
                c.team_id AS "teamId",
                c.recipient_snapshot AS "recipientSnapshot",
                c.metadata,
                c.superseded_by_id AS "supersededById",
                c.reissued_from_id AS "reissuedFromId",
                c.kms_key_id AS "kmsKeyId",
                c.kms_signature AS "kmsSignature",
                c.digital_signature_algorithm AS "digitalSignatureAlgorithm",
                vc.id AS "clubId",
                vc.name AS "clubName",
                vc.slug AS "clubSlug",
                COALESCE(vc.logo_url, '') AS "clubLogoUrl",
                COALESCE(vc.college_name, 'Campus Organization') AS "collegeName",
                e.title AS "eventTitle",
                e.starts_at AS "eventDate"
             FROM public.club_certificates c
             JOIN public.verified_clubs vc ON vc.id = c.club_id
             LEFT JOIN public.club_events e ON e.id = c.event_id
             WHERE c.public_verification_id = $1
                OR LOWER(c.credential_code) = LOWER($1)
             LIMIT 1;`,
            [cleanId]
        );

        if (!certRes.rows[0]) {
            return {
                ok: false,
                httpStatus: 404,
                verified: false,
                status: "not_found",
                message: "No certificate matching this verification identifier was found in Orbix records.",
            };
        }

        const row = certRes.rows[0];
        const status = resolveStatusFromRow(row);
        if (!status) {
            return {
                ok: false,
                httpStatus: 404,
                verified: false,
                status: "not_found",
                message: "This certificate is not publicly issued.",
            };
        }

        let updatedCount = Number(row.verificationCount || 0);
        let updatedLastVerifiedAt = row.lastVerifiedAt ? new Date(row.lastVerifiedAt).toISOString() : null;

        try {
            const countRes = await execQuery(
                `UPDATE public.club_certificates
                 SET verification_count = COALESCE(verification_count, 0) + 1,
                     last_verified_at = NOW()
                 WHERE id = $1
                 RETURNING verification_count AS "verificationCount", last_verified_at AS "lastVerifiedAt";`,
                [row.id]
            );
            if (countRes.rows[0]) {
                updatedCount = Number(countRes.rows[0].verificationCount ?? updatedCount);
                updatedLastVerifiedAt = countRes.rows[0].lastVerifiedAt
                    ? new Date(countRes.rows[0].lastVerifiedAt).toISOString()
                    : updatedLastVerifiedAt;
            }
        } catch {
            // Do not fail public verification reads on counter increment issues
        }

        let supersededBy: PublicCertificationDto["supersededBy"] = null;
        if (row.supersededById) {
            const supRes = await execQuery(
                `SELECT credential_code AS "credentialCode",
                        public_verification_id AS "publicVerificationId",
                        issue_date AS "issueDate",
                        COALESCE(version, 1) AS "version"
                 FROM public.club_certificates
                 WHERE id = $1
                 LIMIT 1;`,
                [row.supersededById]
            );
            const sup = supRes.rows[0];
            if (sup) {
                supersededBy = {
                    verificationId: sup.publicVerificationId || sup.credentialCode,
                    credentialCode: sup.credentialCode,
                    issueDate: new Date(sup.issueDate).toISOString(),
                    version: Number(sup.version || 1),
                };
            }
        }

        let reissuedFrom: PublicCertificationDto["reissuedFrom"] = null;
        if (row.reissuedFromId) {
            const reRes = await execQuery(
                `SELECT credential_code AS "credentialCode",
                        public_verification_id AS "publicVerificationId",
                        issue_date AS "issueDate",
                        COALESCE(version, 1) AS "version"
                 FROM public.club_certificates
                 WHERE id = $1
                 LIMIT 1;`,
                [row.reissuedFromId]
            );
            const re = reRes.rows[0];
            if (re) {
                reissuedFrom = {
                    verificationId: re.publicVerificationId || re.credentialCode,
                    credentialCode: re.credentialCode,
                    issueDate: new Date(re.issueDate).toISOString(),
                    version: Number(re.version || 1),
                };
            }
        }

        const publicId = String(row.publicVerificationId || row.credentialCode);
        const encodedRouteId = encodeURIComponent(publicId);
        const hasKms = Boolean(process.env.AWS_KMS_KEY_ID && row.kmsSignature);
        const isDownloadable = status === "valid";
        const isPreviewable = status !== "revoked";

        const dto: PublicCertificationDto = {
            verificationId: publicId,
            credentialCode: String(row.credentialCode),
            title: String(row.title),
            certificateType: String(row.certificateType || "achievement"),
            achievement: String(row.recipientSnapshot?.award?.position || row.title),
            description: String(row.description || ""),
            issueDate: new Date(row.issueDate).toISOString(),
            expiryDate: row.expiresAt ? new Date(row.expiresAt).toISOString() : null,
            status,
            version: Number(row.version || 1),
            recipient: buildSanitizedTeamInfo(row),
            issuer: {
                name: String(row.clubName),
                slug: String(row.clubSlug),
                collegeName: String(row.collegeName || "Campus Organization"),
                logoUrl: String(row.clubLogoUrl || ""),
                signerName: String(row.signerName || row.clubName),
                signerRole: String(row.signerRole || "Authorized Signatory"),
            },
            event: row.eventTitle
                ? {
                      title: String(row.eventTitle),
                      date: row.eventDate ? new Date(row.eventDate).toISOString() : null,
                  }
                : null,
            revocationReason: status === "revoked" && row.revocationReason ? String(row.revocationReason) : null,
            revokedAt: status === "revoked" && row.revokedAt ? new Date(row.revokedAt).toISOString() : null,
            supersededBy,
            reissuedFrom,
            sha256Hash: row.sha256Hash ? String(row.sha256Hash) : null,
            verificationCount: updatedCount,
            lastVerifiedAt: updatedLastVerifiedAt,
            downloadAvailable: isDownloadable,
            previewAvailable: isPreviewable,
            downloadPath: isDownloadable ? `/api/public/certifications/${encodedRouteId}/download` : null,
            previewPath: isPreviewable ? `/api/public/certifications/${encodedRouteId}/preview` : null,
            signingMetadata: {
                algorithm: row.digitalSignatureAlgorithm || (hasKms ? "ECDSA_SHA_256" : "SHA-256 Digest"),
                infrastructure: hasKms
                    ? "AWS KMS Hardware Security Module (HSM)"
                    : "Orbix SHA-256 Cryptographic Issuance Seal",
                isAsymmetricKms: hasKms,
                ...(hasKms ? { kmsKeyId: String(row.kmsKeyId || process.env.AWS_KMS_KEY_ID) } : {}),
            },
        };

        // Best-effort non-sensitive cache update (never trusted for revocation; DB query above is authoritative)
        if (redis && redis.status === "ready") {
            redis
                .set(`orbix:cert:public_portal:${cleanId.toLowerCase()}`, JSON.stringify({ status, credentialCode: dto.credentialCode }), "EX", 120)
                .catch(() => {});
        }

        return {
            ok: true,
            httpStatus: 200,
            verified: status === "valid",
            status,
            message: statusMessage(status),
            certificate: dto,
        };
    }

    /**
     * Resolves an authoritative certificate PDF for public download, enforcing validity policy.
     */
    static async renderAuthorizedDownload(
        rawIdentifier: unknown,
        deps: {
            db?: DbQueryExecutor | undefined;
            renderPdf?: typeof CertificatePdfService.renderCertificatePdf | undefined;
        } = {}
    ): Promise<
        | { ok: true; pdfBuffer: Buffer; sha256Hash: string; filename: string }
        | { ok: false; httpStatus: number; message: string }
    > {
        const normalized = normalizeVerificationIdentifier(rawIdentifier);
        if (!normalized.valid) {
            return {
                ok: false,
                httpStatus: 400,
                message: normalized.reason || "Invalid certificate identifier.",
            };
        }

        const execQuery = deps.db?.query ?? defaultQuery;
        const cleanId = normalized.value;

        const certRes = await execQuery(
            `SELECT
                c.id,
                c.club_id AS "clubId",
                c.title,
                c.certificate_type AS "certificateType",
                c.recipient_name AS "recipientName",
                c.credential_code AS "credentialCode",
                c.public_verification_id AS "publicVerificationId",
                c.signer_name AS "signerName",
                c.signer_role AS "signerRole",
                c.issue_date AS "issueDate",
                c.expires_at AS "expiresAt",
                c.status,
                ${certificateStatusSql} AS "computedStatus",
                COALESCE(c.is_revoked, false) AS "isRevoked",
                c.design_snapshot AS "designSnapshot",
                c.recipient_snapshot AS "recipientSnapshot",
                c.description,
                vc.name AS "clubName",
                vc.slug AS "clubSlug",
                COALESCE(vc.college_name, 'Campus Organization') AS "collegeName",
                COALESCE(vc.logo_url, '') AS "clubLogoUrl",
                e.title AS "eventTitle",
                e.starts_at AS "eventDate"
             FROM public.club_certificates c
             JOIN public.verified_clubs vc ON vc.id = c.club_id
             LEFT JOIN public.club_events e ON e.id = c.event_id
             WHERE c.public_verification_id = $1
                OR LOWER(c.credential_code) = LOWER($1)
             LIMIT 1;`,
            [cleanId]
        );

        const row = certRes.rows[0];
        if (!row) {
            return { ok: false, httpStatus: 404, message: "Certificate not found." };
        }

        const status = resolveStatusFromRow(row);
        if (!status) {
            return { ok: false, httpStatus: 404, message: "Certificate not found." };
        }
        if (status === "revoked") {
            return {
                ok: false,
                httpStatus: 403,
                message: "This certificate has been revoked and downloads are disabled.",
            };
        }
        if (status !== "valid") {
            return {
                ok: false,
                httpStatus: 403,
                message:
                    status === "superseded"
                        ? "This certificate has been superseded. Please download the latest version."
                        : "This certificate has expired and is no longer available for download.",
            };
        }

        const { designPromise, snapshot } = buildDesignAndSnapshot(row);
        const design = await designPromise;
        const pdfRenderer = deps.renderPdf ?? CertificatePdfService.renderCertificatePdf.bind(CertificatePdfService);
        const rendered = await pdfRenderer(design, snapshot);

        return {
            ok: true,
            pdfBuffer: rendered.pdfBuffer,
            sha256Hash: rendered.sha256Hash,
            filename: sanitizeCertificateDownloadFilename(row.credentialCode || row.publicVerificationId || "certificate"),
        };
    }

    /**
     * Resolves an authoritative sanitized SVG preview for non-revoked issued certificates.
     */
    static async renderAuthorizedPreview(
        rawIdentifier: unknown,
        deps: {
            db?: DbQueryExecutor | undefined;
            renderSvg?: typeof CertificatePreviewService.renderCertificateSvg | undefined;
        } = {}
    ): Promise<
        | { ok: true; svg: string }
        | { ok: false; httpStatus: number; message: string }
    > {
        const normalized = normalizeVerificationIdentifier(rawIdentifier);
        if (!normalized.valid) {
            return {
                ok: false,
                httpStatus: 400,
                message: normalized.reason || "Invalid certificate identifier.",
            };
        }

        const execQuery = deps.db?.query ?? defaultQuery;
        const cleanId = normalized.value;

        const certRes = await execQuery(
            `SELECT
                c.id,
                c.club_id AS "clubId",
                c.title,
                c.certificate_type AS "certificateType",
                c.recipient_name AS "recipientName",
                c.credential_code AS "credentialCode",
                c.public_verification_id AS "publicVerificationId",
                c.signer_name AS "signerName",
                c.signer_role AS "signerRole",
                c.issue_date AS "issueDate",
                c.expires_at AS "expiresAt",
                c.status,
                ${certificateStatusSql} AS "computedStatus",
                COALESCE(c.is_revoked, false) AS "isRevoked",
                c.design_snapshot AS "designSnapshot",
                c.recipient_snapshot AS "recipientSnapshot",
                c.description,
                vc.name AS "clubName",
                vc.slug AS "clubSlug",
                COALESCE(vc.college_name, 'Campus Organization') AS "collegeName",
                COALESCE(vc.logo_url, '') AS "clubLogoUrl",
                e.title AS "eventTitle",
                e.starts_at AS "eventDate"
             FROM public.club_certificates c
             JOIN public.verified_clubs vc ON vc.id = c.club_id
             LEFT JOIN public.club_events e ON e.id = c.event_id
             WHERE c.public_verification_id = $1
                OR LOWER(c.credential_code) = LOWER($1)
             LIMIT 1;`,
            [cleanId]
        );

        const row = certRes.rows[0];
        if (!row) {
            return { ok: false, httpStatus: 404, message: "Certificate not found." };
        }

        const status = resolveStatusFromRow(row);
        if (!status) {
            return { ok: false, httpStatus: 404, message: "Certificate not found." };
        }
        if (status === "revoked") {
            return {
                ok: false,
                httpStatus: 403,
                message: "Preview unavailable for revoked certificates.",
            };
        }

        const { designPromise, snapshot } = buildDesignAndSnapshot(row);
        const design = await designPromise;
        const svgRenderer = deps.renderSvg ?? CertificatePreviewService.renderCertificateSvg.bind(CertificatePreviewService);
        const svg = await svgRenderer(design, snapshot, { blurred: false });

        return { ok: true, svg };
    }
}
