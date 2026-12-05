// Run outside restricted sandboxes against the isolated production-mode fixture.
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { createInterface } from 'node:readline/promises';
import { performance } from 'node:perf_hooks';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const publicOrigin = 'https://orbix-public.test:8443';
const adminOrigin = 'https://orbix-admin.test:8443';
const out = process.env.ORBIX_BENCHMARK_OUTPUT || 'orbix-browser-results.json';
const interactive = process.env.ORBIX_ACCOUNT_TESTS === '1';
const rl = interactive ? createInterface({ input: process.stdin, output: process.stdout }) : null;
const rows = [];
const browser = await chromium.launch({ headless: !interactive, ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE } : {}), args: ['--host-resolver-rules=MAP orbix-public.test 127.0.0.1, MAP orbix-admin.test 127.0.0.1'] });
const publicPaths = ['/', '/clubs', '/platform', '/events', '/blogs', '/docs', '/about', '/privacy', '/terms', '/notes', '/auth/signin', '/auth/signup', '/customers', '/pricing', '/card', '/platforms', '/events-showcase'];
// Optional fixture paths for public event, club, educator, note and certificate IDs.
for (const path of (process.env.ORBIX_PUBLIC_FIXTURE_PATHS || '').split(',').filter(Boolean)) {
    assert.ok(path.startsWith('/') && !path.startsWith('//') && !path.includes('\\') && new URL(path, publicOrigin).origin === publicOrigin);
    publicPaths.push(path);
}
async function context(mode) {
    const c = await browser.newContext({ ignoreHTTPSErrors: true, viewport: mode === 'mobile' ? { width: 390, height: 844 } : { width: 1440, height: 900 }, isMobile: mode === 'mobile', hasTouch: mode === 'mobile' });
    await c.addInitScript(() => {
        const metrics = window.__orbixBench = { fcp: null, lcp: null, cls: 0, tasks: [], events: [], ready: null, loader: null };
        for (const type of ['paint','largest-contentful-paint','layout-shift','longtask','event']) {
            try { new PerformanceObserver(list => { for (const e of list.getEntries()) {
                if (type === 'paint' && e.name === 'first-contentful-paint') metrics.fcp = e.startTime;
                if (type === 'largest-contentful-paint') metrics.lcp = e.startTime;
                if (type === 'layout-shift' && !e.hadRecentInput) metrics.cls += e.value;
                if (type === 'longtask') metrics.tasks.push({ start: e.startTime, duration: e.duration });
                if (type === 'event' && e.interactionId) metrics.events.push(e.duration);
            }}).observe({ type, buffered: true, ...(type === 'event' ? { durationThreshold: 16 } : {}) }); } catch { /* unsupported observer is reported as unavailable */ }
        }
        window.addEventListener('orbix:ready', () => { metrics.ready = performance.now(); }, { once: true });
        let seen = false;
        const mo = new MutationObserver(() => {
            if (document.getElementById('orbix-preloader-root')) seen = true;
            else if (seen && metrics.loader === null) { metrics.loader = performance.now(); mo.disconnect(); }
        });
        mo.observe(document, { childList: true, subtree: true });
    });
    return c;
}
async function measure(c, mode, origin, path, cache, account='public') {
    const page = await c.newPage();
    const cdp = await c.newCDPSession(page);
    await cdp.send('Network.enable');
    if (cache === 'cold') await cdp.send('Network.clearBrowserCache');
    if (mode === 'mobile') {
        await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
        await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 150, downloadThroughput: 200000, uploadThroughput: 93750 });
    }
    const requests = new Map();
    cdp.on('Network.requestWillBeSent', e => {
        const u = new URL(e.request.url);
        requests.set(e.requestId, { path: u.origin === origin ? u.pathname : '<external>', method: e.request.method, type: e.type, start: e.timestamp, bytes: null });
    });
    cdp.on('Network.loadingFinished', e => { const r=requests.get(e.requestId); if(r) { r.bytes=e.encodedDataLength; r.durationMs=(e.timestamp-r.start)*1000; } });
    const start = performance.now();
    try {
        const response = await page.goto(origin + path, { waitUntil: 'load', timeout: 60000 });
        const loadMs = performance.now()-start;
        await page.waitForTimeout(3000);
        const observed = await page.evaluate(() => ({ ...window.__orbixBench, elapsed: performance.now(), finalPath: location.pathname, overflow: document.documentElement.scrollWidth > innerWidth }));
        const waterfall = [...requests.values()];
        const api = waterfall.filter(r => r.path.startsWith('/api/'));
        const duplicate = Object.values(api.reduce((m,r)=>(m[r.method+' '+r.path]=(m[r.method+' '+r.path]||0)+1,m),{})).reduce((n,count)=>n+Math.max(0,count-1),0);
        const tbt = observed.fcp === null ? null : observed.tasks.filter(t=>t.start>=observed.fcp).reduce((n,t)=>n+Math.max(0,t.duration-50),0);
        const row = { mode, account, path: path.split('?')[0], cache, status: response?.status(), loadMs, ...observed, sampledTbtMs: tbt, apiRequests:api.length, repeatedApiPaths:duplicate, encodedBytes:waterfall.reduce((n,r)=>n+(r.bytes||0),0), waterfall };
        rows.push(row); console.log(mode,account,cache,row.path,row.status,Math.round(loadMs));
        if (account !== 'public' && (observed.finalPath.startsWith('/auth/') || observed.finalPath === '/admin/signin')) throw new Error('fixture session redirected to login');
    } finally { await page.close(); }
}
try {
    for (const mode of ['desktop','mobile']) {
        for (const path of publicPaths) {
            const c=await context(mode); try { await measure(c,mode,publicOrigin,path,'cold'); await measure(c,mode,publicOrigin,path,'warm'); } finally { await c.close(); }
        }
        const c=await context(mode); try {
            const edge=await c.request.get(publicOrigin+'/admin/signin'); assert.equal(edge.status(),404);
            const publicOnAdmin=await c.request.get(adminOrigin+'/'); assert.equal(publicOnAdmin.status(),404);
            const admin=await c.request.get(adminOrigin+'/admin/signin'); assert.equal(admin.status(),200); assert.match(admin.headers()['x-robots-tag']||'',/noindex/);
            await measure(c,mode,adminOrigin,'/admin/signin','cold'); await measure(c,mode,adminOrigin,'/admin/signin','warm');
        } finally { await c.close(); }
        if (interactive) for (const [account, routes, login] of [
            ['personal',['/dashboard','/explore','/profile','/notes','/activity'],'/auth/signin'],
            ['club',['/club/dashboard','/club/events','/club/certificates'],'/auth/signin?tab=club'],
            ['creator',['/educator','/educator/content/notes','/educator/analytics'],'/auth/signin?tab=educator'],
            ['admin',['/admin/dashboard','/admin/analytics'],'/admin/signin']]) {
            const origin=account==='admin'?adminOrigin:publicOrigin;
            const c=await context(mode); try {
                const page=await c.newPage(); await page.goto(origin+login);
                await rl.question(`Sign in with the disposable ${account} fixture (${mode}), including MFA if required. Press Enter after the workspace is visible: `);
                assert.equal(new URL(page.url()).origin,origin); assert.ok(new URL(page.url()).pathname.startsWith(routes[0]),'Expected authenticated workspace');
                for (const path of routes) { await measure(c,mode,origin,path,'cold',account); await measure(c,mode,origin,path,'warm',account); }
                // Measure a real browser-router transition only when a visible link
                // exists in this workspace; do not substitute a full page reload.
                for (const target of routes.slice(1)) {
                    const link = page.locator(`a[href="${target}"]:visible`).first();
                    if (!await link.count()) continue;
                    const begin=performance.now();
                    await Promise.all([page.waitForURL(url=>url.pathname===target,{timeout:15000}),link.click()]);
                    const urlChangeMs=performance.now()-begin;
                    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
                    rows.push({mode,account,spaTarget:target,urlChangeMs,twoFramesMs:performance.now()-begin});
                    break;
                }
                await rl.question('Manually verify account navigation, relevant event/marketplace/certificate/analytics, session refresh and errors. Press Enter to continue (record assertions separately): ');
                const interaction = await page.evaluate(()=>window.__orbixBench);
                rows.push({mode,account,manualInteractionSample:interaction});
            } finally { await c.close(); }
        }
    }
} finally { writeFileSync(out,JSON.stringify({ userAgent: 'Chromium', synthetic:true, accountsInteractive:interactive, sampledTbtDefinition:'sum of long task portions above 50ms after FCP through 3s post-load', rows },null,2)); await browser.close(); rl?.close(); }
