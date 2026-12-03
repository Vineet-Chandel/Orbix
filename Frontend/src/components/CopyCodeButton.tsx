import { useEffect, useRef, useState, type ReactNode } from "react";
import { Copy, CopyCheck, X } from "lucide-react";
import { OrbixButton } from "./ui/button/OrbixButton";

type CopySource = { text: string | null | undefined; copy?: never } | { text?: never; copy: () => Promise<boolean> };

type Props = CopySource & {
    label?: string;
    className?: string;
    iconClassName?: string;
    children?: ReactNode;
    standard?: boolean;
};

export function CopyCodeButton({ text, copy, label = "Copy code", className, iconClassName = "size-4", children, standard = false }: Props) {
    const [feedback, setFeedback] = useState<{ text: typeof text; result: "success" | "error" }>();
    const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
    const request = useRef(0);
    const result = feedback?.text === text ? feedback?.result : undefined;

    useEffect(() => () => {
        request.current++;
        clearTimeout(timer.current);
    }, []);

    async function handleCopy() {
        const version = ++request.current;
        clearTimeout(timer.current);
        setFeedback(undefined);

        let succeeded = false;
        try {
            if (copy) succeeded = await copy();
            else if (text && navigator.clipboard?.writeText) {
                await navigator.clipboard.writeText(text);
                succeeded = true;
            }
        } catch {
            // The error icon and live region provide feedback when clipboard access fails.
        }
        if (request.current !== version) return;
        setFeedback({ text, result: succeeded ? "success" : "error" });
        timer.current = setTimeout(() => setFeedback(undefined), 1800);
    }

    const Icon = result === "success" ? CopyCheck : result === "error" ? X : Copy;
    const icon = <Icon aria-hidden="true" className={`${iconClassName} shrink-0 ${result === "success" ? "orbix-copy-confirmed" : ""}`} />;
    return <>
        {standard ? <OrbixButton variant="white" size="md" className={`orbix-copy-button ${className ?? ""}`}
            onClick={handleCopy} disabled={!copy && !text} aria-label={label} icon={icon}>
            {result === "success" ? "Copied" : children ?? "Copy code"}
        </OrbixButton> : <button type="button" onClick={handleCopy} disabled={!copy && !text}
            aria-label={label} title={label}
            className={`orbix-copy-button ${className ?? "inline-flex size-9 shrink-0 items-center justify-center rounded-lg border-2 border-black bg-white text-black shadow-[2px_2px_0px_#000] hover:bg-neutral-100 disabled:opacity-50"}`}>
            {children}
            {icon}
        </button>}
        <span role="status" className="sr-only">
            {result === "success" ? "Copied to clipboard." : result === "error" ? "Couldn’t copy. Select and copy the code manually." : ""}
        </span>
    </>;
}
