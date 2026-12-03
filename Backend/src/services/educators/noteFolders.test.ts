import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import type { PoolClient } from "pg";
import { changeNoteFolderStatus, createNoteFolder, deleteNoteFolder, updateNoteFolderDetails } from "./noteFolders.js";
import { createNote, updateNote } from "./notes.js";

test("folder creation validates price bounds, rejects duplicates, and preserves verification on price edits", async () => {
    const folderId = randomUUID();
    const educatorId = randomUUID();
    const queries: Array<{ sql: string; params: unknown[] | undefined }> = [];
    let current = {
        id: folderId,
        key: "linear algebra",
        name: "Linear Algebra",
        description: "Vector spaces and eigenvalues.",
        is_listed: false,
        price_paise: 19900,
        status: "unlisted",
        revision: 1,
        verified: true,
        verification_requested_at: "2026-01-01T00:00:00.000Z",
        verification_rejected_at: null as string | null,
        first_published_at: null as string | null,
        updated_at: "2026-01-01T00:00:00.000Z",
        created_at: "2026-01-01T00:00:00.000Z",
        likeCount: 0,
        shareCount: 0,
    };

    const client = {
        async query(sql: string, params?: unknown[]) {
            queries.push({ sql: sql.replace(/\s+/g, " ").trim(), params });
            if (sql.includes("FROM public.educator_note_folders") && sql.includes("WHERE educator_id = $1 AND folder_key = $2")) {
                if (sql.includes("INSERT")) return { rows: [{ id: folderId }] };
                return { rows: params?.[1] === "existing" ? [{ "?column?": 1 }] : [] };
            }
            if (sql.includes("INSERT INTO public.educator_note_folders")) {
                return { rows: [{ id: folderId }] };
            }
            if (sql.includes("FOR UPDATE")) {
                return { rows: [{ ...current }] };
            }
            if (sql.includes("UPDATE public.educator_note_folders")) {
                current = {
                    ...current,
                    price_paise: Number(params?.[5] ?? current.price_paise),
                    revision: current.revision + 1,
                };
                return { rows: [] };
            }
            if (sql.includes("FROM public.educator_note_folders f")) {
                return {
                    rows: [{
                        id: current.id,
                        key: current.key,
                        name: current.name,
                        description: current.description,
                        listed: current.is_listed,
                        pricePaise: current.price_paise,
                        status: current.status,
                        revision: current.revision,
                        verified: current.verified,
                        verificationRequestedAt: current.verification_requested_at,
                        verificationRejectedAt: current.verification_rejected_at,
                        firstPublishedAt: current.first_published_at,
                        updatedAt: current.updated_at,
                        likeCount: current.likeCount,
                        shareCount: current.shareCount,
                    }],
                };
            }
            return { rows: [] };
        },
    } as unknown as PoolClient;

    await assert.rejects(
        createNoteFolder(client, educatorId, { name: "Linear Algebra", pricePaise: 50 }),
        { code: "NOTE_FOLDER_PRICE_INVALID" },
    );
    await assert.rejects(
        createNoteFolder(client, educatorId, { name: "Existing", pricePaise: 19900 }),
        { code: "NOTE_FOLDER_EXISTS" },
    );

    const created = await createNoteFolder(client, educatorId, {
        name: "Linear Algebra",
        description: "Vector spaces and eigenvalues.",
        pricePaise: 19900,
    });
    assert.equal(created.listed, false);
    assert.equal(created.status, "unlisted");
    assert.equal(created.pricePaise, 19900);

    await assert.rejects(
        updateNoteFolderDetails(client, educatorId, folderId, 99, { pricePaise: 24900 }),
        { code: "NOTE_FOLDER_STALE" },
    );
    const repriced = await updateNoteFolderDetails(client, educatorId, folderId, 1, { pricePaise: 24900 });
    assert.equal(repriced.pricePaise, 24900);
    assert.equal(repriced.verified, true);
});

