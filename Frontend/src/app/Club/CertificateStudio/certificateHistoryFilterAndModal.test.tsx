import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import {
    ALL_EVENTS_FILTER_VALUE,
    GENERAL_NO_EVENT_FILTER_VALUE,
    buildCertificateHistoryEventOptions,
    filterBatchesByEvent,
    filterCertificatesByEvent,
    formatEventCertificatesLabel,
} from "./certificateHistoryFilter";
import { CertificateModal } from "../../common/CertificateModal";
import { ToastProvider } from "../../../context/ToastContext";
import type { CertificateEventItem, CertificateItem } from "../../../api/clubCertificatesApi";
import type { CertificateBatchRecord } from "../../../types/certificateStudio";

const sampleCerts: CertificateItem[] = [
    {
        id: "cert-1",
        clubId: "club-1",
        clubName: "AWS SBG PSIT",
        clubSlug: "aws-sbg-psit",
        eventId: "ev-older",
        eventTitle: "Build Verse Registration",
        eventDate: "2026-11-16T10:00:00.000Z",
        title: "BUILD VERSE 2K26",
        certificateType: "participation",
        recipientName: "Aishwarya Raj",
        recipientEmail: "aishwarya@example.com",
        description: "Actively participated in Build Verse 2K26.",
        credentialCode: "ORB-AWSSB-2026-440A24",
        publicVerificationId: "PUB-VER-440A24",
        issueDate: "2026-12-09T10:00:00.000Z",
        createdAt: "2026-12-09T10:00:00.000Z",
    },
    {
        id: "cert-2",
        clubId: "club-1",
        clubName: "AWS SBG PSIT",
        clubSlug: "aws-sbg-psit",
        eventId: "ev-newest",
        eventTitle: "Cloud Architecture Bootcamp",
        eventDate: null,
        title: "CLOUD BOOTCAMP",
        certificateType: "excellence",
        recipientName: "Rohan Verma",
        recipientEmail: "rohan@example.com",
        description: "Completed the Cloud Architecture Bootcamp.",
        credentialCode: "ORB-AWSSB-2026-NEW991",
        issueDate: "2026-12-08T10:00:00.000Z",
        createdAt: "2026-12-08T10:00:00.000Z",
    },
    {
        id: "cert-3",
        clubId: "club-1",
        clubName: "AWS SBG PSIT",
        clubSlug: "aws-sbg-psit",
        eventId: null,
        eventTitle: null,
        title: "CORE TEAM AWARD",
        certificateType: "organizer",
        recipientName: "Meera Nair",
        description: "Outstanding club leadership.",
        credentialCode: "ORB-AWSSB-2026-GEN111",
        issueDate: "2026-12-01T10:00:00.000Z",
        createdAt: "2026-12-01T10:00:00.000Z",
    },
];

const sampleEvents: CertificateEventItem[] = [
    {
        id: "ev-newest",
        title: "Cloud Architecture Bootcamp",
        slug: "cloud-bootcamp",
        startsAt: "2026-12-07T09:00:00.000Z",
        status: "published",
        attendeesCount: 40,
        registrationsCount: 50,
        certificatesIssuedCount: 1,
    },
    {
        id: "ev-older",
        title: "Build Verse Registration",
        slug: "build-verse-registration",
        startsAt: "2026-11-16T09:00:00.000Z",
        status: "published",
        attendeesCount: 33,
        registrationsCount: 45,
        certificatesIssuedCount: 1,
    },
];

const sampleBatches: CertificateBatchRecord[] = [
    {
        id: "batch-older",
        clubId: "club-1",
        eventId: "ev-older",
        eventTitle: "Build Verse Registration",
        templateVersion: 1,
        title: "Build Verse Participation",
        certificateType: "participation",
        issuanceSource: "event",
        totalRecipients: 33,
        successfulCount: 33,
        failedCount: 0,
        status: "completed",
        createdAt: "2026-12-09T10:00:00.000Z",
        updatedAt: "2026-12-09T10:05:00.000Z",
    },
    {
        id: "batch-newest",
        clubId: "club-1",
        eventId: "ev-newest",
        eventTitle: "Cloud Architecture Bootcamp",
        templateVersion: 1,
        title: "Cloud Bootcamp Honors",
        certificateType: "excellence",
        issuanceSource: "event",
        totalRecipients: 12,
        successfulCount: 12,
        failedCount: 0,
        status: "completed",
        createdAt: "2026-12-08T10:00:00.000Z",
        updatedAt: "2026-12-08T10:02:00.000Z",
    },
];

