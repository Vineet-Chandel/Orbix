/**
 * Certificate Studio Template Management Service
 * Phase 2, Phase 4 & Phase 8 Implementation
 */
import { query } from "../../database/client.js";
import redis from "../../redis/client.js";
import { createReadThroughCache } from "../../redis/cache/readThroughCache.js";
import { invalidateClubTemplateUsedCache } from "./certificateTemplateDiscovery.js";
import { SYSTEM_CERTIFICATE_TEMPLATES } from "./systemCertificateTemplates.js";
import type { CertificateDesign, CertificateTemplateRecord } from "../../types/certificateStudio.js";

const templateCache = createReadThroughCache(redis, 75);
const KNOWN_TEMPLATE_CATEGORIES = ["all", "event", "achievement", "recognition", "team", "academic"] as const;
const SYSTEM_TEMPLATES_TTL_SECONDS = 3600;
const CLUB_TEMPLATES_TTL_SECONDS = 300;

let systemSeedInFlight: Promise<void> | null = null;
let systemTemplatesSeeded = false;

function normalizeCategory(category?: string): string {
    const trimmed = category?.trim();
    return trimmed && trimmed.length > 0 ? trimmed : "all";
}

function systemCacheKey(category?: string): string {
    return `orbix:cert:system_templates:v2:${normalizeCategory(category)}`;
}

function clubCacheKey(clubId: string, category?: string): string {
    return `orbix:cert:club_templates:v2:${clubId}:${normalizeCategory(category)}`;
}

function formatTemplateRow(r: any): CertificateTemplateRecord {
    const design = typeof r.design === "string" ? JSON.parse(r.design) : r.design;
    const orientation = r.orientation || "landscape";
    const pWidth = r.page_width || 842;
    const pHeight = r.page_height || 595;
    const sizeLabel =
        pWidth === 842 || pHeight === 842
            ? "A4"
            : pWidth === 792 || pHeight === 792
            ? "US Letter"
            : "Custom";

    return {
        id: r.id,
        clubId: r.club_id,
        ownerClubName: r.owner_club_name || (r.is_system ? "Orbix Official" : "Your Club"),
        creatorName: r.creator_name || (r.is_system ? "Orbix Design Senate" : "Club Staff"),
        usageCount: Number(r.usage_count) || 0,
        pageSizeLabel: `${pWidth} × ${pHeight} pt (${sizeLabel})`,
        isSystem: r.is_system,
        name: r.name,
        category: r.category,
        subcategory: design?.subcategory || r.category,
        style: design?.style || "classic",
        aspectRatio: design?.aspectRatio || (orientation === "portrait" ? "1:1.414 (A4)" : "1.414:1 (A4)"),
        design,
        backgroundAssetUrl: r.background_asset_url,
        backgroundFit: r.background_fit || "cover",
        orientation,
        pageWidth: pWidth,
        pageHeight: pHeight,
        version: r.version,
        status: r.status,
        thumbnailUrl: r.thumbnail_url,
        createdBy: r.created_by,
        createdAt: r.created_at,
        updatedAt: r.updated_at,
    };
}

export class CertificateTemplateService {
    private static async ensureSystemTemplatesSeeded(): Promise<void> {
        if (systemTemplatesSeeded) return;
        if (systemSeedInFlight) return systemSeedInFlight;
        systemSeedInFlight = this.seedSystemTemplates()
            .then(() => {
                systemTemplatesSeeded = true;
            })
            .finally(() => {
                systemSeedInFlight = null;
            });
        return systemSeedInFlight;
    }

