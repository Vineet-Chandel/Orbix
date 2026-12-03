import type { PoolClient } from 'pg';
import { isDemoProfileHandle, isDemoClubHandle, isSystemReservedHandle } from '../../validators/usernamePolicy.js';
import { EmailDeliveryService } from '../email/emailDeliveryService.js';

export const APPLICATION_TRANSITIONS = {
    pending: ['under_review'],
    under_review: ['needs_information', 'rejected', 'ready_for_promotion'],
    needs_information: ['under_review'],
    ready_for_promotion: ['under_review'],
    rejected: ['under_review'],
    approved: [],
} as const;

export type ApplicationStatus = keyof typeof APPLICATION_TRANSITIONS;

type Application = {
    id: string;
    auth_user_id: string;
    club_name: string;
    club_category: string;
    club_description: string | null;
    college_id: string | null;
    college_name: string;
    college_city: string;
    college_state: string;
    college_country: string;
    club_website_url: string | null;
    club_social_url: string | null;
    contact_email: string;
    contact_person_name: string;
    status: ApplicationStatus;
    version: string;
    college_contact_status: string;
    club_existence_confirmed: boolean;
    college_authorization_confirmed: boolean;
    representative_authority_confirmed: boolean;
};

export class ClubApplicationReviewError extends Error {
    constructor(readonly status: number, message: string) { super(message); }
}

export function generateSlug(text: string): string {
    return text.toLowerCase().trim().replace(/[^\w\s-]/g, "").replace(/[\s_-]+/g, "-").replace(/^-+|-+$/g, "");
}

export function checksComplete(application: Pick<Application, 'college_contact_status' | 'club_existence_confirmed'
    | 'college_authorization_confirmed' | 'representative_authority_confirmed'>): boolean {
    return application.college_contact_status === 'confirmed' && application.club_existence_confirmed
        && application.college_authorization_confirmed && application.representative_authority_confirmed;
}

export async function lockClubApplication(db: PoolClient, id: string): Promise<Application> {
    const { rows: [application] } = await db.query<Application>(`
        SELECT id, auth_user_id, club_name, club_category, club_description, college_id, college_name,
               college_city, college_state, college_country, club_website_url, club_social_url,
               contact_email, contact_person_name, status, updated_at::text AS version, college_contact_status,
               club_existence_confirmed, college_authorization_confirmed, representative_authority_confirmed
        FROM public.club_verification_requests WHERE id = $1 FOR UPDATE
    `, [id]);
    if (!application) throw new ClubApplicationReviewError(404, 'Verification request not found.');
    return application;
}

/** Caller holds the locked application and commits the wider business transaction. */
export async function promoteVerifiedClub(db: PoolClient, application: Application, reviewerId: string | null) {
    if (!['under_review', 'ready_for_promotion'].includes(application.status)) {
        throw new ClubApplicationReviewError(409, 'This application must be under review before promotion.');
    }
    if (!checksComplete(application)) {
        throw new ClubApplicationReviewError(409, 'All four institutional verification checks must be confirmed before promotion.');
    }
    const { rows: [user] } = await db.query(
        `SELECT username FROM public.users WHERE id = $1 AND account_type = 'club' FOR UPDATE`,
        [application.auth_user_id],
    );
    if (!user) throw new ClubApplicationReviewError(409, 'A dedicated club account is required to activate this club.');
    const { rows: [existingClub] } = await db.query(
        `SELECT id FROM public.verified_clubs WHERE auth_user_id = $1`, [application.auth_user_id],
    );
    if (existingClub) throw new ClubApplicationReviewError(409, 'A verified club is already associated with this account.');

    const candidateBase = generateSlug(user.username || application.club_name);
    const base = candidateBase.length < 2 ? 'club' : candidateBase;
    let slug: string | undefined;
    for (let index = 1; index <= 100; index++) {
        const candidate = index === 1 ? base : `${base}-${index}`;
        if (isDemoProfileHandle(candidate) || isDemoClubHandle(candidate) || isSystemReservedHandle(candidate)) continue;
        const { rows } = await db.query(
            `SELECT id FROM public.verified_clubs WHERE lower(slug) = $1 LIMIT 1`, [candidate],
        );
        if (!rows.length) { slug = candidate; break; }
    }
    if (!slug) throw new ClubApplicationReviewError(409, 'No available club address found.');

    const { rows: [club] } = await db.query(`
        INSERT INTO public.verified_clubs (
            auth_user_id, college_id, name, slug, category, college_name,
            college_city, college_state, college_country, short_description,
            about, website_url, social_links, public_email
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
        ON CONFLICT DO NOTHING RETURNING *
    `, [
        application.auth_user_id, application.college_id, application.club_name, slug, application.club_category,
        application.college_name, application.college_city, application.college_state, application.college_country,
        application.club_description,
        application.club_description || `Official chapter of ${application.club_name} at ${application.college_name}.`,
        application.club_website_url,
        JSON.stringify(application.club_social_url ? { website: application.club_website_url, social: application.club_social_url } : {}),
        application.contact_email,
    ]);
    if (!club) throw new ClubApplicationReviewError(409, 'The club identity or address was taken during promotion.');

    await db.query(`
        UPDATE public.club_verification_requests
        SET status = 'approved', verified_club_id = $1, reviewed_by = $2, reviewed_at = NOW()
        WHERE id = $3
    `, [club.id, reviewerId, application.id]);
    return club;
}

