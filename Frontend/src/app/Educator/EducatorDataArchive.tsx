import { useMemo } from "react";
import { BarChart3, Code2, HelpCircle, Shield, User } from "lucide-react";
import { buildApiUrl } from "../../api/apiClient";
import { educatorRequest } from "../../api/educatorApi";
import { DataArchiveSection, type ArchiveDomain, type DataArchiveApi } from "../Settings/DataArchiveSection";

const domains: ArchiveDomain[] = [
    { key: "identity", title: "Identity & Profile", label: "Identity & Profile", description: "Your Creator identity, public profile, and privacy preferences.", Icon: User },
    { key: "platforms", title: "Connected Platforms", label: "Connected Platforms", description: "Linked accounts, ownership verification dates, and public visibility.", Icon: Code2 },
    { key: "security", title: "Account Security", label: "Account Security", description: "Account creation, email verification, username changes, and sign-in code preferences.", Icon: Shield },
    { key: "support", title: "Help Center Inquiries", label: "Support Tickets", description: "Your Help tickets and replies.", Icon: HelpCircle },
    { key: "analytics", title: "Profile Analytics", label: "Profile Analytics", description: "Daily public profile visit totals.", Icon: BarChart3 },
];

export function EducatorDataArchive({ email }: { email: string }) {
    const api = useMemo<DataArchiveApi>(() => {
        let challengeId: string | undefined;
        return {
            info: () => educatorRequest("/settings/export/info"),
            requestCode: async () => {
                const result = await educatorRequest<Awaited<ReturnType<DataArchiveApi["requestCode"]>> & { challengeId: string }>("/settings/export/request-code", {});
                challengeId = result.challengeId;
                return result;
            },
            generate: payload => educatorRequest("/settings/export", { ...payload, challengeId }),
            downloadUrl: id => buildApiUrl(`/educators/settings/export/download/${encodeURIComponent(id)}`),
        };
    }, [email]);
    return <DataArchiveSection email={email} api={api} domains={domains} title="Export Creator Data Archive"
        description="Export your Creator profile, connected platforms, account security, Help tickets, and profile analytics." />;
}
