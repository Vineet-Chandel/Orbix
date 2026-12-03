import { motion, useReducedMotion, type HTMLMotionProps, type TargetAndTransition } from "framer-motion";

interface SquarePressProps {
    pressDepth?: number;
}

function useSquarePress(pressDepth: number, disabled: boolean): TargetAndTransition | undefined {
    const reducedMotion = useReducedMotion();
    if (disabled) return;

    return {
        translate: reducedMotion ? "0px 0px" : `${pressDepth}px ${pressDepth}px`,
        boxShadow: "0px 0px 0px transparent",
        transition: { duration: reducedMotion ? 0 : 0.09, ease: "easeOut" },
    };
}

export function SquarePressButton({
    pressDepth = 3,
    className,
    disabled,
    ...props
}: HTMLMotionProps<"button"> & SquarePressProps) {
    const ariaDisabled = props["aria-disabled"];
    const whileTap = useSquarePress(pressDepth, Boolean(disabled || ariaDisabled === true || ariaDisabled === "true"));

    return (
        <motion.button
            {...props}
            disabled={disabled}
            className={`orbix-square-press ${className ?? ""}`}
            style={{ translate: "0px 0px", ...props.style }}
            whileTap={whileTap}
        />
    );
}

export function SquarePressLink({
    pressDepth = 3,
    className,
    ...props
}: HTMLMotionProps<"a"> & SquarePressProps) {
    const ariaDisabled = props["aria-disabled"];
    const whileTap = useSquarePress(pressDepth, ariaDisabled === true || ariaDisabled === "true");

    return (
        <motion.a
            {...props}
            className={`orbix-square-press ${className ?? ""}`}
            style={{ translate: "0px 0px", ...props.style }}
            whileTap={whileTap}
        />
    );
}
