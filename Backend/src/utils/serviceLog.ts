import { resolveTargetEnvironment } from "../database/config.js";

type LogLevel = "info" | "warn" | "error";
type LogFields = Record<string, unknown>;

const levelColors = { info: 32, warn: 33, error: 31 };
const categoryColors: Record<string, number> = {
    Server: 36, PostgreSQL: 34, Redis: 35, Migrations: 33, Worker: 36, API: 34,
};
const categories: Record<string, string> = {
    server: "Server", database: "PostgreSQL", redis: "Redis", migration: "Migrations",
    migrations: "Migrations", worker: "Worker",
};
const eventMessages: Record<string, string> = {
    "server.starting": "Starting backend",
    "server.listening": "Backend ready",
    "server.listen_failed": "Could not listen for connections",
    "server.start_failed": "Startup failed",
    "server.stopping": "Shutting down",
    "server.shutdown_failed": "Shutdown failed",
    "database.connected": "Connected",
    "database.check_failed": "Connection check failed",
    "database.legacy_schema_synced": "Legacy schema synced",
    "redis.ready": "Connected",
    "redis.connection_warning": "Connection warning",
    "migrations.checked": "Schema checked",
    "migrations.skipped": "Schema check skipped",
    "migration.applied": "Migration applied",
    "worker.started": "Started",
    "worker.stopped": "Stopped",
    "worker.start_failed": "Could not start",
};
const workerNames: Record<string, string> = {
    account_purge: "Account purge",
    email_delivery: "Email delivery",
    campaign_fanout: "Campaign fan-out",
    email_outbox: "Email outbox",
};
const fieldLabels: Record<string, string> = {
    pid: "PID", durationMs: "duration", startupMs: "startup", intervalMs: "interval",
    databaseMs: "database time", engine: "engine", databaseTime: "database clock",
    alreadyRecorded: "already applied",
    concurrencyPerPrimaryQueue: "concurrency per queue",
};

// Braille rendering of the Orbix star/orbit mark in Frontend/public/favicon.svg.
const logo = [
    "                             ⢀⡠⠊",
    "                           ⢀⡴⠋",
    "                         ⢀⣴⠏",
    "        ⢀⣀⣤⣤⣶⣶⣶⣦⣤⣄⣀    ⢀⣴⠟⠁",
    "     ⢀⣤⣾⣿⠿⠟⠛⠛⠛⠛⠿⢿⣿⣿⣷⣦⡀⢴⠟⠁",
    " ⠠⡀⢀⣴⣿⠟⠉         ⠈⠙⢿⣿⣿⣦⡀",
    "  ⢻⣾⡟⠁           ⣠⣾⠆⠙⣿⣿⣷⡄",
    "⠑⢄⡈⠏           ⣠⣾⡿⠃  ⠈⣿⣿⣷",
    " ⢈⠻⣦⡀       ⢀⣴⣿⡿⠋     ⢸⣿⣿⡆",
    " ⢸⣷⠈⢿⣷⣄   ⢀⣴⣿⣿⠋        ⣿⣿⡇",
    "  ⣿  ⠙⢿⣷⣶⣾⣿⣿⠟⠁        ⢰⣿⣿",
    "  ⠹⣇  ⢸⣿⣿⣿⣿⡏         ⢀⣾⣿⠏",
    "   ⠙⣦⠠⣾⡿⠿⠿⣿⣿⣄       ⢀⣾⣿⠋",
    "   ⢀⣌⠳⣬⡀   ⠙⢿⣧⡀   ⣀⣴⣿⠟⠁",
    "  ⡰⠛⠁  ⠙⠳⠦⣤⣤⣄⣌⠻⣦⡐⠾⠟⠉",
    " ⠊          ⠈⠉ ⠈⠓⢄",
];

const wordmark = [
    " ⣿⣿⣿⣿⣿   ⣿⣿⣿⣿⣿⣿   ⣿⣿⣿⣿⣿⣿   ⣿⣿⣿⣿⣿  ⣿⣿   ⣿⣿",
    "⣿⣿   ⣿⣿  ⣿⣿   ⣿⣿  ⣿⣿   ⣿⣿   ⣿⣿⣿   ⣿⣿   ⣿⣿",
    "⣿⣿   ⣿⣿  ⣿⣿   ⣿⣿  ⣿⣿   ⣿⣿   ⣿⣿⣿    ⣿⣿ ⣿⣿",
    "⣿⣿   ⣿⣿  ⣿⣿⣿⣿⣿⣿   ⣿⣿⣿⣿⣿⣿    ⣿⣿⣿     ⣿⣿⣿",
    "⣿⣿   ⣿⣿  ⣿⣿⣿⣿     ⣿⣿   ⣿⣿   ⣿⣿⣿     ⣿⣿⣿",
    "⣿⣿   ⣿⣿  ⣿⣿ ⣿⣿    ⣿⣿   ⣿⣿   ⣿⣿⣿    ⣿⣿ ⣿⣿",
    "⣿⣿   ⣿⣿  ⣿⣿  ⣿⣿   ⣿⣿   ⣿⣿   ⣿⣿⣿   ⣿⣿   ⣿⣿",
    " ⣿⣿⣿⣿⣿   ⣿⣿   ⣿⣿  ⣿⣿⣿⣿⣿⣿   ⣿⣿⣿⣿⣿  ⣿⣿   ⣿⣿",
];

