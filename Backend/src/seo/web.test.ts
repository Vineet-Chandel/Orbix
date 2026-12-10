import { gunzipSync } from 'node:zlib';
import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { IncomingMessage, ServerResponse } from 'node:http';
import { Socket } from 'node:net';
import { createSeoWeb } from './web.js';
import { createPublicRepository, PUBLIC_CLUB_SQL, PUBLIC_EVENT_SQL, type Query } from './publicRepository.js';
import { PUBLIC_EDUCATOR_ELIGIBILITY } from '../services/educators/publicProfiles.js';
const env = { SITE_URL:'https://theorbix.world',SEO_INDEXING_ENABLED:'true',NODE_ENV:'production' };
const template = '<!doctype html><html lang="en"><head><title data-orbix-seo>Orbix</title><meta data-orbix-seo name="robots" content="noindex,nofollow"></head><body><div id="root"></div></body></html>';
function repository() {
    return { page: async () => null, counts: async () => ({ clubs:1,events:0,educators:0 }), sitemap: async () => [{path:'/clubs/public',updatedAt:'2026-01-01'}] };
}
async function request(url: string, options: Parameters<typeof createSeoWeb>[0] = {}, headers: Record<string,string> = {}, existingApp?: express.Express, method = 'GET') {
    const app = existingApp || express(); if (!existingApp) app.use(createSeoWeb({ env, template, repository:repository(), render: () => '<main><h1>Public content</h1></main>', ...options }));
    return new Promise<{ status: number; headers: ReturnType<ServerResponse['getHeaders']>; body: string; bytes: Buffer }>((resolve,reject) => {
        const socket = new Socket();
        const req = new IncomingMessage(socket); req.method=method;req.url=url;req.headers={host:'theorbix.world',accept:'text/html',...headers};
        const res = new ServerResponse(req);
        res.end = ((chunk?: unknown) => {
            const body = chunk == null ? '' : String(chunk);
            const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(body);
            resolve({status:res.statusCode,headers:res.getHeaders(),body, bytes});
            res.emit('finish');
            socket.destroy();
            return res;
        }) as typeof res.end;
        const handle = app as unknown as (request: IncomingMessage, response: ServerResponse, next: (error?: unknown) => void) => void;
        handle(req,res,(error?: unknown) => { if (error) reject(error); else reject(new Error(`Unhandled route: ${url}`)); });
    });
}
test('initial public HTML has content, one title/canonical and parseable JSON-LD without JavaScript',async () => {
    const response = await request('/docs');assert.equal(response.status,200);
    assert.ok(response.body.includes('<h1>Public content</h1>'));assert.equal((response.body.match(/<title/g)||[]).length,1);
    assert.equal((response.body.match(/rel="canonical"/g)||[]).length,1);
    for (const block of response.body.matchAll(/<script data-orbix-seo type="application\/ld\+json">(.*?)<\/script>/g)) assert.ok(JSON.parse(block[1]!));
    assert.ok(String(response.headers['x-robots-tag']).startsWith('index'));
});
test('private pages return a noindex shell and never invoke the public data repository or renderer',async () => {
    const response = await request('/settings',{ repository:{ ...repository(),page:async()=>{throw Error('must not read private data');} },render:()=>{throw Error('must not render private content');} });
    assert.equal(response.status,200);assert.ok(String(response.headers['x-robots-tag']).includes('noindex'));assert.ok(!response.body.includes('rel="canonical"'));assert.ok(!response.body.includes('application/ld+json'));
});
test('real redirects and missing pages have correct HTTP statuses',async () => {
    const redirect=await request('/privacy-policy');assert.equal(redirect.status,308);assert.equal(redirect.headers.location,'/privacy');assert.equal(redirect.headers['cache-control'],'private, no-store');
    const trailing=await request('/docs/');assert.equal(trailing.status,308);assert.equal(trailing.headers.location,'/docs');
    const missing=await request('/docs/unknown');assert.equal(missing.status,404);assert.ok(String(missing.headers['x-robots-tag']).includes('noindex'));
});
test('private, deleted and unlisted dynamic records have no indexable document',async () => {
    const response=await request('/clubs/private');assert.equal(response.status,404);assert.ok(!response.body.includes('rel="canonical"'));
    const outage=await request('/clubs/private',{repository:{...repository(),page:async()=>{throw Error('database connection secret');}}});
    assert.equal(outage.status,503);assert.ok(!outage.body.includes('database connection secret'));
});
test('sitemaps split published entities, exclude private/static utility routes and fail safely',async () => {
    const index=await request('/sitemap.xml');assert.equal(index.status,200);assert.ok(index.body.includes('/sitemaps/clubs-1.xml'));assert.ok(!index.body.includes('profile'));
    const entries=await request('/sitemaps/static.xml');assert.ok(entries.body.includes('/docs'));assert.ok(!entries.body.includes('/auth/'));
    const outage=await request('/sitemap.xml',{repository:{...repository(),counts:async()=>{throw Error('secret');}}});assert.equal(outage.status,503);assert.ok(!outage.body.includes('secret'));
});
test('preview robots and sitemaps stay closed',async()=>{
    const robots=await request('/robots.txt',{env:{...env,SEO_INDEXING_ENABLED:'false'}});assert.ok(robots.body.includes('Disallow: /'));
    const sitemap=await request('/sitemap.xml',{env:{...env,SEO_INDEXING_ENABLED:'false'}});assert.ok(!sitemap.body.includes('<sitemap>'));
});
test('educator sitemap uses the same public visibility filter as educator profiles', async () => {
    const id = '16bd34e7-df84-4c27-aad2-abcdef012345';
    const query: Query = async sql => {
        assert.ok(sql.includes(PUBLIC_EDUCATOR_ELIGIBILITY));
        return sql.includes('COUNT(*)') ? { rows: [{ educators: 1 }] } : { rows: [{ public_id: id }] };
    };
    const options = { repository: createPublicRepository(query, env.SITE_URL) };
    assert.match((await request('/sitemap.xml', options)).body, /\/sitemaps\/educators-1\.xml/);
    assert.ok((await request('/sitemaps/educators-1.xml', options)).body.includes(`<loc>${env.SITE_URL}/educators/${id}</loc>`));
});
test('IndexNow serves the configured proof only on the indexable host', async () => {
    const key = 'orbix-test-key123';
    const options = { env: { ...env, INDEXNOW_KEY: key } };
    const proof = await request(`/${key}.txt`, options);
    assert.equal(proof.status, 200);
    assert.equal(proof.body, key);
    assert.match(String(proof.headers['content-type']), /^text\/plain/);
    assert.equal((await request(`/${key}.txt`, options, { host: 'preview.example.com' })).status, 404);
    assert.equal((await request(`/${key}.txt`, { env: { ...options.env, SEO_INDEXING_ENABLED: 'false' } })).status, 404);
});
test('SSR passes the host-scoped configuration and document status through to JavaScript', async () => {
    for (const [host, indexable] of [['theorbix.world', true], ['preview.example.com', false]] as const) {
        const result = await request('/docs', {}, { host });
        const config = JSON.parse(result.body.match(/id="orbix-site-config">([^<]+)/)![1]!);
        assert.equal(config.indexable, indexable);
        const payload = JSON.parse(result.body.match(/id="orbix-public-data">([^<]+)/)![1]!);
        assert.equal(payload.status, 200);
    }
});
test('only live public database projections enter SEO data; no contact/auth fields selected',async()=>{
    const seen: string[]=[];
    const query:Query=async(sql)=>{seen.push(sql);return {rows:[]};};
    const publicData=createPublicRepository(query,'https://theorbix.world');
    await publicData.page('/clubs/example');await publicData.page('/events/11111111-1111-4111-8111-111111111111');await publicData.sitemap('clubs',1);await publicData.sitemap('events',1);
    for(const sql of seen){assert.ok(sql.includes(PUBLIC_CLUB_SQL));assert.ok(!/SELECT \*|contact_phone|public_email|password|token/i.test(sql));}
    assert.ok(seen[1]?.includes(PUBLIC_EVENT_SQL));
});


