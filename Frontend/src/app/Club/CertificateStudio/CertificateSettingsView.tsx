import React, { useState, useEffect, useId, useRef } from "react";
import {
    ShieldCheck,
    RefreshCw,
    UserCheck,
} from "lucide-react";
import { NeoCheckbox } from "../../../components/NeoCheckbox";
import { useToast } from "../../../context/ToastContext";
import { ProfileSaveNotice } from "../../common/ProfileSaveNotice";
import {
    fetchCertificateSettings,
    updateCertificateSettings,
    type CertificateClubSettings,
} from "../../../api/certificateStudioApi";

interface CertificateSettingsViewProps {
    clubId: string;
    suppressSaveNotice?: boolean;
}

const DEFAULT_SETTINGS: CertificateClubSettings = {
    defaultSignerName: "",
    defaultSignerRole: "Faculty Advisor",
    defaultTitle: "Certificate of Recognition",
    requireAttendance: true,
    verificationPublic: true,
    signatureAssetUrl: null,
};

function normalizeSettings(s?: Partial<CertificateClubSettings> | null): CertificateClubSettings {
    return {
        defaultSignerName: s?.defaultSignerName ?? "",
        defaultSignerRole: s?.defaultSignerRole ?? DEFAULT_SETTINGS.defaultSignerRole,
        defaultTitle: s?.defaultTitle ?? DEFAULT_SETTINGS.defaultTitle,
        requireAttendance: s?.requireAttendance ?? DEFAULT_SETTINGS.requireAttendance,
        verificationPublic: s?.verificationPublic ?? DEFAULT_SETTINGS.verificationPublic,
        signatureAssetUrl: s?.signatureAssetUrl ?? null,
    };
}

