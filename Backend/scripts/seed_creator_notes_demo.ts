import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { creatorId, course, folders, notes, type StudyPage } from "../../shared/dev/creatorNotesFixtures.js";
import { noteFolderKey, type NoteFormat } from "../../shared/educatorNotes.js";
import { prepareNoteUpload } from "../src/services/educators/notePreview.js";

const apply = process.argv.includes("--apply");
const wordFormats = process.argv.includes("--word-formats");
const { PDFDocument, StandardFonts, rgb }: typeof import("pdf-lib") = createRequire(import.meta.url)("pdf-lib");
const seedId = (index: number) => `5d84e37b-29c6-43bb-8c87-${String(index).padStart(12, "0")}`;
type Stage = "draft" | "uploaded" | "pending" | "verified" | "rejected" | "published";
const seedFolders: Array<{ name: string; pricePaise: number | null; description: string; listed: boolean; stage: Stage }> = [
    ...folders.map(folder => ({ ...folder, listed: true, stage: folder.pricePaise ? "published" as const : "draft" as const })),
    { name: "Operating Systems Lab", pricePaise: 8900, description: "Planned lab exercises on process scheduling and resource allocation.", listed: false, stage: "draft" },
    { name: "Algorithms Review Pack", pricePaise: 9900, description: "Worked examples on search and graph traversal, submitted for folder review.", listed: false, stage: "pending" },
    { name: "Database Revision Pack", pricePaise: 9900, description: "A short revision collection on normalization and transaction isolation.", listed: false, stage: "verified" },
    { name: "Web API Practice Pack", pricePaise: 8900, description: "HTTP and REST exercises assembled for a second editorial pass.", listed: false, stage: "rejected" },
];
const seedNotes: Array<(typeof notes)[number] & { stage: Stage }> = [
    ...notes.map(note => ({ ...note, stage: "published" as const })),
    { ...notes[0]!, title: "Binary Search Worksheet", folder: 4, stage: "draft" },
    { ...notes[1]!, title: "Graph Traversal Lab", folder: 4, stage: "uploaded" },
    { ...notes[0]!, title: "Binary Search Revision Sheet", folder: 4, stage: "pending" },
    { ...notes[1]!, title: "Graph Traversal Revision Sheet", folder: 4, stage: "verified" },
    { ...notes[0]!, title: "Search Interval Exercises", folder: 4, stage: "rejected" },
    { ...notes[2]!, title: "Normalization Practice Sheet", folder: 5, stage: "verified" },
    { ...notes[5]!, title: "REST Endpoint Practice Sheet", folder: 6, stage: "verified" },
];

const folderName = (index: number) => `Demo · ${seedFolders[index]!.name}`;

async function makeDocument(title: string, pages: StudyPage[], format: NoteFormat) {
    if (format !== "pdf") {
        const escape = (text: string) => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
        const sections = pages.map(([heading, text]) => `<h2>${escape(heading)}</h2><p>${escape(text)}</p>`).join("");
        const word = spawnSync("textutil", ["-convert", format, "-stdin", "-stdout", "-format", "html"], {
            input: `<html><meta charset="UTF-8"><body><h1>${escape(title)}</h1>${sections}</body></html>`,
        });
        if (word.status !== 0 || !word.stdout?.length) throw new Error("Word fixture generation requires macOS textutil.");
        return word.stdout;
    }
    const pdf = await PDFDocument.create();
    pdf.setTitle(title);
    const font = await pdf.embedFont(StandardFonts.Helvetica);
    const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
    for (const [index, [heading, text]] of pages.entries()) {
        const page = pdf.addPage([595, 842]);
        page.drawRectangle({ x: 0, y: 0, width: 595, height: 842, color: rgb(0.996, 0.988, 0.965) });
        page.drawRectangle({ x: 0, y: 832, width: 595, height: 10, color: rgb(0.63, 1, 0.53) });
        page.drawText(course, { x: 48, y: 770, size: 12, font });
        page.drawText(title, { x: 48, y: 714, size: 22, font: bold, maxWidth: 499, lineHeight: 28 });
        page.drawLine({ start: { x: 48, y: 659 }, end: { x: 547, y: 659 }, color: rgb(0.73, 0.77, 0.73) });
        page.drawText(heading, { x: 48, y: 609, size: 17, font: bold });
        page.drawText(text, { x: 48, y: 569, size: 14, font, maxWidth: 499, lineHeight: 23 });
        page.drawText(`Orbix demo study notes                                      ${index + 1} / ${pages.length}`, { x: 48, y: 45, size: 10, font });
    }
    return Buffer.from(await pdf.save());
}

