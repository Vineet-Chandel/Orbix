export class EducatorError extends Error {
    constructor(
        readonly status: number,
        readonly code: string,
        message: string,
        readonly providerStatus?: number,
        readonly providerCode?: number,
        readonly providerSubcode?: number,
    ) {
        super(message);
    }
}
