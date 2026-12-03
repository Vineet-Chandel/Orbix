import type { Cell } from "../../../../shared/platformManagement/contracts";

const numbers = new Intl.NumberFormat("en-IN");

export function cellText(value: Cell | undefined) {
    if (value == null || value === "") return "—";
    if (typeof value === "boolean") return value ? "Yes" : "No";
    if (typeof value === "number") return numbers.format(value);
    return value;
}

export function columnLabel(key: string) {
    const spaced = key.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/_/g, " ");
    return spaced[0].toUpperCase() + spaced.slice(1);
}

export function statusTone(status: string) {
    const normalized = status.toLowerCase();
    if (/invalid|rejected|failed|revoked|suspended|blocked/.test(normalized)) return "danger";
    if (/pending|unverified|review|restricted|stale|inactive/.test(normalized)) return "warning";
    if (/verified|active|approved|published|issued|captured|success/.test(normalized)) return "positive";
    return "neutral";
}