    /**
     * Seeds system templates into the database if missing or changed
     */
    static async seedSystemTemplates(): Promise<void> {
        const existingRes = await query(
            `SELECT id, name, category, orientation, page_width, page_height, design
             FROM certificate_templates
             WHERE is_system = true;`
        );
        const existingByName = new Map<string, any>();
        for (const row of existingRes.rows) {
            existingByName.set(row.name, row);
        }

        let mutated = false;
        for (const tmpl of SYSTEM_CERTIFICATE_TEMPLATES) {
            const existing = existingByName.get(tmpl.name);
            const serializedDesign = JSON.stringify(tmpl.design);

            if (!existing) {
                mutated = true;
                await query(
                    `INSERT INTO certificate_templates (
                        club_id, is_system, name, category, design, background_fit,
                        orientation, page_width, page_height, version, status
                    ) VALUES (
                        NULL, true, $1, $2, $3::jsonb, $4, $5, $6, $7, 1, 'published'
                    );`,
                    [
                        tmpl.name,
                        tmpl.category,
                        serializedDesign,
                        tmpl.backgroundFit || "cover",
                        tmpl.orientation,
                        tmpl.pageWidth,
                        tmpl.pageHeight,
                    ]
                );
            } else {
                const existingDesign =
                    typeof existing.design === "string"
                        ? existing.design
                        : JSON.stringify(existing.design);
                const changed =
                    existing.category !== tmpl.category ||
                    existing.orientation !== tmpl.orientation ||
                    Number(existing.page_width) !== Number(tmpl.pageWidth) ||
                    Number(existing.page_height) !== Number(tmpl.pageHeight) ||
                    existingDesign !== serializedDesign;

                if (changed) {
                    mutated = true;
                    await query(
                        `UPDATE certificate_templates SET
                            category = $1,
                            design = $2::jsonb,
                            orientation = $3,
                            page_width = $4,
                            page_height = $5,
                            updated_at = NOW()
                        WHERE id = $6;`,
                        [
                            tmpl.category,
                            serializedDesign,
                            tmpl.orientation,
                            tmpl.pageWidth,
                            tmpl.pageHeight,
                            existing.id,
                        ]
                    );
                }
            }
        }

        systemTemplatesSeeded = true;

        // Invalidate Redis system templates cache only when rows actually changed
        if (mutated && redis && redis.status === "ready") {
            try {
                const keys = [
                    ...KNOWN_TEMPLATE_CATEGORIES.map((cat) => systemCacheKey(cat)),
                    ...KNOWN_TEMPLATE_CATEGORIES.map((cat) => `orbix:cert:system_templates:branded:${cat}`),
                ];
                await redis.del(...keys);
            } catch {
                // Ignore cache invalidation error
            }
        }
    }

    static async invalidateClubTemplatesCache(clubId: string, extraCategory?: string): Promise<void> {
        if (!redis || redis.status !== "ready") return;
        try {
            const categories = new Set<string>(KNOWN_TEMPLATE_CATEGORIES);
            if (extraCategory) categories.add(normalizeCategory(extraCategory));
            const keys = [...categories].map((cat) => clubCacheKey(clubId, cat));
            await redis.del(...keys);
        } catch {
            // Non-fatal cache invalidation failure
        }
    }

    /**
     * Lists official system templates with Redis read-through caching
     */
    static async getSystemTemplates(filterCategory?: string): Promise<CertificateTemplateRecord[]> {
        const normalizedCategory = normalizeCategory(filterCategory);
        return templateCache(systemCacheKey(normalizedCategory), SYSTEM_TEMPLATES_TTL_SECONDS, async () => {
            await this.ensureSystemTemplatesSeeded();

            let sysQuery = `
                SELECT
                    t.*,
                    'Orbix Official' AS owner_club_name,
                    'Orbix Design Senate' AS creator_name,
                    COALESCE(uc.usage_count, 0) AS usage_count
                FROM certificate_templates t
                LEFT JOIN (
                    SELECT template_id, COUNT(*)::int AS usage_count
                    FROM club_certificates
                    WHERE template_id IS NOT NULL
                    GROUP BY template_id
                ) uc ON uc.template_id = t.id
                WHERE t.is_system = true AND t.status = 'published'`;
            const sysParams: any[] = [];
            if (normalizedCategory !== "all") {
                sysParams.push(normalizedCategory);
                sysQuery += ` AND t.category = $1`;
            }
            sysQuery += ` ORDER BY t.created_at ASC;`;

            const sysRes = await query(sysQuery, sysParams);
            return sysRes.rows.map(formatTemplateRow);
        });
    }

