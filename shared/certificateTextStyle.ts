/** Saved legacy templates used flat style fields; nested editor style wins. */
export function resolveCertificateTextStyle<T extends { style?: object | undefined }>(element: T) {
    return { ...element, ...element.style } as T & NonNullable<T["style"]> & {
        fontSize?: number; fontWeight?: string; fontFamily?: string; color?: string;
        textAlign?: string; lineHeight?: number; letterSpacing?: number; textTransform?: string;
    };
}

export function certificateConfiguredFontSize(element: { height: number; maxFontSize?: number | undefined; style?: object | undefined }) {
    const style = resolveCertificateTextStyle(element);
    return Math.min(style.fontSize || 14, element.maxFontSize || Infinity, element.height / (style.lineHeight || 1.24));
}

export function transformCertificateText(value: string, transform?: string) {
    return transform === "uppercase" ? value.toUpperCase()
        : transform === "lowercase" ? value.toLowerCase()
        : transform === "capitalize" ? value.replace(/(^|\s)\p{L}/gu, letter => letter.toUpperCase())
        : value;
}

export function certificateTextFitPolicy(element: { type?: string | undefined; fieldKey?: string | undefined; fitPolicy?: "shrink" | "wrap" | "warn" | undefined }) {
    return element.fitPolicy ?? (element.fieldKey === "award.description" || element.type === "static-text" || element.type === "text" ? "wrap" : "shrink");
}
