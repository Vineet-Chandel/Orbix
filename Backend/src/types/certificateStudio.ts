import type { CertificateDesign, CertificateTemplateRecord } from "../../../shared/certificateStudio.js";
export type * from "../../../shared/certificateStudio.js";

export interface DynamicDataSnapshot {
    recipient: {
        id: string;
        name: string;
        fullName?: string | undefined;
        firstName?: string | undefined;
        middleName?: string | undefined;
        lastName?: string | undefined;
        username: string;
        email?: string | undefined;
        headline?: string | undefined;
        collegeName?: string | undefined;
        institution?: string | undefined;
        university?: string | undefined;
        campus?: string | undefined;
        avatarUrl?: string | undefined;
        department?: string | undefined;
        yearOfStudy?: string | undefined;
        rollNumber?: string | undefined;
        city?: string | undefined;
        state?: string | undefined;
    };
    event?: {
        id?: string | undefined;
        title?: string | undefined;
        name?: string | undefined;
        category?: string | undefined;
        date?: string | undefined;
        venue?: string | undefined;
        location?: string | undefined;
        organizingClub?: string | undefined;
    } | undefined;
    club: {
        id: string;
        name: string;
        slug: string;
        collegeName?: string | undefined;
        logoUrl?: string | undefined;
        leadName?: string | undefined;
    };
    award: {
        title: string;
        type: string;
        description: string;
        position?: string | undefined;
        rank?: string | undefined;
        awardCategory?: string | undefined;
        participationStatus?: string | undefined;
        completionStatus?: string | undefined;
    };
    team?: {
        id?: string | undefined;
        name?: string | undefined;
        role?: string | undefined;
        identifier?: string | undefined;
        members?: string | undefined;
        position?: string | undefined;
        achievement?: string | undefined;
        memberCount?: number | undefined;
        memberSnapshot?: Array<{
            userId?: string | null | undefined;
            isExternal?: boolean | undefined;
            name: string;
            username?: string | undefined;
            email?: string | undefined;
            role?: string | undefined;
            customPosition?: string | undefined;
        }> | undefined;
    } | undefined;
    certificate: {
        credentialCode: string;
        publicVerificationId?: string | undefined;
        number?: string | undefined;
        issueDate: string;
        verificationUrl: string;
        signerName: string;
        signerRole: string;
        issuingAuthority?: string | undefined;
    };
    custom?: Record<string, any> | undefined;
}