test("folder deletion soft-deletes purchased folders/notes and hard-deletes unpurchased ones", async () => {
    const educatorId = randomUUID();
    const folderId = randomUUID();
    const boughtNoteId = randomUUID();
    const unboughtNoteId = randomUUID();
    const ops: Array<{ op: string; ids?: unknown }> = [];

    const client = {
        async query(sql: string, params?: unknown[]) {
            if (sql.includes("FROM public.educator_note_folders") && sql.includes("FOR UPDATE")) {
                return { rows: [{ id: folderId, name: "Physics", key: "physics", status: "published", verified: true, revision: 2 }] };
            }
            if (sql.includes("FROM public.educator_notes n") && sql.includes("FOR UPDATE")) {
                return {
                    rows: [
                        { id: boughtNoteId, hasPurchase: true },
                        { id: unboughtNoteId, hasPurchase: false },
                    ],
                };
            }
            if (sql.includes("UPDATE public.educator_notes")) {
                ops.push({ op: "soft-delete-notes", ids: params?.[1] });
                return { rows: [] };
            }
            if (sql.includes("DELETE FROM public.educator_notes")) {
                ops.push({ op: "hard-delete-notes", ids: params?.[1] });
                return { rows: [] };
            }
            if (sql.includes("AS \"hasRefs\"")) {
                return { rows: [{ hasRefs: true }] };
            }
            if (sql.includes("UPDATE public.educator_note_folders")) {
                ops.push({ op: "soft-delete-folder", ids: params?.[1] });
                return { rows: [] };
            }
            return { rows: [] };
        },
    } as unknown as PoolClient;

    const result = await deleteNoteFolder(client, educatorId, folderId, 2);
    assert.deepEqual(result, { deleted: true, preservedForBuyers: true });
    assert.deepEqual(ops, [
        { op: "soft-delete-notes", ids: [boughtNoteId] },
        { op: "hard-delete-notes", ids: [unboughtNoteId] },
        { op: "soft-delete-folder", ids: folderId },
    ]);
});

test("folder status workflow requires verified notes on submit, rights + published note on publish, and cascades unlist", async () => {
    const educatorId = randomUUID();
    const folderId = randomUUID();
    let folderState = {
        id: folderId,
        key: "optics",
        name: "Optics",
        description: "Wave and ray optics",
        is_listed: true,
        price_paise: 14900,
        status: "unlisted",
        revision: 1,
        verified: false,
        verification_requested_at: null as string | null,
        verification_rejected_at: null as string | null,
        first_published_at: null as string | null,
    };
    let hasVerifiedNote = false;
    let hasPublishedNote = false;
    let cascadedNoteUnlist = false;

    const client = {
        async query(sql: string) {
            if (sql.includes("FROM public.educator_note_folders") && sql.includes("FOR UPDATE")) {
                return { rows: [{ ...folderState }] };
            }
            if (sql.includes("JOIN public.educator_note_sources")) {
                return { rows: hasVerifiedNote ? [{ "?column?": 1 }] : [] };
            }
            if (sql.includes("AND n.status = 'published' AND n.verified IS TRUE")) {
                return { rows: hasPublishedNote ? [{ "?column?": 1 }] : [] };
            }
            if (sql.includes("SET verification_requested_at = now()")) {
                folderState = { ...folderState, verification_requested_at: "2026-01-01T00:00:00.000Z", revision: folderState.revision + 1 };
                return { rows: [] };
            }
            if (sql.includes("SET status = 'published'")) {
                folderState = {
                    ...folderState,
                    status: "published",
                    is_listed: true,
                    first_published_at: "2026-01-02T00:00:00.000Z",
                    revision: folderState.revision + 1,
                };
                return { rows: [] };
            }
            if (sql.includes("UPDATE public.educator_note_folders") && sql.includes("is_listed = false")) {
                folderState = { ...folderState, status: "unlisted", is_listed: false, revision: folderState.revision + 1 };
                return { rows: [] };
            }
            if (sql.includes("UPDATE public.educator_notes") && sql.includes("SET status = 'unlisted'")) {
                cascadedNoteUnlist = true;
                return { rows: [] };
            }
            if (sql.includes("FROM public.educator_note_folders f")) {
                return {
                    rows: [{
                        id: folderState.id,
                        key: folderState.key,
                        name: folderState.name,
                        description: folderState.description,
                        listed: folderState.is_listed,
                        pricePaise: folderState.price_paise,
                        status: folderState.status,
                        revision: folderState.revision,
                        verified: folderState.verified,
                        verificationRequestedAt: folderState.verification_requested_at,
                        verificationRejectedAt: folderState.verification_rejected_at,
                        firstPublishedAt: folderState.first_published_at,
                        updatedAt: "2026-01-02T00:00:00.000Z",
                        likeCount: 0,
                        shareCount: 0,
                    }],
                };
            }
            return { rows: [] };
        },
    } as unknown as PoolClient;

    await assert.rejects(
        changeNoteFolderStatus(client, educatorId, folderId, 1, "submit", true),
        { code: "NOTE_FOLDER_NOTES_REQUIRED" },
    );

    hasVerifiedNote = true;
    const submitted = await changeNoteFolderStatus(client, educatorId, folderId, 1, "submit", true);
    assert.ok(submitted.folder?.verificationRequestedAt);
    const submittedRevision = submitted.folder!.revision ?? 2;

    folderState.verified = true;
    await assert.rejects(
        changeNoteFolderStatus(client, educatorId, folderId, submittedRevision, "publish", false),
        { code: "NOTE_RIGHTS_REQUIRED" },
    );

    await assert.rejects(
        changeNoteFolderStatus(client, educatorId, folderId, submittedRevision, "publish", true),
        { code: "NOTE_FOLDER_NOTES_REQUIRED" },
    );

    hasPublishedNote = true;
    const published = await changeNoteFolderStatus(client, educatorId, folderId, submittedRevision, "publish", true);
    assert.equal(published.folder?.status, "published");
    assert.equal(published.folder?.listed, true);

    const unlisted = await changeNoteFolderStatus(client, educatorId, folderId, published.folder!.revision ?? 3, "unlist", true);
    assert.equal(unlisted.folder?.status, "unlisted");
    assert.equal(unlisted.folder?.listed, false);
    assert.equal(cascadedNoteUnlist, true);
});