test('large public HTML is compressed without changing the document or caching private state',async()=>{
    const response=await request('/docs',{ render:()=>'<main><h1>Public content</h1>'+ '<p>Documentation</p>'.repeat(100)+'</main>' },{'accept-encoding':'gzip'});
    assert.equal(response.headers['content-encoding'],'gzip');
    assert.ok(gunzipSync(response.bytes).toString().includes('<h1>Public content</h1>'));
    assert.equal(response.headers['cache-control'],'private, no-store');
});


test('static anonymous React bodies are reused without caching dynamic metadata',async()=>{
    const renderedPaths: string[] = [];
    const app=express();app.use(createSeoWeb({env,template,repository:repository(),render:(path)=>{renderedPaths.push(path);return '<main><h1>Documentation</h1></main>';}}));
    await request('/docs?utm_source=search',{}, {}, app);await request('/docs',{}, {}, app);
    assert.deepEqual(renderedPaths, ['/docs']);
});

test('withdrawing a public club takes effect on the next request rather than serving cached HTML',async()=>{
    let published=true,reads=0;const app=express();
    app.use(createSeoWeb({env,template,repository:{...repository(),page:async()=>{reads++;return published?{entity:{kind:'club',path:'/clubs/public',title:'Public Club',description:'A published organization.'}}:null;}},render:()=>'<main><h1>Public Club</h1></main>'}));
    assert.equal((await request('/clubs/public',{}, {}, app)).status,200);published=false;
    const withdrawn=await request('/clubs/public',{}, {}, app);assert.equal(withdrawn.status,404);assert.ok(!withdrawn.body.includes('<h1>Public Club</h1>'));assert.equal(reads,2);
});

