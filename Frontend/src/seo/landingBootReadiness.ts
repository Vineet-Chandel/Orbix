type MilestoneName = "demo-profile-mounted" | "below-card-mounted";

const completedMilestones = new Set<MilestoneName>();
const milestoneListeners = new Set<() => void>();
let highestProgress = 0;

export function normalizeBootPath(pathname: string): string {
    if (!pathname || pathname === "/") return "/";
    return pathname.replace(/\/+$/, "") || "/";
}

export function isLandingPreloaderPath(pathname: string): boolean {
    const normalized = normalizeBootPath(pathname);
    return normalized === "/" || normalized === "/clubs";
}

export function reportBootProgress(percent: number): void {
    if (typeof window === "undefined") return;
    const clamped = Math.max(0, Math.min(100, Math.round(percent)));
    if (clamped <= highestProgress) return;
    highestProgress = clamped;
    window.dispatchEvent(
        new CustomEvent("orbix:progress", { detail: { progress: clamped } })
    );
}

export function markBootMilestone(name: MilestoneName, progressAt?: number): void {
    completedMilestones.add(name);
    if (typeof progressAt === "number") {
        reportBootProgress(progressAt);
    }
    for (const listener of milestoneListeners) {
        listener();
    }
}

export function resetBootReadiness(): void {
    completedMilestones.clear();
    milestoneListeners.clear();
    highestProgress = 0;
}

function waitForMilestones(required: readonly MilestoneName[], timeoutMs: number): Promise<void> {
    if (required.every((m) => completedMilestones.has(m))) {
        return Promise.resolve();
    }
    return new Promise((resolve) => {
        let settled = false;
        const finish = () => {
            if (settled) return;
            settled = true;
            window.clearTimeout(timer);
            milestoneListeners.delete(check);
            resolve();
        };
        const check = () => {
            if (required.every((m) => completedMilestones.has(m))) {
                finish();
            }
        };
        const timer = window.setTimeout(finish, timeoutMs);
        milestoneListeners.add(check);
        check();
    });
}

function waitForElementImages(selectors: readonly string[], timeoutMs: number): Promise<void> {
    if (typeof document === "undefined") return Promise.resolve();
    const images: HTMLImageElement[] = [];
    for (const selector of selectors) {
        const container = document.querySelector(selector);
        if (!container) continue;
        const found = container.querySelectorAll("img");
        found.forEach((img) => {
            if (img.getAttribute("loading") !== "lazy") {
                images.push(img);
            }
        });
    }

    if (images.length === 0) return Promise.resolve();

    const perImage = images.map((img) => {
        if (img.complete) {
            return typeof img.decode === "function"
                ? img.decode().catch(() => undefined)
                : Promise.resolve();
        }
        return new Promise<void>((resolve) => {
            const done = () => {
                img.removeEventListener("load", onLoad);
                img.removeEventListener("error", done);
                resolve();
            };
            const onLoad = () => {
                if (typeof img.decode === "function") {
                    void img.decode().catch(() => undefined).finally(done);
                } else {
                    done();
                }
            };
            img.addEventListener("load", onLoad, { once: true });
            img.addEventListener("error", done, { once: true });
        });
    });

    return Promise.race([
        Promise.all(perImage).then(() => undefined),
        new Promise<void>((resolve) => window.setTimeout(resolve, timeoutMs)),
    ]);
}

function waitForFonts(timeoutMs: number): Promise<void> {
    if (typeof document === "undefined" || !("fonts" in document)) {
        return Promise.resolve();
    }
    return Promise.race([
        document.fonts.ready.then(() => undefined).catch(() => undefined),
        new Promise<void>((resolve) => window.setTimeout(resolve, timeoutMs)),
    ]);
}

function waitForPaintFrames(count = 2): Promise<void> {
    if (typeof requestAnimationFrame !== "function") {
        return Promise.resolve();
    }
    return new Promise((resolve) => {
        let remaining = count;
        const step = () => {
            remaining -= 1;
            if (remaining <= 0) resolve();
            else requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
    });
}

function waitForCounterAt100(timeoutMs: number): Promise<void> {
    if (typeof document === "undefined" || typeof window === "undefined") {
        return Promise.resolve();
    }
    const intro = document.getElementById("orbix-preloader-root");
    if (!intro || document.hidden) return Promise.resolve();
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches) {
        return Promise.resolve();
    }
    const counter = intro.querySelector(".orbix-intro__counter");
    if (!counter || counter.textContent === "100") {
        return Promise.resolve();
    }

    return new Promise((resolve) => {
        const deadline = performance.now() + timeoutMs;
        let rafId = 0;
        const poll = () => {
            if (
                !document.body.contains(intro) ||
                counter.textContent === "100" ||
                performance.now() >= deadline
            ) {
                cancelAnimationFrame(rafId);
                resolve();
                return;
            }
            rafId = requestAnimationFrame(poll);
        };
        rafId = requestAnimationFrame(poll);
    });
}

/**
 * Waits until the landing page hero demo profile and the component directly below
 * are fully mounted, measured, image-decoded, and painted, driving real 0 -> 100 progress.
 */
export async function waitForLandingReady(pathname: string): Promise<void> {
    if (typeof window === "undefined" || !isLandingPreloaderPath(pathname)) {
        return;
    }

    await waitForMilestones(["demo-profile-mounted", "below-card-mounted"], 8000);
    reportBootProgress(92);

    await waitForElementImages(["[data-orbix-demo-profile]", "[data-orbix-below-hero]"], 2000);
    reportBootProgress(96);

    await waitForFonts(600);
    reportBootProgress(98);

    await waitForPaintFrames(2);
    reportBootProgress(100);

    await waitForCounterAt100(650);
}
