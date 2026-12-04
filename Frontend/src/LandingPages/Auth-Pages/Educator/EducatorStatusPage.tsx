import { EducatorPlatformCard } from "../../../app/Educator/EducatorPlatformCard";
import { useEffect, useRef, useState } from "react";
import { useOutletContext } from "react-router-dom";
import { BadgeCheck, LockKeyhole, Plus } from "lucide-react";
import { educatorPlatforms, type EducatorConnectedPlatform, type EducatorStatus } from "../../../../../shared/educatorPlatforms";
import { useAppDispatch } from "../../../store";
import { educatorApi, useEducatorPlatformsQuery } from "../../../store/educatorApi";
import { educatorRequest } from "../../../api/educatorApi";
import { ToastFeedback, useToast } from "../../../context/ToastContext";
import { FormInput } from "../FormInput";
import { EducatorPlatformProof, useFormTask } from "./EducatorAuthForms";
import { cardClass, linkClass, VerificationActions, VerificationPrimaryButton } from "./EducatorFields";

type PlatformAction = { kind: "add" | "replace" } | { kind: "edit" | "primary"; account: EducatorConnectedPlatform };

export default function EducatorStatusPage({ showAccount = true }: { showAccount?: boolean }) {
    const account = useOutletContext<EducatorStatus>();
    const dispatch = useAppDispatch();
    const toast = useToast();
    const [editing, setEditing] = useState<PlatformAction | null>(null);
    const [started, setStarted] = useState(false);
    const [password, setPassword] = useState("");
    const task = useFormTask();
    const { busy, run, error, setError } = task;
    const dialogRef = useRef<HTMLDialogElement>(null);
    const proofRef = useRef<HTMLDivElement>(null);
    const dialogOpen = editing !== null;
    const editAccount = editing?.kind === "edit" ? editing.account : undefined;
    const primaryTarget = editing?.kind === "primary" ? editing.account : undefined;
    const platform = account.platform;
    const connections = useEducatorPlatformsQuery();
    const retiredPrimary = platform?.platform === "x" && Boolean(platform.verifiedAt);
    const platforms = (connections.data?.platforms ?? (platform?.verifiedAt ? [{ ...platform, isPrimary: true }] : []))
        .filter(entry => entry.platform !== "x");

    useEffect(() => {
        const dialog = dialogRef.current;
        if (dialogOpen && dialog && !dialog.open) dialog.showModal();
        return () => { if (dialog?.open) dialog.close(); };
    }, [dialogOpen]);

    useEffect(() => {
        if (started) proofRef.current?.querySelector("h2")?.focus();
    }, [started]);

    function openAction(action: PlatformAction) {
        setError("");
        setEditing(action);
    }

    function closeAction() {
        setEditing(null);
        setStarted(false);
        setPassword("");
        setError("");
    }

    async function finishPlatformAttempt() {
        await educatorRequest("/signup/cancel", {});
        closeAction();
    }

    function dismissDialog() {
        if (busy) return;
        if (!started) {
            closeAction();
            return;
        }
        void run(finishPlatformAttempt);
    }

    return (
        <div className="flex flex-col gap-4">
            {showAccount && <section className={`${cardClass} space-y-2`}>
                <h2 className="break-words text-lg font-semibold">{account.creatorName}</h2>
                <p>
                    {account.firstName} {account.lastName} · {account.email}
                </p>
                <span className="flex items-center gap-2 text-sm">
                    <BadgeCheck size={18} /> Email verified
                </span>
            </section>}
            <section className={`${cardClass} space-y-3`}>
                <header className="flex flex-wrap items-center justify-between gap-3">
                    <h2 className="text-lg font-semibold">Connected platforms</h2>
                    {platform?.verifiedAt && <button type="button" onClick={() => openAction({ kind: "add" })}
                        className="inline-flex min-h-10 items-center gap-2 rounded-xl border-2 border-black bg-[#a2ff86] px-3 text-sm font-bold">
                        <Plus size={17} aria-hidden="true" /> Add platform
                    </button>}
                </header>
                {retiredPrimary && <p role="status" className="text-sm">Choose Make primary on a linked platform, or add and verify one first.</p>}
                {platforms.length > 0 && <div className="grid auto-rows-fr grid-cols-1 gap-4 sm:grid-cols-2">
                    {platforms.map(entry => <EducatorPlatformCard key={entry.id} account={entry}
                        onEdit={() => openAction({ kind: "edit", account: entry })}
                        onMakePrimary={() => openAction({ kind: "primary", account: entry })} />)}
                </div>}
                {connections.isError && <p className="text-sm"><ToastFeedback message="Couldn’t load linked platforms." />
                    <button type="button" className={linkClass} onClick={() => void connections.refetch()}>Try again</button>
                </p>}
                {!platform?.verifiedAt && <p>Verify a primary platform to open your educator workspace.</p>}
                {!platform?.verifiedAt && (
                    <button type="button" className={`${linkClass} block`} onClick={() => openAction({ kind: "replace" })}>
                        Verify primary account
                    </button>
                )}
            </section>
            <dialog
                data-toast-host
                ref={dialogRef}
                aria-labelledby="platform-dialog-title"
                aria-describedby={started ? undefined : "platform-password-description"}
                aria-busy={busy}
                className={`fixed inset-0 m-auto h-fit max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] overflow-y-auto overscroll-contain rounded-2xl border-2 border-black bg-white p-0 text-black shadow-[6px_6px_0px_#000] backdrop:bg-black/75 backdrop:backdrop-blur-sm ${started ? "max-w-lg" : "max-w-md"}`}
                onCancel={event => { event.preventDefault(); dismissDialog(); }}
                onClick={event => { if (event.target === event.currentTarget) dismissDialog(); }}
            >
                {editing && (started ? <div ref={proofRef} className="space-y-3 p-5 sm:p-6">
                    <EducatorPlatformProof
                        dialog={{ titleId: "platform-dialog-title", task, onCancel: dismissDialog, onAlreadyLinked: finishPlatformAttempt }}
                        submitLabel={editing.kind === "add" ? "Link verified platform" : editAccount ? "Save verified platform" : "Save verified primary account"}
                        isAdditional={editing.kind === "add" || editAccount?.isPrimary === false}
                        initialAccount={editAccount}
                        onComplete={async (platform, reference) => {
                            await educatorRequest("/settings/platform/confirm", { platform, reference, platformId: editAccount?.id });
                            dispatch(educatorApi.util.invalidateTags(["EducatorAccount", "EducatorVisibility"]));
                            closeAction();
                            toast.success(editing.kind === "add" ? "Verified platform linked." : editAccount ? "Verified platform updated." : "Verified primary account saved.");
                        }}
                    />
                </div> : (
                    <form
                        className="space-y-3 p-5 sm:p-6"
                        onSubmit={(event) => {
                            event.preventDefault();
                            void run(async () => {
                                if (primaryTarget) {
                                    const request = educatorRequest("/settings/platform/primary", {
                                        currentPassword: password, platformId: primaryTarget.id,
                                    });
                                    setPassword("");
                                    await request;
                                    dispatch(educatorApi.util.invalidateTags(["EducatorAccount", "EducatorVisibility"]));
                                    closeAction();
                                    toast.success(`${educatorPlatforms[primaryTarget.platform].label} ${primaryTarget.reference} is now primary.`);
                                    return;
                                }
                                const request = educatorRequest("/settings/platform/start", {
                                    currentPassword: password, intent: editing.kind, platformId: editAccount?.id,
                                });
                                setPassword("");
                                await request;
                                setStarted(true);
                            });
                        }}
                    >
                        <h2 id="platform-dialog-title" className="flex items-center gap-2 text-lg font-semibold">
                            <LockKeyhole size={19} aria-hidden="true" /> {primaryTarget ? "Make this platform primary" : "Confirm your password"}
                        </h2>
                        <p id="platform-password-description" className="break-words text-sm text-neutral-700">
                            {primaryTarget
                                ? <>Confirm your Orbix password to make your <strong>{educatorPlatforms[primaryTarget.platform].label} {primaryTarget.reference}</strong> account primary.</>
                                : editAccount
                                ? `Enter your Orbix password to edit your linked ${educatorPlatforms[editAccount.platform].label} account.`
                                : editing.kind === "add"
                                ? "Enter your Orbix password to add a platform."
                                : "Enter your Orbix password to continue to platform verification."}
                        </p>
                        <FormInput
                            name="currentPassword"
                            label="Current password"
                            type="password"
                            required
                            autoFocus
                            autoComplete="current-password"
                            readOnly={busy}
                            value={password}
                            onChange={(e) => setPassword(e.target.value)}
                        />
                        <ToastFeedback message={error} />
                        <VerificationActions busy={busy} onCancel={dismissDialog}>
                            <VerificationPrimaryButton busy={busy}>{primaryTarget ? "Make primary" : editing.kind === "replace" ? "Continue to verification" : "Continue"}</VerificationPrimaryButton>
                        </VerificationActions>
                    </form>
                ))}
            </dialog>
        </div>
    );
}