const operationTarget: ReadonlyMap<string, ApplicationStatus> = new Map([
    ['begin-verification-review', 'under_review'],
    ['request-verification-information', 'needs_information'],
    ['reject-verification', 'rejected'],
    ['mark-ready-for-promotion', 'ready_for_promotion'],
    ['approve-verification', 'approved'],
]);

const reviewNotifications: Partial<Record<ApplicationStatus, { subject: string; body: string }>> = {
    needs_information: {
        subject: 'More information needed for your Orbix club application',
        body: 'The Orbix team needs additional information to verify your club application. Sign in to Orbix and open your club application for its current status.',
    },
    rejected: {
        subject: 'Your Orbix club application has been reviewed',
        body: 'The Orbix team could not verify your club application. Sign in to Orbix and open your club application for its current status.',
    },
    approved: {
        subject: 'Your Orbix club has been verified',
        body: 'Your Orbix club has been verified and activated. Sign in to Orbix to open your club workspace.',
    },
};

export async function reviewClubApplication(db: PoolClient, id: string, operation: string, expectedVersion: string): Promise<string> {
    const target = operationTarget.get(operation);
    if (!target) throw new ClubApplicationReviewError(409, 'This operation is unavailable for the selected application.');
    const application = await lockClubApplication(db, id);
    if (application.version !== expectedVersion) throw new ClubApplicationReviewError(409, 'The application changed. Refresh the review before making a decision.');

    if (target === 'approved') {
        if (application.status !== 'ready_for_promotion') {
            throw new ClubApplicationReviewError(409, 'Only applications ready for promotion can be approved.');
        }
        // Independent admin identities are attributed by the transactional administrative audit.
        await promoteVerifiedClub(db, application, null);
    } else {
        const allowed: readonly ApplicationStatus[] = APPLICATION_TRANSITIONS[application.status] ?? [];
        if (!allowed.includes(target)) throw new ClubApplicationReviewError(409, 'The current application state does not allow this decision.');
        if (target === 'ready_for_promotion' && !checksComplete(application)) {
            throw new ClubApplicationReviewError(409, 'All four institutional verification checks must be confirmed before promotion.');
        }
        await db.query(`
            UPDATE public.club_verification_requests SET status = $1, reviewed_at = NOW(), reviewed_by = NULL
            WHERE id = $2
        `, [target, id]);
    }

    const message = reviewNotifications[target];
    if (message) {
        await EmailDeliveryService.createDeliveryJob({
            emailType: 'club_verification',
            recipientEmail: application.contact_email,
            userId: application.auth_user_id,
            subject: message.subject,
            htmlBody: `<p>${message.body}</p>`,
            textBody: message.body,
            idempotencyKey: `club-review:${id}:${target}:${expectedVersion}`,
        }, db);
    }
    if (target === 'approved') return 'Club activated and applicant notification queued.';
    return message ? 'Verification status updated and applicant notification queued.' : 'Verification status updated.';
}
