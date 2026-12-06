import type { CertificateDesign } from "../certificateStudio.js";

/** Same saved design rendered by independent frontend and backend tests. */
export const certificateTypographyFixture: CertificateDesign = {
    page: { width: 600, height: 400, orientation: "landscape", unit: "pt" },
    background: { type: "color", color: "#ffffff" },
    elements: [
        { id: "flat", type: "text", content: "Legacy title", x: 50, y: 40, width: 500, height: 60, zIndex: 1, fontSize: 32, color: "#123456", fontWeight: "700" },
        { id: "nested", type: "static-text", text: "Nested style", x: 50, y: 120, width: 500, height: 60, zIndex: 2, fontSize: 32, style: { fontSize: 24, color: "#123456", fontWeight: "700" } },
    ],
};
