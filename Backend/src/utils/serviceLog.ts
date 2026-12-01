type LogLevel = "info" | "warn" | "error";

export function logServiceEvent(event: string, fields: Record<string, unknown> = {}, level: LogLevel = "info") {
    const write = level === "info" ? console.log : level === "warn" ? console.warn : console.error;
    write(JSON.stringify({ timestamp: new Date().toISOString(), level, service: "orbix-backend", event, ...fields }));
}