export const CertificateSettingsView: React.FC<CertificateSettingsViewProps> = ({
    suppressSaveNotice = false,
}) => {
    const toast = useToast();
    const formId = useId();
    const formRef = useRef<HTMLFormElement>(null);
    const saveInFlight = useRef(false);
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);

    const [savedSettings, setSavedSettings] = useState<CertificateClubSettings>(DEFAULT_SETTINGS);
    const [settings, setSettings] = useState<CertificateClubSettings>(DEFAULT_SETTINGS);

    useEffect(() => {
        const load = async () => {
            setLoading(true);
            try {
                const s = await fetchCertificateSettings();
                const normalized = normalizeSettings(s);
                setSavedSettings(normalized);
                setSettings(normalized);
            } catch (err: unknown) {
                console.error("Failed to load settings:", err);
            } finally {
                setLoading(false);
            }
        };
        load();
    }, []);

    const hasChanges =
        !loading &&
        (settings.defaultSignerName !== savedSettings.defaultSignerName ||
            settings.defaultSignerRole !== savedSettings.defaultSignerRole ||
            settings.defaultTitle !== savedSettings.defaultTitle ||
            settings.requireAttendance !== savedSettings.requireAttendance ||
            settings.verificationPublic !== savedSettings.verificationPublic ||
            (settings.signatureAssetUrl ?? null) !== (savedSettings.signatureAssetUrl ?? null));

    const cancelChanges = () => {
        if (saveInFlight.current) return;
        setSettings(savedSettings);
        formRef.current?.focus({ preventScroll: true });
    };

    const handleSave = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!hasChanges || saveInFlight.current) return;
        saveInFlight.current = true;
        setSaving(true);
        const nextSettings: CertificateClubSettings = {
            ...settings,
            defaultSignerName: settings.defaultSignerName.trim(),
            defaultSignerRole: settings.defaultSignerRole.trim(),
            defaultTitle: settings.defaultTitle.trim(),
        };
        try {
            await updateCertificateSettings(nextSettings);
            setSavedSettings(nextSettings);
            setSettings(nextSettings);
            formRef.current?.focus({ preventScroll: true });
            toast.success("Certificate settings updated successfully!");
        } catch (err: unknown) {
            toast.error(err instanceof Error ? err.message : "Failed to save settings.");
        } finally {
            saveInFlight.current = false;
            setSaving(false);
        }
    };

    if (loading) {
        return (
            <div className="p-12 text-center rounded-2xl bg-white border-3 border-black shadow-[4px_4px_0px_#000]">
                <RefreshCw className="w-6 h-6 animate-spin text-black mx-auto mb-2" />
                <span className="text-xs font-bold text-neutral-600">Loading certificate configuration...</span>
            </div>
        );
    }

    return (
        <>
            <form
                id={formId}
                ref={formRef}
                tabIndex={-1}
                onSubmit={handleSave}
                className="space-y-6 w-full pb-20 sm:pb-16 focus:outline-none"
            >
                <fieldset disabled={saving} className="min-w-0 space-y-6">
                    {/* Form cards */}
                    <div className="p-6 rounded-2xl bg-white border-3 border-black shadow-[4px_4px_0px_#000] space-y-5">
                        <div className="flex items-center gap-2 pb-3 border-b-2 border-black/10">
                            <UserCheck className="w-5 h-5 text-black" />
                            <h4 className="text-sm font-black text-black">Authorized Signatory Defaults</h4>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                            <div className="space-y-1">
                                <label className="text-xs font-black text-black block">
                                    Default Signer Name
                                </label>
                                <input
                                    type="text"
                                    value={settings.defaultSignerName}
                                    onChange={(e) => setSettings({ ...settings, defaultSignerName: e.target.value })}
                                    placeholder="e.g. Prof. Rajesh Verma or President Name"
                                    className="w-full p-2.5 text-xs font-bold border-2 border-black rounded-xl bg-[#FAF6EE] focus:bg-white focus:outline-none"
                                />
                                <span className="text-[10px] text-neutral-500 font-medium">
                                    Automatically populates the &quot;signer_name&quot; dynamic token.
                                </span>
                            </div>

                            <div className="space-y-1">
                                <label className="text-xs font-black text-black block">
                                    Default Signer Role / Title
                                </label>
                                <input
                                    type="text"
                                    value={settings.defaultSignerRole}
                                    onChange={(e) => setSettings({ ...settings, defaultSignerRole: e.target.value })}
                                    placeholder="e.g. Faculty Coordinator / Chapter Lead"
                                    className="w-full p-2.5 text-xs font-bold border-2 border-black rounded-xl bg-[#FAF6EE] focus:bg-white focus:outline-none"
                                />
                                <span className="text-[10px] text-neutral-500 font-medium">
                                    Designation printed below the signature line.
                                </span>
                            </div>
                        </div>

                        <div className="space-y-1 pt-2">
                            <label className="text-xs font-black text-black block">
                                Default Certificate Title
                            </label>
                            <input
                                type="text"
                                value={settings.defaultTitle}
                                onChange={(e) => setSettings({ ...settings, defaultTitle: e.target.value })}
                                placeholder="e.g. Certificate of Recognition"
                                className="w-full p-2.5 text-xs font-bold border-2 border-black rounded-xl bg-[#FAF6EE] focus:bg-white focus:outline-none"
                            />
                        </div>
                    </div>

                    {/* Attendance & Eligibility Policies */}
                    <div className="p-6 rounded-2xl bg-white border-3 border-black shadow-[4px_4px_0px_#000] space-y-4">
                        <div className="flex items-center gap-2 pb-3 border-b-2 border-black/10">
                            <ShieldCheck className="w-5 h-5 text-emerald-600" />
                            <h4 className="text-sm font-black text-black">Verification & Integrity Rules</h4>
                        </div>

                        <div className="space-y-3">
                            <div className="p-3.5 rounded-xl border-2 border-black bg-[#FAF6EE]">
                                <NeoCheckbox
                                    checked={settings.requireAttendance}
                                    onCheckedChange={(checked) => setSettings({ ...settings, requireAttendance: checked })}
                                    colorScheme="green"
                                    size="md"
                                    label={<span className="font-black text-black text-xs">Enforce Strict Attendance Verification</span>}
                                    description={
                                        <span className="text-neutral-600 font-medium leading-relaxed text-xs block mt-0.5">
                                            Requires confirmed check-in timestamps before event turnout certificates can be generated. Prevents false accreditation for absent registrants.
                                        </span>
                                    }
                                />
                            </div>

                            <div className="p-3.5 rounded-xl border-2 border-black bg-[#FAF6EE]">
                                <NeoCheckbox
                                    checked={settings.verificationPublic}
                                    onCheckedChange={(checked) => setSettings({ ...settings, verificationPublic: checked })}
                                    colorScheme="green"
                                    size="md"
                                    label={<span className="font-black text-black text-xs">Enable Public Verification Registry</span>}
                                    description={
                                        <span className="text-neutral-600 font-medium leading-relaxed text-xs block mt-0.5">
                                            Permits external employers and institutions to verify credentials directly via <code className="font-mono text-[11px] bg-neutral-200 px-1 py-0.5 rounded">/verify/certificate/:code</code>.
                                        </span>
                                    }
                                />
                            </div>
                        </div>
                    </div>
                </fieldset>
            </form>

            <ProfileSaveNotice
                open={(hasChanges || saving) && !suppressSaveNotice}
                isSaving={saving}
                onCancel={cancelChanges}
                formId={formId}
                unsavedTitle="Unsaved certificate preferences"
                savingTitle="Saving certificate preferences…"
            />
        </>
    );
};

export default CertificateSettingsView;
