import { test } from 'node:test';
import assert from 'node:assert/strict';
import { responsePrivacy, safeUnhandledError } from './responsePrivacy.middleware.js';
import { maskPublicContacts, maskPublicEmail, maskPublicPhone } from '../../../shared/privacy/publicContact.js';
import { parseError } from '../../../Frontend/src/utils/errorParser.js';

function response(statusCode = 200, path = '/api/test') {
    let payload: any;
    const headers: Record<string, string> = {};
    const res: any = {
        statusCode,
        setHeader: (key: string, value: string) => { headers[key] = value; },
        json: (body: any) => res.send(JSON.stringify(body)),
        send: (body: any) => {
            try { payload = JSON.parse(body); } catch { payload = body; }
            return res;
        },
        type: () => res,
        status: (code: number) => { res.statusCode = code; return res; },
    };
    responsePrivacy({ path } as any, res, () => {});
    return { res, headers, payload: () => payload };
}

test('server errors suppress SQL, PII and provider details', () => {
    const { res, headers, payload } = response(500);
    res.json({ message: 'SELECT * FROM users', error: 'provider secret', user: { email: 'private@example.com' } });
    assert.deepEqual(payload(), { success: false, message: 'Something went wrong. Please try again.' });
    assert.equal(headers['Cache-Control'], 'private, no-store');
});

test('validation errors retain useful validation and machine codes without diagnostics', () => {
    const { res, payload } = response(400);
    res.json({ success: false, message: 'Name required', code: 'INVALID_NAME', error: 'SQL failed', details: { password: 'secret' }, stack: 'internal' });
    assert.deepEqual(payload(), { success: false, message: 'Name required', code: 'INVALID_NAME' });
});

test('uncaught exceptions use generic JSON instead of the Express HTML stack page', () => {
    const { res, payload } = response();
    safeUnhandledError(new Error('private details'), {} as any, res, () => {});
    assert.equal(res.statusCode, 500);
    assert.equal(JSON.stringify(payload()).includes('private details'), false);
});

test('public contacts mask aliases without mutating stored values', () => {
    const raw = { contactPhone: '+91 9312348844', contact_phone: '9312348844', publicEmail: 'person@gmail.com', contactEmail: 'lead@example.com', name: 'Club' };
    const masked = maskPublicContacts(raw);
    assert.equal(masked.contact_phone, '93******44');
    assert.equal(masked.contactPhone, '93******44');
    assert.equal(masked.publicEmail, 'p***@gmail.com');
    assert.equal(masked.contactEmail, 'l***@example.com');
    assert.equal(raw.contact_phone, '9312348844');
    assert.equal(JSON.stringify(masked).includes('9312348844'), false);
    assert.deepEqual(maskPublicContacts(masked), masked);
    assert.equal(maskPublicPhone('123'), '****');
    assert.equal(maskPublicPhone(null), null);
    assert.equal(maskPublicEmail('invalid'), '***');
});

test('database errors incorrectly classified as validation failures do not reveal schema details', () => {
    const { res, payload } = response(400);
    res.json({ message: 'relation private_users does not exist', error: 'query failed' });
    assert.equal(JSON.stringify(payload()).includes('private_users'), false);
    assert.equal(payload().success, false);
});

test('coded service failures use fixed public messages in place of developer instructions', async () => {
    const { res, payload } = response(503);
    res.json({ code: 'NOTE_PREVIEW_UNAVAILABLE', message: 'Install Poppler or set NOTES_PDF_RENDERER', diagnostics: { path: '/usr/bin/pdftoppm' } });
    assert.deepEqual(payload(), {
        success: false,
        code: 'NOTE_PREVIEW_UNAVAILABLE',
        message: 'We couldn’t prepare the PDF preview right now. Your draft is saved. Please try again shortly.',
    });
    const stale = Response.json({ code: 'NOTE_PREVIEW_UNAVAILABLE', message: 'Install Poppler' }, { status: 503 });
    assert.equal((await parseError(stale)).message, payload().message);
});

test('validation metadata survives while nested diagnostics and execution details are suppressed', () => {
    const { res, payload } = response(200);
    res.json({ success: false, code: 'INVALID_NAME_FOR_EVENT', message: 'TypeError: Cannot read properties of undefined',
        errors: [{ message: 'Name required', stderr: 'private' }, 'spawn pdftoppm ENOENT'], retryAfterSeconds: 3,
        repoUrl: 'https://github.com/example/project' });
    assert.deepEqual(payload(), {
        success: false, code: 'INVALID_NAME_FOR_EVENT', message: 'Something went wrong. Please try again.',
        errors: [{ message: 'Name required' }, 'Something went wrong. Please try again.'], retryAfterSeconds: 3,
        repoUrl: 'https://github.com/example/project',
    });
});

test('text errors and unstructured error responses never display execution output', async () => {
    const { res, payload } = response(400);
    res.send(Buffer.from('TypeError: private output'));
    assert.equal(payload(), 'Something went wrong. Please try again.');
    res.send('Command failed at /usr/bin/pdftoppm');
    assert.equal(payload(), 'Something went wrong. Please try again.');
    const text = new Response('private execution output', { status: 502 });
    assert.equal((await parseError(text)).message, 'Something went wrong. Please try again.');
    assert.equal((await parseError(new Error('{"path":"/private"}'))).message, 'Something went wrong. Please try again.');
});
