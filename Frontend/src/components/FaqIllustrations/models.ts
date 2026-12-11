export const FAQ_MODELS = ["keyboard", "key-characters", "retro-terminal", "undo", "macro-pad", "design-tea"] as const;
export type FaqModel = typeof FAQ_MODELS[number];

export function faqModelForIndex(index: number): FaqModel {
    return FAQ_MODELS[((index % FAQ_MODELS.length) + FAQ_MODELS.length) % FAQ_MODELS.length];
}

