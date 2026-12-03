import type { Plugin } from "vite";
import type { PublicCreatorCatalogue, PublicNote, PublicNoteFolder } from "../../../shared/educatorNotes.js";

import { creatorId, creatorName, course, demoId, folders, notes, type StudyPage } from "../../../shared/dev/creatorNotesFixtures.js";

const api = "/api/educators";

const folderListings = folders.map((folder, index) => ({
    ...folder, id: demoId(index + 1), creatorName,
    noteCount: notes.filter(note => note.folder === index).length,
}));
const noteListings = notes.map((note, index) => ({
    id: demoId(index + 101), title: note.title, subject: folders[note.folder]!.name, course,
    creatorName, pricePaise: note.pricePaise, previewPageCount: note.pages.length, format: note.format ?? "pdf" as const,
    folderId: folderListings[note.folder]!.id,
}));
const catalogue: PublicCreatorCatalogue = { folders: folderListings, notes: noteListings };

function previewPage(title: string, subject: string, page: StudyPage, number: number) {
    const xml = (value: string) => value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
    const lines = [""];
    for (const word of page[1].split(" ")) {
        const index = lines.length - 1;
        const current = lines[index]!;
        if (current.length + word.length + 1 > 51) lines.push(word);
        else lines[index] = current ? `${current} ${word}` : word;
    }
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 720 960">
        <rect width="720" height="960" fill="#fffdf8"/><rect width="720" height="15" fill="#a2ff86"/>
        <g font-family="sans-serif" fill="#17201d">
            <text x="52" y="76" font-size="20">${xml(subject)} · B.Tech study notes</text>
            <text x="52" y="139" font-size="27" font-weight="bold">${xml(title)}</text>
            <line x1="52" x2="668" y1="171" y2="171" stroke="#b8c2b9"/>
            <text x="52" y="234" font-size="24" font-weight="bold">${xml(page[0])}</text>
            <text font-size="20">${lines.map((line, index) => `<tspan x="52" y="${282 + index * 33}">${xml(line)}</tspan>`).join("")}</text>
            <text x="52" y="908" font-size="16">Orbix · Local test fixture</text>
            <text x="668" y="908" text-anchor="end" font-size="16">${number} / 2</text>
        </g></svg>`;
}

export function creatorNotesDemo(): Plugin {
    return {
        name: "orbix-creator-notes-demo",
        apply: "serve",
        configureServer(server) {
            server.middlewares.use((request, response, next) => {
                const url = new URL(request.url ?? "/", "http://localhost");
                const json = (value: unknown, status = 200) => {
                    response.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" });
                    response.end(JSON.stringify(value));
                };
                if (request.method === "GET" && url.pathname === `${api}/public/${creatorId}/resources` && url.searchParams.get("demo") === "notes") {
                    return json(catalogue);
                }
                const match = /^\/api\/educators\/marketplace\/(notes|folders)\/([^/]+)(?:\/(.*))?$/.exec(url.pathname);
                if (!match) return next();
                const [, type, id, action] = match;
                const noteIndex = type === "notes" ? noteListings.findIndex(note => note.id === id) : -1;
                const folder = type === "folders" ? folderListings.find(item => item.id === id) : undefined;
                if (noteIndex < 0 && !folder) return next();
                if (request.method !== "GET") return json({ message: "Checkout and changes are disabled for local demo resources." }, 403);
                if (action === "checkout") return json({ account: "personal", enabled: false, purchased: false, pending: false, refunded: false });
                if (folder && action === undefined) {
                    const detail: PublicNoteFolder = { ...folder, creatorPublicId: creatorId, bundleAvailable: folder.pricePaise !== null,
                        notes: noteListings.filter(note => note.folderId === folder.id), likeCount: 0, shareCount: 0, liked: false };
                    return json(detail);
                }
                if (noteIndex >= 0) {
                    const listing = noteListings[noteIndex]!;
                    const source = notes[noteIndex]!;
                    const pageNumber = action === "preview/1" ? 1 : action === "preview/2" ? 2 : 0;
                    if (pageNumber && pageNumber <= listing.previewPageCount) {
                        response.writeHead(200, { "Content-Type": "image/svg+xml; charset=utf-8", "Cache-Control": "no-store" });
                        return response.end(previewPage(listing.title, listing.subject, source.pages[pageNumber - 1]!, pageNumber));
                    }
                    if (action === undefined) {
                        const detail: PublicNote = { ...listing, description: `**${source.pages[0][0]}.** ${source.pages[0][1]}\n\n**Practice.** ${source.pages[1][1]}`,
                            sample: source.pages[0][1], pageCount: 2, revision: 1, updatedAt: "2026-12-01T00:00:00Z",
                            creatorPublicId: creatorId, creatorAvatar: null, creatorSubscriberCount: null, creatorVerified: false,
                            likeCount: 0, liked: false };
                        return json(detail);
                    }
                }
                return json({ message: "Demo resource unavailable." }, 404);
            });
        },
    };
}