test("createNote and updateNote bind the string folder UUID from ensureNoteFolder", async () => {
    const educatorId = randomUUID();
    const noteId = randomUUID();
    const physicsFolderId = randomUUID();
    const chemistryFolderId = randomUUID();
    const boundFolderIds: unknown[] = [];
    let currentListing: Record<string, unknown> | null = null;

    const client = {
        async query(sql: string, params?: unknown[]) {
            if (sql.includes("count(*)::int AS listings")) {
                return { rows: [{ listings: 0 }] };
            }
            if (sql.includes("FROM public.educator_note_folders") && sql.includes("folder_key = $2")) {
                const key = String(params?.[1]);
                return {
                    rows: [{
                        id: key === "chemistry" ? chemistryFolderId : physicsFolderId,
                        key,
                        name: key === "chemistry" ? "Chemistry" : "Physics",
                    }],
                };
            }
            if (sql.includes("INSERT INTO public.educator_notes")) {
                boundFolderIds.push(params?.[8]);
                currentListing = {
                    id: noteId,
                    folderId: params?.[8],
                    title: params?.[2],
                    subject: params?.[3],
                    description: params?.[4],
                    sample: params?.[5],
                    pricePaise: params?.[6],
                    course: params?.[7],
                    revision: 1,
                    status: "draft",
                    verified: false,
                    verificationRequestedAt: null,
                    verificationRejectedAt: null,
                    format: null,
                    fileSize: null,
                    pageCount: null,
                    firstPublishedAt: null,
                    publishedAt: null,
                    updatedAt: "2026-01-01T00:00:00.000Z",
                    previewPageCount: 0,
                };
                return { rows: [] };
            }
            if (sql.includes("UPDATE public.educator_notes")) {
                boundFolderIds.push(params?.[8]);
                currentListing = {
                    ...currentListing!,
                    folderId: params?.[8],
                    subject: params?.[3],
                    revision: 2,
                };
                return { rows: [] };
            }
            if (sql.includes("FROM public.educator_notes n")) {
                return { rows: currentListing ? [{ ...currentListing }] : [] };
            }
            return { rows: [] };
        },
    } as unknown as PoolClient;

    const created = await createNote(client, educatorId, noteId, {
        title: "Quantum Mechanics",
        subject: "Physics",
        course: "B.Sc",
        description: "Wave functions and operators.",
        sample: "Schrodinger equation derivation notes.",
        pricePaise: 9900,
    });
    assert.equal(created.folderId, physicsFolderId);

    const updated = await updateNote(client, educatorId, noteId, 1, {
        title: "Quantum Mechanics",
        subject: "Chemistry",
        course: "B.Sc",
        description: "Wave functions and operators.",
        sample: "Schrodinger equation derivation notes.",
        pricePaise: 9900,
    });
    assert.equal(updated?.folderId, chemistryFolderId);
    assert.deepEqual(boundFolderIds, [physicsFolderId, chemistryFolderId]);
});