test('authenticated dynamic documents never render anonymous data that bypasses viewer restrictions',async()=>{
    let reads=0;
    const response=await request('/clubs/public',{repository:{...repository(),page:async()=>{reads++;throw Error('must not bypass viewer checks');}},render:()=>{throw Error('must use authorized CSR flow');}},{cookie:'token=existing-session'});
    assert.equal(response.status,200);assert.equal(reads,0);assert.ok(String(response.headers['x-robots-tag']).includes('noindex'));assert.ok(!response.body.includes('application/ld+json'));
});

test('alternate hosts stay noindex even with the production environment enabled', async () => {
    const headers = { host: 'preview.example.com' };
    const response = await request('/docs', {}, headers);
    assert.match(String(response.headers['x-robots-tag']), /^noindex/);
    assert.ok(!response.body.includes('rel="canonical"'));
    assert.match((await request('/robots.txt', {}, headers)).body, /Disallow: \/\n/);
    assert.ok(!(await request('/sitemap.xml', {}, headers)).body.includes('<loc>'));
});

test('HTML assembly preserves literal dollar sequences in page content and metadata', async () => {
    const title = "Budget $& and $` and $'";
    const entity = { kind: 'club' as const, path: '/clubs/public', title, description: title };
    const result = await request(entity.path, {
        repository: { ...repository(), page: async () => ({ entity }) },
        render: () => '<main><h1>Budget $&</h1></main>',
    });
    assert.ok(result.body.includes('<h1>Budget $&</h1>'));
    assert.equal(JSON.parse(result.body.match(/id="orbix-public-data">([^<]+)/)![1]!).data.entity.title, title);
    assert.equal((result.body.match(/<\/head>/g) || []).length, 1);
});

test('direct index.html requests redirect to the canonical homepage path', async () => {
    const response = await request('/index.html');
    assert.equal(response.status, 308);
    assert.equal(response.headers.location, '/');
});

