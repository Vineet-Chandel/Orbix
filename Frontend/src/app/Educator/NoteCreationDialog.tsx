import { useEffect, useId, useRef } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { ArrowUpRight, X } from "lucide-react";
import { DocumentArt, FolderArt } from "./NoteCatalogueTiles";

export function NoteCreationDialog({ onClose, onFolder, onNote }: {
    onClose: () => void;
    onFolder: () => void;
    onNote: () => void;
}) {
    const dialog = useRef<HTMLDialogElement>(null);
    const title = useId();
    const reducedMotion = useReducedMotion();

    useEffect(() => {
        const element = dialog.current;
        element?.showModal();
        return () => element?.close();
    }, []);

    function select(action: () => void) {
        dialog.current?.close();
        onClose();
        action();
    }

    return <dialog ref={dialog} aria-labelledby={title}
        className="fixed inset-0 m-0 h-dvh max-h-none w-full max-w-none overflow-y-auto bg-transparent p-4 backdrop:bg-black/65 backdrop:backdrop-blur-sm open:grid open:place-items-center sm:p-8"
        onCancel={event => { event.preventDefault(); onClose(); }}
        onClick={event => { if (event.target === event.currentTarget) onClose(); }}>
        <motion.div initial={reducedMotion ? false : { opacity: 0, y: 10, scale: 0.985 }} animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={{ duration: reducedMotion ? 0 : 0.2 }}
            className="w-full max-w-3xl rounded-[24px] border-2 border-black bg-[#FAF6EE] p-4 text-neutral-950 shadow-[5px_5px_0_#000] sm:p-7">
            <header className="mb-4 flex items-center justify-between gap-3 sm:mb-6">
                <h2 id={title} className="text-xl font-semibold tracking-tight sm:text-2xl">Create new</h2>
                <button type="button" aria-label="Close creation chooser" onClick={onClose}
                    className="grid size-9 shrink-0 place-items-center rounded-lg border border-black bg-white hover:bg-neutral-100 focus-visible:outline-2 focus-visible:outline-offset-2">
                    <X size={18} aria-hidden="true" />
                </button>
            </header>
            <div className="grid grid-cols-2 gap-2.5 sm:gap-4">
                {[
                    { label: "New folder", detail: "Organize notes by subject.", illustration: <FolderArt name="Folder" />, animation: "note-folder-tile", action: onFolder },
                    { label: "New note", detail: "Upload a study document.", illustration: <DocumentArt subject="Note" format={null} />, animation: "note-catalogue-card", action: onNote },
                ].map(({ label, detail, illustration, animation, action }) => <button key={label} type="button" onClick={() => select(action)}
                    className={`${animation} group min-w-0 rounded-2xl border-2 border-black bg-white p-2 text-left shadow-[3px_3px_0_#000] focus-visible:outline-2 focus-visible:outline-offset-4 motion-safe:transition-transform motion-safe:hover:-translate-y-1 sm:p-3`}>
                    <div className="[&>span]:h-28 sm:[&>span]:h-44 [&_svg]:max-w-48">{illustration}</div>
                    <span className="mt-2.5 flex items-center justify-between gap-1 px-1 text-sm font-black sm:text-lg">
                        {label}
                        <ArrowUpRight size={17} aria-hidden="true" className="shrink-0 motion-safe:transition-transform motion-safe:group-hover:-translate-y-0.5 motion-safe:group-hover:translate-x-0.5" />
                    </span>
                    <span className="mt-1 block px-1 pb-1 text-xs font-semibold leading-tight text-neutral-600 sm:text-sm">{detail}</span>
                </button>)}
            </div>
        </motion.div>
    </dialog>;
}
