import { useState } from "react";
import type { EducatorStatus } from "../../../../shared/educatorPlatforms";
import { UsernameManagementCard } from "../Settings/UsernameManagementCard";
import { FormInput } from "../../LandingPages/Auth-Pages/FormInput";
import { UsernameRulesIndicator, evaluateUsername } from "../../LandingPages/Auth-Pages/UsernameRulesIndicator";
import { useFormTask } from "../../LandingPages/Auth-Pages/Educator/EducatorAuthForms";
import { cardClass, PrimaryButton } from "../../LandingPages/Auth-Pages/Educator/EducatorFields";
import { ToastFeedback, useToast } from "../../context/ToastContext";
import { useEducatorUsernameQuery, useUpdateEducatorUsernameMutation } from "../../store/educatorApi";

export function EducatorUsernameSettings({ account }: { account: EducatorStatus }) {
    const status = useEducatorUsernameQuery();
    const [update] = useUpdateEducatorUsernameMutation();
    const [editing, setEditing] = useState(false);
    const [username, setUsername] = useState("");
    const { run, error, busy, setError } = useFormTask();
    const toast = useToast();
    const saved = status.data;
    const currentUsername = saved?.username ?? account.username;
    function startEditing() {
        setUsername(currentUsername ?? "");
        setError("");
        setEditing(true);
    }

    return <>
        <UsernameManagementCard username={saved?.username ?? account.username} updatedAt={saved?.updatedAt}
            description="Your Creator handle appears in Explore and on your public profile. You can also use it to sign in."
            quotaLabel={saved ? `${saved.remaining}/2 changes left in 30 days` : "Change limit unavailable"}
            disabled={editing || !saved?.remaining} onChange={startEditing} />
        {status.isError && <button type="button" className="text-sm font-bold underline" onClick={() => void status.refetch()}>
            Reload username settings
        </button>}
        {editing && <form className={`${cardClass} space-y-3`} onSubmit={event => {
            event.preventDefault();
            const currentPassword = String(new FormData(event.currentTarget).get("currentPassword") ?? "");
            void run(async () => {
                await update({ username, currentPassword }).unwrap();
                setEditing(false);
                toast.success(`Username updated to @${username.trim()}.`);
            });
        }}>
            <FormInput name="username" label="New Creator username" required maxLength={20} value={username}
                onChange={event => setUsername(event.target.value.toLowerCase())} />
            <UsernameRulesIndicator username={username} hasInput={Boolean(username)} />
            <FormInput name="currentPassword" label="Current password" type="password" autoComplete="current-password" required />
            <ToastFeedback message={error} />
            <PrimaryButton busy={busy} disabled={!evaluateUsername(username).isValid || username.trim() === saved?.username}>Save username</PrimaryButton>
            <button type="button" className="text-sm font-bold underline" disabled={busy} onClick={() => setEditing(false)}>Cancel</button>
        </form>}
    </>;
}