    /**
     * Lists club-owned templates with Redis read-through caching
     */
    static async getClubTemplates(clubId: string, filterCategory?: string): Promise<CertificateTemplateRecord[]> {
        const normalizedCategory = normalizeCategory(filterCategory);
        return templateCache(clubCacheKey(clubId, normalizedCategory), CLUB_TEMPLATES_TTL_SECONDS, async () => {
            let clubQuery = `
                SELECT
                    t.*,
                    COALESCE(vc.name, 'Your Club') AS owner_club_name,
                    COALESCE(TRIM(CONCAT(u.firstname, ' ', COALESCE(u.lastname, ''))), u.username, 'Club Staff') AS creator_name,
                    COALESCE(uc.usage_count, 0) AS usage_count
                FROM certificate_templates t
                LEFT JOIN verified_clubs vc ON vc.id = t.club_id
                LEFT JOIN users u ON u.id = t.created_by
                LEFT JOIN (
                    SELECT template_id, COUNT(*)::int AS usage_count
                    FROM club_certificates
                    WHERE club_id = $1 AND template_id IS NOT NULL
                    GROUP BY template_id
                ) uc ON uc.template_id = t.id
                WHERE t.club_id = $1 AND t.status != 'archived'`;
            const clubParams: any[] = [clubId];
            if (normalizedCategory !== "all") {
                clubParams.push(normalizedCategory);
                clubQuery += ` AND t.category = $2`;
            }
            clubQuery += ` ORDER BY t.updated_at DESC, t.id;`;

            const clubRes = await query(clubQuery, clubParams);
            return clubRes.rows.map(formatTemplateRow);
        });
    }

    /**
     * Lists templates: system templates and club-specific templates
     */
    static async getTemplates(clubId: string, filterCategory?: string): Promise<{
        systemTemplates: CertificateTemplateRecord[];
        clubTemplates: CertificateTemplateRecord[];
    }> {
        const [systemTemplates, clubTemplates] = await Promise.all([
            this.getSystemTemplates(filterCategory),
            this.getClubTemplates(clubId, filterCategory),
        ]);

        return {
            systemTemplates,
            clubTemplates,
        };
    }

    /**
     * Fetches a single template by ID
     */
    static async getTemplateById(templateId: string, clubId: string): Promise<CertificateTemplateRecord | null> {
        const res = await query(
            `SELECT
                t.*,
                COALESCE(vc.name, 'Orbix Official') AS owner_club_name,
                COALESCE(TRIM(CONCAT(u.firstname, ' ', COALESCE(u.lastname, ''))), u.username, 'Orbix System') AS creator_name,
                COALESCE((SELECT COUNT(*)::int FROM club_certificates cc WHERE cc.template_id = t.id), 0) AS usage_count
             FROM certificate_templates t
             LEFT JOIN verified_clubs vc ON vc.id = t.club_id
             LEFT JOIN users u ON u.id = t.created_by
             WHERE t.id = $1 AND (t.is_system = true OR t.club_id = $2)
             LIMIT 1;`,
            [templateId, clubId]
        );

        if (!res.rows[0]) return null;
        return formatTemplateRow(res.rows[0]);
    }

