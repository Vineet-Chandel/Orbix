import type { RequestHandler, ErrorRequestHandler } from 'express';
import { publicErrorMessage, safePublicErrorText, unexpectedErrorMessage } from '../../../shared/publicErrors.js';

const diagnosticFields = new Set([
    'error', 'stack', 'trace', 'detail', 'details', 'debug', 'diagnostics', 'cause', 'sql', 'query',
    'stderr', 'stdout', 'exception', 'providerresponse', 'providererror', 'errormessage',
    'errordescription', 'error_description', 'rawerror', 'technicaldetails', 'statustext',
]);

function publicCode(value: unknown): string | undefined {
    return typeof value === 'string' && value.length <= 64 && /^[A-Z]{2,}(?:_[A-Z0-9]+)*$/.test(value) && !value.startsWith('ERR_')
        && (value.includes('_') || safePublicErrorText(value)) ? value : undefined;
}

function cleanErrorPayload(value: unknown, field = ''): unknown {
    if (Array.isArray(value)) return value.map(item => cleanErrorPayload(item, field));
    if (value && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype) {
        return Object.fromEntries(Object.entries(value)
            .filter(([key]) => !diagnosticFields.has(key.toLowerCase()))
            .map(([key, item]) => [key, key === 'code' ? publicCode(item) : cleanErrorPayload(item, key.toLowerCase())]));
    }
    if (value instanceof Error) return undefined;
    return ['message', 'title', 'errors'].includes(field) ? publicErrorMessage(value) : value;
}

// Defense in depth for legacy controllers which serialize caught provider/SQL errors.
export const responsePrivacy: RequestHandler = (req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    const json = res.json.bind(res);
    const send = res.send.bind(res);
    let sendingJson = false;
    res.json = (body: any) => {
        if (res.statusCode >= 500) {
            const code = publicCode(body?.code);
            body = { success: false, ...(code ? { code } : {}), message: publicErrorMessage(undefined, res.statusCode, code) };
        } else if (res.statusCode >= 400 || body?.success === false) {
            body = body && typeof body === 'object' && Object.getPrototypeOf(body) === Object.prototype
                ? (typeof body.message === 'string' && !safePublicErrorText(body.message)
                    ? cleanErrorPayload({ ...body, success: false }) : cleanErrorPayload(body))
                : { success: false, message: unexpectedErrorMessage };
        }
        // Responses vary by session and current privacy settings. Redis handles safe caching.
        res.setHeader('Cache-Control', 'private, no-store');
        sendingJson = true;
        try { return json(body); }
        finally { sendingJson = false; }
    };
    res.send = (body?: any) => {
        if (!sendingJson && res.statusCode >= 400 && (res.statusCode >= 500 || req.path?.startsWith('/api/'))) {
            if (body && typeof body === 'object' && !Buffer.isBuffer(body)) return res.json(body);
            const message = res.statusCode < 500 ? safePublicErrorText(body) : undefined;
            if (!message) {
                res.setHeader('Cache-Control', 'private, no-store');
                res.type('text');
                return send(unexpectedErrorMessage);
            }
        }
        return send(body);
    };
    next();
};

export const safeUnhandledError: ErrorRequestHandler = (error, req, res, next) => {
    if (res.headersSent) return next(error);
    if (error?.type === 'entity.too.large') {
        res.status(413).json({ success: false, message: 'This upload is too large. Choose a smaller file and try again.' });
        return;
    }
    console.error({
        event: 'unhandled_request_error',
        method: req.method,
        code: error?.code,
        stack: error instanceof Error ? error.stack?.split('\n').filter(line => /^\s+at\s/.test(line)).slice(0, 7) : undefined,
    });
    res.status(500).json({ success: false, message: unexpectedErrorMessage });
};