test("event filter puts the most recent event at the top regardless of issuance order", () => {
    const options = buildCertificateHistoryEventOptions({
        certificates: sampleCerts,
        batches: sampleBatches,
        events: sampleEvents,
    });

    assert.equal(options.length, 2);
    assert.equal(options[0].title, "Cloud Architecture Bootcamp");
    assert.equal(options[1].title, "Build Verse Registration");

    const filteredCerts = filterCertificatesByEvent(sampleCerts, options[1].filterValue, options[1]);
    assert.deepEqual(
        filteredCerts.map((c) => c.id),
        ["cert-1"]
    );

    const filteredBatches = filterBatchesByEvent(sampleBatches, options[0].filterValue, options[0]);
    assert.deepEqual(
        filteredBatches.map((b) => b.id),
        ["batch-newest"]
    );

    const generalCerts = filterCertificatesByEvent(sampleCerts, GENERAL_NO_EVENT_FILTER_VALUE, null);
    assert.deepEqual(
        generalCerts.map((c) => c.id),
        ["cert-3"]
    );

    assert.equal(filterCertificatesByEvent(sampleCerts, ALL_EVENTS_FILTER_VALUE, null).length, 3);
    assert.equal(formatEventCertificatesLabel("Build Verse Registration"), "Build Verse Registration Certificates");
    assert.equal(formatEventCertificatesLabel(null), "All Certificates");
});

test("CertificateModal renders the exact Original Certificate preview image instead of the hardcoded fallback card", () => {
    const html = renderToStaticMarkup(
        <ToastProvider>
            <CertificateModal
                certificate={sampleCerts[0]}
                isOpen={true}
                onClose={() => {}}
            />
        </ToastProvider>
    );

    assert.match(html, /Original Certificate/);
    assert.match(html, /Official issued document · AWS SBG PSIT/);
    assert.match(html, /\/api\/public\/certifications\/PUB-VER-440A24\/preview/);
    assert.match(html, /\/certifications\/verify\/PUB-VER-440A24/);
    assert.match(html, /ORB-AWSSB-2026-440A24/);
    assert.match(html, /Share Link/);
    assert.match(html, /Download PDF/);
    assert.match(html, /Verify Online/);

    // Ensure old generic mock certificate is completely replaced
    assert.doesNotMatch(html, /Orbix Academic Network/);
    assert.doesNotMatch(html, /official-certificate-frame/);
});

test("BatchesAndRegistryView replaces Refresh button with Event Filter and dynamically scopes header & exports", () => {
    const source = fs.readFileSync(
        path.join(process.cwd(), "src/app/Club/CertificateStudio/BatchesAndRegistryView.tsx"),
        "utf8"
    );

    assert.doesNotMatch(source, /RefreshCw/);
    assert.doesNotMatch(source, /title="Refresh"/);
    assert.match(source, /<Filter\b/);
    assert.match(source, /All Certificates \(/);
    assert.match(source, /formatEventCertificatesLabel\(selectedEventLabel\)/);
    assert.match(source, /downloadCertificatesCsv\(filteredCerts,\s*selectedEventLabel\)/);
    assert.match(source, /downloadCertificatesPdf\(filteredCerts,\s*searchQuery,\s*selectedEventLabel\)/);
});

test("Certificate History uses a viewport backdrop and responsive independent ledger", () => {
    const root = path.join(process.cwd(), "src/app/Club/CertificateStudio");
    const workspace = fs.readFileSync(path.join(root, "CertificateStudioWorkspace.tsx"), "utf8");
    const history = fs.readFileSync(path.join(root, "BatchesAndRegistryView.tsx"), "utf8");
    assert.match(workspace, /isHistoryModalOpen && createPortal\(/);
    assert.match(workspace, /fixed inset-0 z-\[9990\]/);
    assert.match(workspace, /fixed inset-x-0 bottom-0 top-6/);
    assert.match(workspace, /document\.body/);
    assert.equal((history.match(/md:hidden divide-y divide-black\/10/g) || []).length, 2);
    assert.equal((history.match(/hidden md:block/g) || []).length, 2);
    assert.match(history, /Search name, ID, or award/);
    assert.match(history, /Direct Issue/);
    assert.doesNotMatch(history, /@\{c\.recipientEmail/);
});