test('unlisted club links remain usable without including their details or metadata in server HTML', async () => {
    const response = await request('/clubs/unlisted', {
        repository: { ...repository(), isUnlistedClub: async () => true },
        render: () => { throw Error('unlisted club should use the client flow'); },
    });
    assert.equal(response.status, 200);
    assert.match(String(response.headers['x-robots-tag']), /^noindex/);
    assert.ok(!response.body.includes('rel="canonical"'));
    assert.ok(!response.body.includes('application/ld+json'));
});

test('static favicon and manifest assets return HTTP 200 with correct media types', async () => {
    const app = express();
    app.use(createSeoWeb({ env, template, repository: repository(), render: () => '<main><h1>Public</h1></main>' }));
    const checkAsset = async (path: string, mimeRegex: RegExp) => {
        const res = await request(path, {}, {}, app, 'HEAD');
        assert.equal(res.status, 200, `Expected 200 for ${path}`);
        assert.match(String(res.headers['content-type']), mimeRegex, `Expected ${mimeRegex} for ${path}`);
        assert.match(String(res.headers['cache-control']), /public|max-age/i, `Expected cache-control for ${path}`);
        assert.ok(Number(res.headers['content-length']) > 0, `Expected an asset at ${path}`);
    };
    await checkAsset('/favicon.ico', /image\/(vnd\.microsoft\.icon|x-icon)/);
    await checkAsset('/favicon-48.png', /^image\/png/);
    await checkAsset('/favicon-96.png', /^image\/png/);
    await checkAsset('/apple-touch-icon.png', /^image\/png/);
    await checkAsset('/icon-192.png', /^image\/png/);
    await checkAsset('/icon-512.png', /^image\/png/);
    await checkAsset('/favicon.svg', /^image\/svg\+xml/);
    await checkAsset('/site.webmanifest', /application\/(manifest\+json|json)/);
    await checkAsset('/fonts/typography.css', /^text\/css/);
    await checkAsset('/fonts/geist-latin-wght-normal.woff2', /^font\/woff2/);
    await checkAsset('/robots.txt', /^text\/plain/);

    // Isolated admin host must serve stylesheets & webfont assets referenced by the admin SPA shell
    const adminAssetsApp = express();
    adminAssetsApp.use(createSeoWeb({ env: enforcedHostEnv, template, repository: repository(), render: () => '<main><h1>Public</h1></main>' }));
    for (const [assetPath, mimeRegex] of [
        ['/fonts/typography.css', /^text\/css/],
        ['/fonts/geist-latin-wght-normal.woff2', /^font\/woff2/],
        ['/orbix-intro.css', /^text\/css/],
        ['/favicon.svg', /^image\/svg\+xml/],
    ] as const) {
        const res = await request(assetPath, {}, { host: 'admin.theorbix.world' }, adminAssetsApp, 'HEAD');
        assert.equal(res.status, 200, `Expected 200 for admin asset ${assetPath}`);
        assert.match(String(res.headers['content-type']), mimeRegex, `Expected ${mimeRegex} for admin asset ${assetPath}`);
        assert.ok(Number(res.headers['content-length']) > 0, `Expected non-empty asset at ${assetPath}`);
    }
    for (const badFontPath of ['/fonts', '/fonts/', '/fonts/missing.css', '/fonts/sub/typography.css', '/fonts/noext']) {
        const badRes = await request(badFontPath, {}, { host: 'admin.theorbix.world' }, adminAssetsApp, 'GET');
        assert.equal(badRes.status, 404, `Expected 404 for ${badFontPath}`);
        assert.ok(!String(badRes.headers['content-type'] || '').includes('text/html'), `404 for ${badFontPath} must not serve text/html`);
    }
});

