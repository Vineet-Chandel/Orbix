# Educator Notes

Creators manage listings at `/educator/content/notes`. Each listing has a title, subject, optional course, Markdown description, INR price, and one source document. The source can be replaced while the listing is a draft. Publishing requires a scanned source, PDF preview pages or a text excerpt of at least 30 characters, and the creator's confirmation that they have the right to sell the entire document. The editor's **Buyer preview** shows unsaved details alongside the preview of the saved document.

The Notes Marketplace at `/notes` lists published notes from eligible creators. Visitors can share the detail page and see the first three pages of a scanned PDF as JPEGs. Shorter PDFs show every page. Listings without page images use the text excerpt. Opening **Buyer preview** for a saved PDF with no preview images regenerates the images from the stored PDF. Personal accounts can like or unlike a note. Unlisting removes the detail and preview endpoints from public access.

The catalogue shows up to six published notes ordered by most recent publication. Subject folders group all listings, including drafts and unlisted notes. A blank subject goes to Others. Subject names differing only by case, spacing, or Unicode normalization share a folder. Creators can sort by name, newest publication, or note count and save their own order. New folders appear after the manually ordered folders.

## Local document scanning

Start Docker Desktop, then run the scanner from the repository root:

```sh
docker compose -f Backend/compose.notes-scanner.yml up -d --wait
```

The service listens on `127.0.0.1:3310`. A locally running development API uses this address by default. If the API runs on another host or inside a container, set `NOTES_CLAMD_HOST` and `NOTES_CLAMD_PORT` to the scanner address reachable from that API. The first startup can take several minutes while signatures load. Restart the scanner after changing `Backend/clamav/clamd.conf` so it loads the new limits. Once the container is healthy, retry **Scan and upload** in the saved draft.

Backend logs report scanner failures by reason. `configuration` indicates a missing host or invalid port, `connection` indicates that the daemon could not complete the connection, `timeout` indicates a slow scan, and `response` indicates that the daemon returned an error or an unexpected reply.

## Deploy

1. Apply `Backend/src/database/migrations/083_educator_notes.sql` after educator migrations 073–082, then apply `084_educator_note_catalogue.sql` for saved folder ordering. Use the trusted direct PostgreSQL connection for the API. The migration enables row-level security and revokes Data API roles on both notes tables.
2. Run ClamAV on a private network and configure `NOTES_CLAMD_HOST` and `NOTES_CLAMD_PORT` on the API. Restrict the daemon to API hosts and maintain current signatures. Use `StreamMaxLength 60M`, `MaxFileSize 60M`, and `MaxScanSize 150M` as in `Backend/clamav/clamd.conf`. Enable archive, OLE2, and PDF scanning, plus encrypted-file, OLE macro, and exceeded-limit alerts. Test ordinary PDF, DOC, and DOCX documents and an antivirus test signature against the deployed daemon. Uploads are rejected when the scanner flags a file or fails to return a clean result. [ClamAV protocol](https://docs.clamav.net/manual/Usage/ClamdProtocol.html)
3. Apply `087_educator_note_marketplace.sql` before deploying the marketplace API. Install Poppler's `pdftoppm` on the API host and keep the package updated. Use `brew install poppler` on macOS or install `poppler-utils` on Debian/Ubuntu. If needed, set `NOTES_PDF_RENDERER` to the executable's absolute path. From `Backend`, run `node --import tsx scripts/backfill_educator_note_previews.ts` against the intended database to generate missing previews. For the change to three-page previews, add `--refresh-existing` to regenerate previews that previously showed fewer pages. This can make additional pages public on existing published notes, including the last page of a short PDF. The backfill skips files whose source changed while rendering and can be rerun.
4. Apply `099_educator_note_pdf_upload_limit.sql` before running the API with the 60 MiB PDF limit. DOC and DOCX uploads remain capped at 10 MiB. For `POST /api/educators/workspace/notes/:id/source`, configure the reverse proxy for at least 60 MiB of request body data and a timeout of at least 180 seconds while waiting for the API response. The API allows up to 120 seconds to receive a PDF, up to 60 seconds to scan files over 10 MiB, and up to 15 seconds to render the preview. The API bounds uploads to four in flight per process and one per creator per process.
5. Run `npm run test:partners` in Frontend and `npm run test:educators` in Backend. For the API lifecycle integration test, install Poppler and provide disposable loopback PostgreSQL and Redis URLs through `EDUCATOR_TEST_DATABASE_URL` and `EDUCATOR_TEST_REDIS_URL`. The fixtures require a database named `orbix_educator_test` and Redis database 14.

Originals are stored in a dedicated PostgreSQL table and committed atomically with their listing revision. Keep database snapshots and replicas private. The workspace caps each creator at 100 listings and 250 MiB of original files. List requests select file metadata only. This storage model suits the bounded creator rollout. Revisit object storage with private access and an upload lifecycle when the catalog needs to outgrow the database storage budget.

## Buyer-phase requirements

Orders, creator payouts, and the paid reader are separate from the public marketplace. Use Razorpay Orders and confirm capture against the server-recorded order, amount, and currency before granting access. Verify signed webhook bodies and process repeated events idempotently. Use Razorpay Route linked accounts if Orbix splits payments to creators. [Razorpay webhooks](https://razorpay.com/blog/payment-gateway-webhooks-india/) · [Razorpay Route](https://razorpay.com/route/)

Keep original PDF and Word files private. Convert documents in an isolated worker, then deliver rendered pages through a reader that checks entitlement on each request and applies a buyer-specific watermark. A browser reader can avoid delivering the original file and can deter copying. Readers can still capture pages they can see.
