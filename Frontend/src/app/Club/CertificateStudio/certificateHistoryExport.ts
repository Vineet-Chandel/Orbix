import { PDFDocument, StandardFonts, rgb, type PDFFont } from "pdf-lib";
import type { CertificateItem } from "../../../api/clubCertificatesApi";
import type { CertificateBatchRecord } from "../../../types/certificateStudio";

interface PdfTableColumn {
    header: string;
    width: number;
}

const WIN_ANSI_SAFE_REPLACEMENTS: Record<string, string> = {
    "\u2014": "-",
    "\u2013": "-",
    "\u2018": "'",
    "\u2019": "'",
    "\u201c": '"',
    "\u201d": '"',
    "\u2026": "...",
    "\u00a0": " ",
};

/** Escapes a single CSV cell per RFC-4180 with spreadsheet formula-injection neutralization. */
function escapeCsvCell(val: unknown): string {
    if (val === null || val === undefined) {
        return '""';
    }
    let str = typeof val === "object" ? JSON.stringify(val) : String(val).trim();
    if (/^[=+\-@\t\r]/.test(str)) {
        str = `'${str}`;
    }
    str = str.replace(/"/g, '""');
    return `"${str}"`;
}

/** Builds an RFC-4180 UTF-8 CSV string (with BOM for Excel) from headers and rows. */
export function buildTableCsv(headers: string[], rows: unknown[][]): string {
    const headerLine = headers.map(escapeCsvCell).join(",");
    const bodyLines = rows.map((row) => row.map(escapeCsvCell).join(","));
    return `\uFEFF${[headerLine, ...bodyLines].join("\r\n")}`;
}

function sanitizeForPdfFont(input: string, font: PDFFont): string {
    const normalized = input.replace(/[\r\n\t]+/g, " ").trim();
    let out = "";
    for (const ch of normalized) {
        const mapped = WIN_ANSI_SAFE_REPLACEMENTS[ch] ?? ch;
        try {
            font.encodeText(mapped);
            out += mapped;
        } catch {
            out += "?";
        }
    }
    return out;
}

function fitCellText(raw: string, font: PDFFont, fontSize: number, maxWidth: number): string {
    const clean = sanitizeForPdfFont(raw || "-", font);
    if (font.widthOfTextAtSize(clean, fontSize) <= maxWidth) {
        return clean;
    }
    const ellipsis = "...";
    const ellipsisWidth = font.widthOfTextAtSize(ellipsis, fontSize);
    let trimmed = clean;
    while (trimmed.length > 0 && font.widthOfTextAtSize(trimmed, fontSize) + ellipsisWidth > maxWidth) {
        trimmed = trimmed.slice(0, -1);
    }
    return trimmed ? `${trimmed}${ellipsis}` : ellipsis;
}

/** Builds a landscape A4 tabular PDF report for Certificate History views. */
export async function buildTablePdf({
    title,
    subtitle,
    columns,
    rows,
}: {
    title: string;
    subtitle: string;
    columns: PdfTableColumn[];
    rows: string[][];
}): Promise<Uint8Array> {
    const pdfDoc = await PDFDocument.create();
    const regularFont = await pdfDoc.embedFont(StandardFonts.Helvetica);
    const boldFont = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

    const pageWidth = 841.89;
    const pageHeight = 595.28;
    const margin = 32;
    const headerRowHeight = 24;
    const dataRowHeight = 20;
    const footerY = 20;

    const totalTableWidth = columns.reduce((sum, col) => sum + col.width, 0);

    const drawColumnHeaders = (page: ReturnType<typeof pdfDoc.addPage>, yTop: number) => {
        page.drawRectangle({
            x: margin,
            y: yTop - headerRowHeight,
            width: totalTableWidth,
            height: headerRowHeight,
            color: rgb(0.98, 0.965, 0.933),
            borderColor: rgb(0, 0, 0),
            borderWidth: 1,
        });
        let cursorX = margin;
        for (const col of columns) {
            page.drawText(fitCellText(col.header, boldFont, 8.5, col.width - 10), {
                x: cursorX + 5,
                y: yTop - 15.5,
                size: 8.5,
                font: boldFont,
                color: rgb(0, 0, 0),
            });
            cursorX += col.width;
        }
        return yTop - headerRowHeight;
    };

    const startPage = (isFirstPage: boolean) => {
        const page = pdfDoc.addPage([pageWidth, pageHeight]);
        let yCursor = pageHeight - margin;

        if (isFirstPage) {
            const bannerHeight = 46;
            page.drawRectangle({
                x: margin,
                y: yCursor - bannerHeight,
                width: totalTableWidth,
                height: bannerHeight,
                color: rgb(1, 0.9, 0.4),
                borderColor: rgb(0, 0, 0),
                borderWidth: 1.5,
            });
            page.drawText(sanitizeForPdfFont(title, boldFont), {
                x: margin + 12,
                y: yCursor - 20,
                size: 13,
                font: boldFont,
                color: rgb(0, 0, 0),
            });
            page.drawText(sanitizeForPdfFont(subtitle, regularFont), {
                x: margin + 12,
                y: yCursor - 36,
                size: 8.5,
                font: regularFont,
                color: rgb(0.15, 0.15, 0.15),
            });
            yCursor -= bannerHeight + 12;
        }

        yCursor = drawColumnHeaders(page, yCursor);
        return { page, yCursor };
    };

    let { page, yCursor } = startPage(true);

    rows.forEach((row, rowIndex) => {
        if (yCursor - dataRowHeight < margin + 18) {
            ({ page, yCursor } = startPage(false));
        }

        if (rowIndex % 2 === 1) {
            page.drawRectangle({
                x: margin,
                y: yCursor - dataRowHeight,
                width: totalTableWidth,
                height: dataRowHeight,
                color: rgb(0.985, 0.98, 0.965),
            });
        }

        let cursorX = margin;
        columns.forEach((col, colIndex) => {
            const cellText = fitCellText(row[colIndex] ?? "", regularFont, 8.2, col.width - 10);
            page.drawText(cellText, {
                x: cursorX + 5,
                y: yCursor - 13.5,
                size: 8.2,
                font: regularFont,
                color: rgb(0.1, 0.1, 0.1),
            });
            cursorX += col.width;
        });

        page.drawLine({
            start: { x: margin, y: yCursor - dataRowHeight },
            end: { x: margin + totalTableWidth, y: yCursor - dataRowHeight },
            thickness: 0.5,
            color: rgb(0.84, 0.84, 0.84),
        });

        yCursor -= dataRowHeight;
    });

    const pages = pdfDoc.getPages();
    pages.forEach((p, idx) => {
        p.drawText(`Orbix Certificate History  |  Page ${idx + 1} of ${pages.length}`, {
            x: margin,
            y: footerY,
            size: 7.5,
            font: regularFont,
            color: rgb(0.42, 0.42, 0.42),
        });
    });

    return pdfDoc.save();
}

function triggerBlobDownload(blob: Blob, filename: string): void {
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
}

const formatDisplayDate = (iso: string): string => {
    const parsed = new Date(iso);
    return Number.isNaN(parsed.getTime()) ? iso : parsed.toLocaleDateString();
};

const CERTIFICATE_COLUMNS: PdfTableColumn[] = [
    { header: "Credential ID", width: 130 },
    { header: "Recipient", width: 130 },
    { header: "Email", width: 145 },
    { header: "Award Title", width: 150 },
    { header: "Type", width: 72 },
    { header: "Event / Session", width: 92 },
    { header: "Issued Date", width: 58 },
];

function mapCertificateRows(certificates: CertificateItem[]): string[][] {
    return certificates.map((c) => [
        c.credentialCode,
        c.recipientName,
        c.recipientEmail || "-",
        c.title,
        c.certificateType.toUpperCase(),
        c.eventTitle || "-",
        formatDisplayDate(c.issueDate),
    ]);
}

const BATCH_COLUMNS: PdfTableColumn[] = [
    { header: "Batch Title", width: 185 },
    { header: "Event / Source", width: 145 },
    { header: "Template", width: 175 },
    { header: "Recipients", width: 95 },
    { header: "Status", width: 85 },
    { header: "Date", width: 92 },
];

function mapBatchRows(batches: CertificateBatchRecord[]): string[][] {
    return batches.map((b) => [
        b.title,
        b.eventTitle || b.issuanceSource.toUpperCase(),
        `${b.templateName || "Standard Design"} (v${b.templateVersion})`,
        `${b.successfulCount} / ${b.totalRecipients} Issued`,
        b.status.toUpperCase(),
        formatDisplayDate(b.createdAt),
    ]);
}

/** Builds CSV text for issued certificate rows. */
export function buildCertificatesCsv(certificates: CertificateItem[]): string {
    return buildTableCsv(
        CERTIFICATE_COLUMNS.map((c) => c.header),
        mapCertificateRows(certificates)
    );
}

/** Builds CSV text for sent batch rows. */
export function buildBatchesCsv(batches: CertificateBatchRecord[]): string {
    return buildTableCsv(
        BATCH_COLUMNS.map((c) => c.header),
        mapBatchRows(batches)
    );
}

function slugifyEventFilenamePart(eventTitle?: string | null): string {
    const cleaned = String(eventTitle || "")
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "")
        .slice(0, 64);
    return cleaned;
}