const enforcedHostEnv = { ...env, SEO_ENFORCE_CANONICAL_HOST: 'true', ADMIN_ALLOWED_ORIGIN: 'https://admin.theorbix.world' };
test('canonical enforcement keeps isolated admin documents on the trusted admin host with security headers', async () => {
    for (const route of ['/admin', '/admin/signin', '/admin/dashboard', '/admin/analytics/overview', '/admin/onboarding/setup-mfa']) {
        const response = await request(route, { env: enforcedHostEnv, render: () => { throw Error('admin must not render public data'); } }, { host: 'admin.theorbix.world' });
        assert.equal(response.status, 200, route);
        assert.equal(response.headers.location, undefined);
        assert.match(String(response.headers['x-robots-tag']), /noindex,\s*nofollow/);
        assert.match(String(response.headers['cache-control']), /no-store/);
        assert.equal(response.headers['x-frame-options'], 'DENY');
        assert.equal(response.headers['referrer-policy'], 'no-referrer');
        assert.equal(response.headers['cross-origin-opener-policy'], 'same-origin');
        assert.match(String(response.headers['content-security-policy']), /frame-ancestors 'none'/);
        assert.ok(!response.body.includes('rel="canonical"'));
    }
    const normalized = await request('/admin/signin/?continue=1', { env: enforcedHostEnv }, { host:'admin.theorbix.world' });
    assert.equal(normalized.status, 308);
    assert.equal(normalized.headers.location, '/admin/signin?continue=1');
});
test('public canonical host and www alias keep public page behavior without exposing admin documents', async () => {
    const options = { env: enforcedHostEnv };
    const canonical = await request('/about', options);
    assert.equal(canonical.status, 200);
    assert.match(String(canonical.headers['x-robots-tag']), /^index/);
    const alias = await request('/about?x=1', options, { host: 'www.theorbix.world' });
    assert.equal(alias.status, 308);
    assert.equal(alias.headers.location, 'https://theorbix.world/about?x=1');
    for (const host of ['theorbix.world', 'www.theorbix.world']) {
        for (const route of ['/admin/signin','/admin%2fsignin','/ADMIN/signin','/api/admin/auth/csrf']) {
            const response = await request(route, options, { host, 'x-forwarded-host': 'admin.theorbix.world' });
            assert.equal(response.status, 404);
            assert.equal(response.headers.location, undefined);
        }
    }
});
test('unknown and spoofed hosts cannot redirect or obtain the isolated admin shell', async () => {
    const options = { env: enforcedHostEnv };
    for (const host of ['evil.example', 'admin.theorbix.world.evil.example', 'admin.theorbix.world:8080', 'admin.theorbix.world@evil.example']) {
        const response = await request('/admin/signin', options, { host, 'x-forwarded-host': 'admin.theorbix.world' });
        assert.equal(response.status, 421);
        assert.equal(response.headers.location, undefined);
    }
    for (const route of ['/about', '/api/seo/page?path=/events', '/robots.txt']) {
        const response = await request(route, options, { host:'admin.theorbix.world' });
        assert.equal(response.status, 404);
        assert.equal(response.headers.location, undefined);
    }
    for (const route of ['//evil.example/x', '/%2fexample.com', '/%5cevil.example', '/admin/../about']) {
        const response = await request(route, options, { host:'www.theorbix.world' });
        assert.equal(response.status, 404);
        assert.equal(response.headers.location, undefined);
    }
    const absent = await request('/admin/signin', { env: { ...enforcedHostEnv, ADMIN_ALLOWED_ORIGIN: undefined } }, { host:'admin.theorbix.world' });
    assert.equal(absent.status, 421);
});
test('SEO data healthcheck probes a supported dynamic public route, not the static homepage', async () => {
    const options = { env: enforcedHostEnv, repository: { ...repository(), page: async (pathname: string) => pathname === '/events' ? { events: [], page: 1, hasNext: false } : null } };
    const root = await request('/api/seo/page?path=/', options);
    assert.equal(root.status, 404);
    const events = await request('/api/seo/page?path=/events', options);
    assert.equal(events.status, 200);
    assert.equal(JSON.parse(events.body).success, true);
    assert.match(String(events.headers['cache-control']), /no-store/);
});