    /**
     * Creates a new club template (from scratch, from upload, or duplicated from system)
     */
    static async createTemplate(
        clubId: string,
        userId: string,
        data: {
            name: string;
            category?: string | undefined;
            design: CertificateDesign;
            backgroundAssetUrl?: string | null | undefined;
            backgroundFit?: "cover" | "contain" | "stretch" | undefined;
            orientation?: "landscape" | "portrait" | undefined;
            pageWidth?: number | undefined;
            pageHeight?: number | undefined;
            officialTemplateId?: string | null | undefined;
            starterCopy?: boolean | undefined;
            creationKey?: string | undefined;
            status?: "draft" | "published" | "archived" | undefined;
        }
    ): Promise<CertificateTemplateRecord> {
        const orientation = data.orientation || data.design?.page?.orientation || "landscape";
        const pageWidth = data.pageWidth || (orientation === "portrait" ? 595 : 842);
        const pageHeight = data.pageHeight || (orientation === "portrait" ? 842 : 595);
        const status = data.status || "published";

        const conflictClause = data.starterCopy
            ? `ON CONFLICT (club_id, official_template_id) WHERE is_starter_copy AND status <> 'archived'
               DO UPDATE SET last_used_at = NOW()`
            : `ON CONFLICT (club_id, creation_key) DO UPDATE
               SET creation_key = certificate_templates.creation_key
               WHERE certificate_templates.created_by = EXCLUDED.created_by AND certificate_templates.status <> 'archived'`;
        const insertRes = await query(
            `INSERT INTO certificate_templates (
                club_id, is_system, name, category, design, background_asset_url,
                background_fit, orientation, page_width, page_height, version, status, created_by,
                official_template_id, is_starter_copy, creation_key, last_used_at
            ) VALUES (
                $1, false, $2, $3, $4::jsonb, $5, $6, $7, $8, $9, 1, $10, $11, $12, $13, $14, CASE WHEN $13 THEN NOW() END
            ) ${conflictClause} RETURNING *;`,
            [
                clubId,
                data.name.trim(),
                data.category || "event",
                JSON.stringify(data.design),
                data.backgroundAssetUrl || null,
                data.backgroundFit || "cover",
                orientation,
                pageWidth,
                pageHeight,
                status,
                userId,
                data.officialTemplateId || null,
                data.starterCopy || false,
                data.creationKey || null,
            ]
        );

        const r = insertRes.rows[0];
        if (!r) throw new Error("Template could not be saved.");
        await Promise.all([
            this.invalidateClubTemplatesCache(clubId, r.category),
            invalidateClubTemplateUsedCache(clubId),
        ]);
        return formatTemplateRow(r);
    }

    /**
     * Updates an existing club-owned template
     * Increments version if already used in issuance, ensuring immutability of past credentials
     */
    static async updateTemplate(
        templateId: string,
        clubId: string,
        userId: string,
        data: {
            name?: string;
            category?: string;
            design?: CertificateDesign;
            backgroundAssetUrl?: string | null;
            backgroundFit?: "cover" | "contain" | "stretch";
            status?: "draft" | "published" | "archived";
        }
    ): Promise<CertificateTemplateRecord> {
        const sanitizedName = data.name?.trim().slice(0, 255) || null;
        const sanitizedCategory = data.category?.trim().slice(0, 100) || null;
        const sanitizedDesign = data.design ? JSON.stringify(data.design).replace(/\\u0000/g, "") : null;
        const sanitizedFit =
            data.backgroundFit === "cover" || data.backgroundFit === "contain" || data.backgroundFit === "stretch"
                ? data.backgroundFit
                : null;
        const rawOrientation = data.design?.page?.orientation;
        const sanitizedOrientation =
            rawOrientation === "landscape" || rawOrientation === "portrait" ? rawOrientation : null;
        const rawWidth = data.design?.page?.width;
        const sanitizedWidth =
            typeof rawWidth === "number" && Number.isFinite(rawWidth) && rawWidth > 0 ? Math.round(rawWidth) : null;
        const rawHeight = data.design?.page?.height;
        const sanitizedHeight =
            typeof rawHeight === "number" && Number.isFinite(rawHeight) && rawHeight > 0 ? Math.round(rawHeight) : null;
        const sanitizedStatus =
            data.status === "draft" || data.status === "published" || data.status === "archived"
                ? data.status
                : null;

        const updateRes = await query(
            `UPDATE certificate_templates SET
                name = COALESCE($1, name),
                category = COALESCE($2, category),
                design = COALESCE($3::jsonb, design),
                background_asset_url = COALESCE($4, background_asset_url),
                background_fit = COALESCE($5, background_fit),
                orientation = COALESCE($6, orientation),
                page_width = COALESCE($7, page_width),
                page_height = COALESCE($8, page_height),
                version = version + CASE WHEN $3::jsonb IS DISTINCT FROM design AND $3::jsonb IS NOT NULL AND EXISTS (
                    SELECT 1 FROM club_certificates WHERE template_id = $10
                ) THEN 1 ELSE 0 END,
                status = COALESCE($9::varchar, status),
                updated_at = NOW()
            WHERE id = $10 AND club_id = $11 AND NOT is_system AND (status <> 'archived' OR $9::varchar IS NOT NULL)
            RETURNING *;`,
            [
                sanitizedName,
                sanitizedCategory,
                sanitizedDesign,
                data.backgroundAssetUrl !== undefined ? data.backgroundAssetUrl : null,
                sanitizedFit,
                sanitizedOrientation,
                sanitizedWidth,
                sanitizedHeight,
                sanitizedStatus,
                templateId,
                clubId,
            ]
        );

        const r = updateRes.rows[0];
        if (!r) {
            const existingRes = await query(
                `SELECT club_id, is_system, status FROM certificate_templates WHERE id = $1 LIMIT 1;`,
                [templateId]
            );
            const existing = existingRes.rows[0];
            if (!existing) {
                throw Object.assign(new Error("Template not found."), { statusCode: 404 });
            }
            if (existing.is_system) {
                throw Object.assign(new Error("System templates cannot be modified directly."), { statusCode: 403 });
            }
            if (existing.club_id !== clubId) {
                throw Object.assign(new Error("Access forbidden."), { statusCode: 403 });
            }
            if (existing.status === "archived") {
                throw Object.assign(new Error("Archived templates cannot be modified."), { statusCode: 409 });
            }
            throw Object.assign(new Error("Template not found or cannot be modified."), { statusCode: 404 });
        }
        await Promise.all([
            this.invalidateClubTemplatesCache(clubId, r.category),
            invalidateClubTemplateUsedCache(clubId),
        ]);
        return formatTemplateRow(r);
    }