/** Resolves the title, subtitle, rows, and filenames for certificate PDF/CSV exports. */
export function buildCertificatesExportConfig(
    certificates: CertificateItem[],
    searchQuery?: string,
    eventTitle?: string | null
) {
    const trimmedEvent = String(eventTitle || "").trim();
    const reportTitle = trimmedEvent ? `Orbix - ${trimmedEvent} Certificates` : "Orbix - All Certificates";
    const filterNote = searchQuery?.trim() ? `  |  Filter: "${searchQuery.trim()}"` : "";
    const dateStr = new Date().toISOString().slice(0, 10);
    const eventSlug = slugifyEventFilenamePart(trimmedEvent);

    return {
        title: reportTitle,
        subtitle: `Exported ${new Date().toLocaleDateString()}  |  ${certificates.length} certificate(s)${filterNote}`,
        columns: CERTIFICATE_COLUMNS,
        rows: mapCertificateRows(certificates),
        csvFilename: eventSlug ? `orbix-${eventSlug}-certificates-${dateStr}.csv` : `orbix-certificates-${dateStr}.csv`,
        pdfFilename: eventSlug ? `orbix-${eventSlug}-certificates-${dateStr}.pdf` : `orbix-certificates-${dateStr}.pdf`,
    };
}

/** Triggers browser download of the issued certificates CSV report. */
export function downloadCertificatesCsv(certificates: CertificateItem[], eventTitle?: string | null): void {
    const csv = buildCertificatesCsv(certificates);
    const { csvFilename } = buildCertificatesExportConfig(certificates, undefined, eventTitle);
    triggerBlobDownload(new Blob([csv], { type: "text/csv;charset=utf-8;" }), csvFilename);
}

