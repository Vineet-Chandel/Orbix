// The sprites are 24 columns wide. Separate light pixels let each landmark
// turn on its own screen, marquee, or recording light when selected.
export const authLandmarks = {
    personal: [
        "........................",
        "..LLLLLLLLLLLLLLL.......",
        ".LMMMMMMMMMMMMMMMD......",
        ".LDGGGGGGGGGGGGDMD......",
        ".LDGGSSGSSSSGGGDMD.LLL..",
        ".LDGSGGGGGGGGGGDMD.LMMD.",
        ".LDGGSGSSSSSGGGDMD.LDMD.",
        ".LDGSGGGGGGGGGGDMD.LDMD.",
        ".LDGGSSGSSSSSSGDMD.LMMD.",
        ".LDGGGGGGGGGGGGDMD.LSMD.",
        ".LDDDDDDDDDDDDDDMD.LMMD.",
        ".LMMMMMMMMMMMMMMMD.LMMD.",
        "..DDDDDDLMLDDDDDD..LDD..",
        ".......DLMLD............",
        "......LLLLLLL...........",
        ".LLLLLLLLLLLLLLLLLLLLL..",
        "LMMMMMMMMMMMMMMMMMMMMMD.",
        "LMWWWWWWWWWWMMMWWMMMMMD.",
        "LMMMMMMMMMMMMMMMMMMMMMD.",
        ".DDDDDDDDDDDDDDDDDDDDD..",
        "..LM...............LM...",
    ],
    club: [
        "........................",
        "...........L............",
        "...........LSSSS........",
        "...........LSS..........",
        "...........L............",
        ".......LLLLLLLLLL.......",
        ".....LMMMLMMMLMMMLL.....",
        "...LMMMLMMMLMMMLMMMLL...",
        "..LLLLLLLLLLLLLLLLLLLL..",
        "..DSSDDSSDDSSDDSSDDSSD..",
        "...LMGGGGGGGGGGGGGGML...",
        "...LMGGGGGGGGGGGGGGML...",
        "...LMGG..WWW..GGGGGML...",
        "...LM.OO.WOW..OO.GGML...",
        "...LM.OO.LLL..OO.GGML...",
        "...LM.WW.LML..MM.GGML...",
        "...LM.WW.LML..MM.GGML...",
        "....L.DD.D.D..DD.LLL....",
        "...LLLLLLLLLLLLLLLLLL...",
        "..LMMMMMMMMMMMMMMMMMMD..",
        ".DDDDDDDDDDDDDDDDDDDDDD.",
    ],
    educator: [
        "....................D...",
        ".................LLLLD..",
        ".................LSSLD..",
        ".................LLLLD..",
        ".LLLLLLLLLLLLLL....D....",
        ".LMMMMMMMMMMMMD....D....",
        ".LDGGGGGGGGGDMD....D....",
        ".LDGGSGGGGGGDMD....D....",
        ".LDGGSSGGGGGDMD....D....",
        ".LDGGSSSGGGGDMD....D....",
        ".LDGGSSSSGGGDMD....D....",
        ".LDGGSSSGGGGDMD....D....",
        ".LDGGSSGGGGGDMD.LLLDLD..",
        ".LDGGSGGGGGGDMD.LSMMGDD.",
        ".LDGGGGGGGGGDMD.LMMGGWD.",
        ".LMMMMMMMMMMMMD.LMMMGDD.",
        "..DDDDDLMLDDDD..DDDDDD..",
        "......LLLLL.......LM....",
        ".................LDDL...",
        "................LD..DL..",
        "...............LD....DL.",
    ],
} as const;

export const landmarkPixels = Object.fromEntries(
    Object.entries(authLandmarks).map(([workspace, rows]) => {
        const pixels: Record<string, string[]> = {};
        rows.forEach((row, y) => {
            [...row].forEach((shade, x) => {
                if (shade === ".") return;
                (pixels[shade] ??= []).push(`calc(${x} * var(--art-pixel)) calc(${y} * var(--art-pixel)) currentColor`);
            });
        });
        return [workspace, Object.entries(pixels).map(([shade, shadows]) => ({ shade, shadows: shadows.join(",") }))];
    }),
);
