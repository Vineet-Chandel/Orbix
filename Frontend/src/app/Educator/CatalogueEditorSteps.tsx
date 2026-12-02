import { useId } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { Check } from "lucide-react";

export const catalogueEditorInput = "mt-1.5 block w-full rounded-lg border border-neutral-400 bg-white px-3 py-2.5 text-sm font-normal focus:border-black focus:outline focus:outline-1";
export const notePublishingSteps = ["Details", "Upload", "Verification", "Publish"] as const;

export function CatalogueEditorSteps<Step extends string>({ steps, step, busy, canOpen, completed, onStep }: {
    steps: readonly Step[];
    step: Step;
    busy: boolean;
    canOpen: (step: Step) => boolean;
    completed: (step: Step) => boolean;
    onStep: (step: Step) => void;
}) {
    const stepIndicator = useId();
    const reducedMotion = useReducedMotion();

    return (
        <ol aria-label="Publishing steps" className="mb-6 grid grid-cols-4 border-b border-black/10">
            {steps.map((item, index) => <li key={item} className="min-w-0">
                <button type="button" aria-current={step === item ? "step" : undefined}
                    disabled={busy || !canOpen(item)}
                    onClick={() => onStep(item)}
                    className={`relative flex min-h-12 w-full flex-col items-center justify-center gap-1 px-1 py-1 text-center text-[11px] font-bold leading-tight focus-visible:outline focus-visible:outline-offset-2 disabled:opacity-50 sm:flex-row sm:gap-2 sm:text-sm ${step === item ? "text-black" : "text-neutral-600 hover:text-black"}`}>
                    <span aria-hidden="true" className="grid size-5 shrink-0 place-items-center rounded-full bg-[#FAF6EE]">
                        {completed(item) ? <Check size={13} /> : index + 1}
                    </span>
                    {item}
                    {step === item && <motion.span aria-hidden="true" layoutId={stepIndicator}
                        transition={reducedMotion ? { duration: 0 } : { type: "spring", stiffness: 420, damping: 34 }}
                        className="pointer-events-none absolute inset-x-0 -bottom-px h-0.5 bg-black" />}
                </button>
            </li>)}
        </ol>
    );
}