/** Triggers browser download of the sent batches CSV report. */
export function downloadBatchesCsv(batches: CertificateBatchRecord[], eventTitle?: string | null): void {
    const csv = buildBatchesCsv(batches);
    const dateStr = new Date().toISOString().slice(0, 10);
    const eventSlug = slugifyEventFilenamePart(eventTitle);
    const filename = eventSlug
        ? `orbix-${eventSlug}-batches-${dateStr}.csv`
        : `orbix-certificate-batches-${dateStr}.csv`;
    triggerBlobDownload(new Blob([csv], { type: "text/csv;charset=utf-8;" }), filename);
}

/** Generates and downloads a formatted PDF report of issued certificates. */
export async function downloadCertificatesPdf(
    certificates: CertificateItem[],
    searchQuery?: string,
    eventTitle?: string | null
): Promise<void> {
    const config = buildCertificatesExportConfig(certificates, searchQuery, eventTitle);
    const bytes = await buildTablePdf({
        title: config.title,
        subtitle: config.subtitle,
        columns: config.columns,
        rows: config.rows,
    });
    triggerBlobDownload(
        new Blob([bytes as unknown as BlobPart], { type: "application/pdf" }),
        config.pdfFilename
    );
}

/** Generates and downloads a formatted PDF report of sent certificate batches. */
export async function downloadBatchesPdf(
    batches: CertificateBatchRecord[],
    eventTitle?: string | null
): Promise<void> {
    const trimmedEvent = String(eventTitle || "").trim();
    const reportTitle = trimmedEvent ? `Orbix - ${trimmedEvent} Sent Batches` : "Orbix - Sent Batches";
    const bytes = await buildTablePdf({
        title: reportTitle,
        subtitle: `Exported ${new Date().toLocaleDateString()}  |  ${batches.length} batch(es)`,
        columns: BATCH_COLUMNS,
        rows: mapBatchRows(batches),
    });
    const dateStr = new Date().toISOString().slice(0, 10);
    const eventSlug = slugifyEventFilenamePart(trimmedEvent);
    const filename = eventSlug
        ? `orbix-${eventSlug}-batches-${dateStr}.pdf`
        : `orbix-certificate-batches-${dateStr}.pdf`;
    triggerBlobDownload(
        new Blob([bytes as unknown as BlobPart], { type: "application/pdf" }),
        filename
    );
}
