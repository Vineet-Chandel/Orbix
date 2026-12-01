import type { PoolClient } from "pg";
import { EDUCATOR_PUBLIC_ID, type EducatorSubscription } from "../../../../shared/educatorWorkspace.js";
import { query } from "../../database/client.js";
import { EducatorError } from "./errors.js";
import { PUBLIC_EDUCATOR_ELIGIBILITY } from "./publicProfiles.js";

const unavailable = () => new EducatorError(404, "PROFILE_UNAVAILABLE", "This educator profile is unavailable.");
const profile = `FROM public.educator_accounts e
    JOIN public.educator_public_profiles p ON p.educator_id=e.id
    WHERE p.public_id=$1 AND ${PUBLIC_EDUCATOR_ELIGIBILITY}`;

export function subscriptionProfileId(value: unknown) {
    if (typeof value !== "string" || !EDUCATOR_PUBLIC_ID.test(value)) throw unavailable();
    return value;
}

export async function educatorSubscription(id: string, viewer: string | null): Promise<EducatorSubscription> {
    const { rows: [state] } = await query(`SELECT p.subscriber_count AS "subscriberCount",
        EXISTS (SELECT 1 FROM public.educator_subscriptions s WHERE s.educator_id=p.educator_id AND s.subscriber_id=$2) AS subscribed
        ${profile}`, [id, viewer]);
    if (!state) throw unavailable();
    return { subscriberCount: Number(state.subscriberCount), subscribed: state.subscribed };
}

export async function setEducatorSubscription(client: PoolClient, id: string, viewer: string, subscribed: boolean): Promise<EducatorSubscription> {
    // Profile visibility and account deactivation take an exclusive lock on the creator account.
    const locked = await client.query(`SELECT e.id FROM public.educator_accounts e
        JOIN public.educator_public_profiles p ON p.educator_id=e.id
        WHERE p.public_id=$1 FOR SHARE OF e`, [id]);
    if (!locked.rowCount) throw unavailable();
    const { rows: [target] } = await client.query<{ id: string }>(`SELECT e.id ${profile}`, [id]);
    if (!target) throw unavailable();
    if (subscribed) {
        await client.query(`INSERT INTO public.educator_subscriptions (subscriber_id, educator_id)
            VALUES ($1,$2) ON CONFLICT (subscriber_id, educator_id) DO NOTHING`, [viewer, target.id]);
    } else {
        await client.query("DELETE FROM public.educator_subscriptions WHERE subscriber_id=$1 AND educator_id=$2", [viewer, target.id]);
    }
    const { rows: [updated] } = await client.query<{ subscriber_count: string; subscribed: boolean }>(`SELECT p.subscriber_count,
        EXISTS (SELECT 1 FROM public.educator_subscriptions s WHERE s.educator_id=p.educator_id AND s.subscriber_id=$2) AS subscribed
        FROM public.educator_public_profiles p WHERE p.educator_id=$1`, [target.id, viewer]);
    return { subscriberCount: Number(updated!.subscriber_count), subscribed: updated!.subscribed };
}