function usePrettyLogs() {
    if (process.env.ORBIX_LOG_FORMAT === "pretty") return true;
    if (process.env.ORBIX_LOG_FORMAT === "json") return false;
    return process.stdout.isTTY && resolveTargetEnvironment() === "development";
}

function color(text: string, code: number, stream: NodeJS.WriteStream) {
    if (!stream.isTTY || process.env.NO_COLOR !== undefined || process.env.TERM === "dumb") return text;
    return `\x1b[${code}m${text}\x1b[0m`;
}

function singleLine(value: unknown) {
    return String(value).replace(/[\x00-\x1f\x7f-\x9f\u2028\u2029]/g, (char) =>
        char === "\n" ? "\\n" : char === "\r" ? "\\r" : char === "\t" ? "\\t"
            : `\\u${char.charCodeAt(0).toString(16).padStart(4, "0")}`,
    );
}

function formatDetails(fields: LogFields, stream: NodeJS.WriteStream) {
    return Object.entries(fields).filter(([, value]) => value !== undefined).map(([key, value]) => {
        const label = fieldLabels[key] ?? key.replace(/[A-Z]/g, (letter) => ` ${letter.toLowerCase()}`);
        const text = `${label}=${singleLine(value)}${key.endsWith("Ms") ? " ms" : ""}`;
        return key === "error" ? color(text, 31, stream) : text;
    }).join("  ·  ");
}

function formatLine(timestamp: string, level: LogLevel, category: string, message: string, fields: LogFields, stream: NodeJS.WriteStream) {
    const time = color(`${timestamp.slice(11, 23)}Z`, 2, stream);
    const badge = color(level.toUpperCase().padEnd(5), levelColors[level], stream);
    const section = color(category.padEnd(10), categoryColors[category] ?? 36, stream);
    const details = formatDetails(fields, stream);
    return `${time}  ${badge}  ${section}  ${message}${details ? `  ·  ${details}` : ""}`;
}

export function printStartupBanner() {
    if (!usePrettyLogs()) return;
    const stream = process.stdout;
    const logoWidth = Math.max(...logo.map((row) => row.length));
    const wordmarkWidth = Math.max(...wordmark.map((row) => row.length));
    const indent = "  ";
    const gap = "    ";
    const supportsSideTitle = !stream.columns || stream.columns >= indent.length + logoWidth + gap.length + wordmarkWidth;
    const titleStart = Math.floor((logo.length - wordmark.length) / 2);
    const bannerColor = (row: number, height: number) => row < height / 2 ? 36 : 35;
    const lines = logo.map((row, index) => {
        const title = supportsSideTitle ? wordmark[index - titleStart] : undefined;
        const mark = title === undefined ? row : row.padEnd(logoWidth);
        const rowColor = bannerColor(index, logo.length);
        const line = `${indent}${color(mark, rowColor, stream)}`;
        return title === undefined ? line : `${line}${gap}${color(title, rowColor, stream)}`;
    });
    if (!supportsSideTitle) {
        const title = wordmarkWidth + indent.length <= stream.columns ? wordmark : ["ORBIX"];
        lines.push("", ...title.map((row, index) => `${indent}${color(row, bannerColor(index, title.length), stream)}`));
    }
    console.log(`\n${lines.join("\n")}\n`);
}

export function logServiceEvent(event: string, fields: LogFields = {}, level: LogLevel = "info") {
    const write = level === "info" ? console.log : level === "warn" ? console.warn : console.error;
    const timestamp = new Date().toISOString();
    if (!usePrettyLogs()) {
        write(JSON.stringify({ timestamp, level, service: "orbix-backend", event, ...fields }));
        return;
    }

    const group = event.split(".")[0] ?? "";
    const category = categories[group] ?? singleLine(group);
    const { worker, ...details } = fields;
    const message = event === "database.check_failed" && String(details.error).includes("getaddrinfo ENOTFOUND")
        ? "Could not resolve database hostname"
        : eventMessages[event] ?? singleLine(event);
    const summary = event === "migrations.checked"
        ? { applied: details.applied, alreadyRecorded: details.alreadyRecorded, pending: details.pending }
        : details;
    const workerName = worker === undefined ? "" : `${workerNames[String(worker)] ?? singleLine(worker)} · `;
    const stream = level === "info" ? process.stdout : process.stderr;
    write(formatLine(timestamp, level, category, `${workerName}${message}`, summary, stream));
}

export function logApiRequest(fields: LogFields & { method: string; namespace: string; route: string; status: number }) {
    if (!usePrettyLogs()) {
        console.info(JSON.stringify({ event: "api_request", ...fields }));
        return;
    }

    const { method, namespace, route, status, ...details } = fields;
    const level = status >= 500 ? "error" : status >= 400 ? "warn" : "info";
    const message = `${singleLine(method)} ${singleLine(route)} [${singleLine(namespace)}] → ${status}`;
    console.info(formatLine(new Date().toISOString(), level, "API", message, details, process.stdout));
}
