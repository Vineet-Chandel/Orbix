export const BIXIE_EXPRESSIONS = [
    "neutral", "happy", "big-smile", "laughing", "wink", "cute", "excited", "surprised", "amazed", "thinking",
    "love", "adore", "blushing", "shy", "embarrassed", "sad", "crying", "very-sad", "angry", "furious", "cool",
    "confident", "determined", "focused", "relaxed", "sleepy", "tired", "bored", "disappointed", "annoyed", "idea", "got-it",
    "yes", "no", "loading", "processing", "success", "error", "warning", "question", "greeting", "celebrating",
    "coding", "reading", "drinking", "working", "eating", "listening", "music-vibe", "gaming", "watery-eyes", "single-tear", "heavy-crying", "tears-of-joy", "tongue-out", "speaking",
] as const;
export type BixieMood = typeof BIXIE_EXPRESSIONS[number];

type Eye = "open" | "smile" | "closed" | "wink" | "star" | "heart" | "narrow" | "cross" | "distressed";
type Mouth = "cat" | "smile" | "open" | "round" | "sad" | "grimace" | "tongue" | "speaking" | "distress";
export type Expression = { eye: Eye; mouth: Mouth; brow: number; blush: number; tear?: number; accessory?: "glasses" | "tears" | "sparkles" | "question" | "idea" | "anger" | "sleep" | "loading" | "check" | "warning" | "laptop" | "book" | "cup" | "wave" | "cookie" | "music" | "gamepad" };
const base: Expression = { eye: "open", mouth: "cat", brow: 0, blush: .14 };
const e = (patch: Partial<Expression>): Expression => ({ ...base, ...patch });
export const EXPRESSION: Record<BixieMood, Expression> = {
    neutral: base, happy: e({eye:"smile",mouth:"smile"}), "big-smile":e({eye:"smile",mouth:"open",blush:.5}),
    laughing:e({eye:"smile",mouth:"open",blush:.7}), wink:e({eye:"wink",mouth:"smile"}), cute:e({eye:"smile",blush:.45}),
    excited:e({eye:"star",mouth:"open",accessory:"sparkles",blush:.55}), surprised:e({mouth:"round",brow:-.2}),
    amazed:e({eye:"star",mouth:"round",accessory:"sparkles",blush:.35}), thinking:e({eye:"narrow",accessory:"question"}),
    love:e({eye:"heart",mouth:"smile",blush:.65}), adore:e({eye:"smile",mouth:"cat",blush:1}), blushing:e({blush:.8}), shy:e({eye:"closed",blush:.65}),
    embarrassed:e({eye:"narrow",blush:.75}), sad:e({mouth:"sad",brow:-.6}), crying:e({eye:"distressed",mouth:"sad",brow:-.65,accessory:"tears",tear:1}),
    "very-sad":e({eye:"closed",mouth:"sad",brow:-.8}), angry:e({eye:"narrow",mouth:"sad",brow:.7,accessory:"anger"}),
    furious:e({eye:"narrow",mouth:"grimace",brow:1,accessory:"anger"}), cool:e({accessory:"glasses",mouth:"smile"}),
    confident:e({eye:"narrow",mouth:"smile",brow:.3}), determined:e({eye:"narrow",brow:.85}), focused:e({eye:"narrow",brow:.35}),
    relaxed:e({eye:"closed",mouth:"smile"}), sleepy:e({eye:"closed",accessory:"sleep"}), tired:e({eye:"narrow",mouth:"round"}),
    bored:e({eye:"narrow",mouth:"sad"}), disappointed:e({eye:"narrow",mouth:"sad",brow:-.3}), annoyed:e({eye:"narrow",brow:.45}),
    idea:e({eye:"smile",mouth:"open",accessory:"idea"}), "got-it":e({eye:"smile",mouth:"open",accessory:"check"}),
    yes:e({mouth:"smile",accessory:"check"}), no:e({eye:"closed",mouth:"sad"}), loading:e({accessory:"loading"}),
    processing:e({eye:"narrow",accessory:"loading"}), success:e({eye:"smile",mouth:"open",accessory:"check"}),
    error:e({eye:"cross",mouth:"grimace",accessory:"warning"}), warning:e({mouth:"round",accessory:"warning"}),
    question:e({accessory:"question"}), greeting:e({eye:"smile",mouth:"open",accessory:"wave"}),
    celebrating:e({eye:"smile",mouth:"open",accessory:"sparkles"}), coding:e({eye:"narrow",accessory:"laptop"}),
    reading:e({accessory:"book"}), drinking:e({mouth:"round",accessory:"cup"}), working:e({eye:"narrow",accessory:"laptop"}),
    eating:e({eye:"smile",mouth:"open",accessory:"cookie"}), listening:e({accessory:"music"}),
    "music-vibe":e({eye:"closed",mouth:"smile",accessory:"music"}), gaming:e({eye:"narrow",mouth:"smile",accessory:"gamepad"}),
    "watery-eyes":e({mouth:"sad",brow:-.4,accessory:"tears",tear:.17}),
    "single-tear":e({mouth:"sad",brow:-.55,accessory:"tears",tear:.55}),
    "heavy-crying":e({eye:"distressed",mouth:"distress",brow:-.8,accessory:"tears",tear:1.35}),
    "tears-of-joy":e({eye:"smile",mouth:"open",blush:.7,tear:.75,accessory:"tears"}),
    "tongue-out":e({eye:"wink",mouth:"tongue",blush:.4}), speaking:e({mouth:"speaking"}),
};