    /**
     * Duplicates any template (system or club) into a new club-owned editable template
     */
    static async duplicateTemplate(
        sourceTemplateId: string,
        clubId: string,
        userId: string,
        customName?: string,
        reuseOfficial = false,
    ): Promise<CertificateTemplateRecord> {
        const source = await this.getTemplateById(sourceTemplateId, clubId);
        if (!source || source.status === "archived" || (source.isSystem && source.status !== "published")) {
            throw new Error("Source template not found.");
        }

        const lineage = await query("SELECT official_template_id FROM certificate_templates WHERE id = $1;", [source.id]);

        const newName = customName?.trim() || `${source.name} (Copy)`;

        return this.createTemplate(clubId, userId, {
            name: newName,
            category: source.category,
            design: source.design,
            backgroundAssetUrl: source.backgroundAssetUrl,
            backgroundFit: source.backgroundFit,
            orientation: source.orientation,
            pageWidth: source.pageWidth,
            pageHeight: source.pageHeight,
            officialTemplateId: source.isSystem ? source.id : lineage.rows[0]?.official_template_id,
            starterCopy: source.isSystem && reuseOfficial,
        });
    }

    /**
     * Renames a club-owned template
     */
    static async renameTemplate(templateId: string, clubId: string, newName: string): Promise<CertificateTemplateRecord> {
        return this.updateTemplate(templateId, clubId, "", { name: newName.trim() });
    }

    /**
     * Soft archives a club-owned template
     */
    static async archiveTemplate(templateId: string, clubId: string): Promise<void> {
        const delRes = await query(
            `UPDATE certificate_templates SET status = 'archived', updated_at = NOW()
             WHERE id = $1 AND club_id = $2 AND is_system = false RETURNING id;`,
            [templateId, clubId]
        );

        if (!delRes.rows[0]) {
            throw new Error("Template not found or cannot be archived.");
        }
        await Promise.all([
            this.invalidateClubTemplatesCache(clubId),
            invalidateClubTemplateUsedCache(clubId),
        ]);
    }
}