async function main() {
    if (apply && (process.env.NODE_ENV !== "development" || process.env.RAZORPAY_KEY_ID?.startsWith("rzp_live_"))) {
        throw new Error("Apply this seed on the development server with test checkout or checkout disabled.");
    }
    const generated = await Promise.all(seedNotes.map(async (note) => {
        if (note.stage === "draft") return null;
        const format: NoteFormat = wordFormats ? note.format ?? "pdf" : "pdf";
        const source = await makeDocument(note.title, note.pages, format);
        const { pageCount, pages } = await prepareNoteUpload(source, format);
        return { source, pageCount, format, pages };
    }));
    console.log(`Prepared ${seedFolders.length} folders, ${seedNotes.length} notes and ${generated.filter(Boolean).length} study documents.`);
    if (!apply) return console.log("Dry run complete. No database changes.");

    const { pool } = await import("../src/database/client.js");
    const { createNote, storeNoteSource, changeNoteStatus, readNoteDetails } = await import("../src/services/educators/notes.js");
    const { changeNoteFolderStatus, readFolderDetails } = await import("../src/services/educators/noteFolders.js");
    try {
        const client = await pool.connect();
        try {
            await client.query("BEGIN");
            const { rows: [account] } = await client.query<{ id: string }>(
                `SELECT e.id FROM public.educator_accounts e JOIN public.educator_public_profiles p ON p.educator_id=e.id
                 WHERE p.public_id=$1 AND e.username='vineetsinghbitu' AND p.visible AND e.status='active'
                   AND e.deactivated_at IS NULL AND e.email_verified_at IS NOT NULL FOR UPDATE OF e`, [creatorId],
            );
            if (!account) throw new Error("The expected active public creator account was not found.");
            const owner = account.id;
            const newFolders = new Set<number>();
            for (const [index, folder] of seedFolders.entries()) {
                const id = seedId(index + 1);
                const name = folderName(index);
                const inserted = await client.query(
                    `INSERT INTO public.educator_note_folders (id, educator_id, folder_key, name, description, price_paise, is_listed)
                     VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (id) DO NOTHING`,
                    [id, owner, noteFolderKey(name), name, folder.description, folder.pricePaise, folder.listed],
                );
                if (inserted.rowCount) newFolders.add(index);
                else {
                    const existing = await readFolderDetails(owner, id, client);
                    if (existing.name !== name) throw new Error("A fixture folder ID already belongs to a different folder.");
                }
            }
            for (const [index, note] of seedNotes.entries()) {
                const id = seedId(index + 101);
                const title = `Demo · ${note.title}`;
                const description = `**${note.pages[0][0]}.** ${note.pages[0][1]}\n\n**Practice.** ${note.pages[1][1]}`;
                const sample = note.pages[0][1];
                const { rows: [existing] } = await client.query(
                    "SELECT educator_id, title, sample, status, deleted_at FROM public.educator_notes WHERE id=$1 FOR UPDATE", [id],
                );
                let revision: number;
                if (existing) {
                    if (existing.educator_id !== owner || existing.title !== title) throw new Error("A fixture note ID is already in use.");
                    // Refresh the published legacy demo through the normal upload and review flow.
                    if (note !== seedNotes[5] || existing.deleted_at || existing.status !== "published" ||
                        !existing.sample?.startsWith("Use GET /notes/42 to retrieve a note, ")) continue;
                    const { rows: [updated] } = await client.query<{ revision: number }>(
                        `UPDATE public.educator_notes SET description=$2, sample=$3 WHERE id=$1 RETURNING revision`,
                        [id, description, sample],
                    );
                    revision = updated!.revision;
                } else {
                    const listing = await createNote(client, owner, id, readNoteDetails({
                        title, subject: folderName(note.folder), course, pricePaise: note.pricePaise, description, sample,
                    }));
                    revision = listing.revision;
                }
                const document = generated[index];
                if (!document) continue;
                const uploaded = await storeNoteSource(client, owner, id, revision, document.source, document.format, document.pages, document.pageCount);
                if (!uploaded) throw new Error("The seed note could not be uploaded.");
                if (note.stage === "uploaded") continue;
                await changeNoteStatus(client, owner, id, uploaded.revision, "request-verification", false);
                if (note.stage === "pending") continue;
                if (note.stage === "rejected") {
                    await client.query("UPDATE public.educator_notes SET verification_requested_at=NULL, verification_rejected_at=now() WHERE id=$1 AND educator_id=$2", [id, owner]);
                    continue;
                }
                const { rows: [approved] } = await client.query<{ revision: number }>(
                    "UPDATE public.educator_notes SET verified=true WHERE id=$1 AND educator_id=$2 RETURNING revision", [id, owner],
                );
                if (note.stage === "published") await changeNoteStatus(client, owner, id, approved!.revision, "publish", true);
            }
            for (const [index, folder] of seedFolders.entries()) {
                if (folder.stage === "draft" || !newFolders.has(index)) continue;
                const id = seedId(index + 1);
                const row = await readFolderDetails(owner, id, client);
                await changeNoteFolderStatus(client, owner, id, row.revision!, "submit", false);
                if (folder.stage === "pending") continue;
                if (folder.stage === "rejected") {
                    await client.query("UPDATE public.educator_note_folders SET verification_requested_at=NULL, verification_rejected_at=now() WHERE id=$1 AND educator_id=$2", [id, owner]);
                    continue;
                }
                const { rows: [approved] } = await client.query<{ revision: number }>(
                    "UPDATE public.educator_note_folders SET verified=true WHERE id=$1 AND educator_id=$2 RETURNING revision", [id, owner],
                );
                if (folder.stage === "published") await changeNoteFolderStatus(client, owner, id, approved!.revision, "publish", true);
            }
            await client.query("COMMIT");
            console.log("Demo resources are available for the creator account.");
        } catch (error) {
            await client.query("ROLLBACK").catch(() => {});
            throw error;
        } finally {
            client.release();
        }
    } finally {
        await pool.end();
    }
}

main().catch((error: unknown) => {
    const code = (error as NodeJS.ErrnoException)?.code;
    console.error(code ? `Demo seed failed (${code}).` : `Demo seed failed: ${error instanceof Error ? error.message : "unknown error"}`);
    process.exitCode = 1;
});
