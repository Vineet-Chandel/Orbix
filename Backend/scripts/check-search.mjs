import assert from 'node:assert/strict';

const origin = new URL(process.argv[2] || 'https://theorbix.world').origin;
const paths = ['/', '/about', '/platforms', '/leaderboard', '/docs/orbix-score-algorithm', '/events'];

async function get(path) {
    const response = await fetch(origin + path, { redirect: 'manual', signal: AbortSignal.timeout(15000) });
    assert.equal(response.status, 200, `${path} should return HTTP 200`);
    return { html: await response.text(), robots: response.headers.get('x-robots-tag') || '' };
}

const checks = [
    ...paths.map(path => [path, async () => {
        const { html, robots } = await get(path);
        assert.match(robots, /^index\b/i, 'Expected an indexable server response');
        assert.ok(html.includes(`rel="canonical" href="${origin + path}"`), 'Canonical URL mismatch');
        assert.match(html, /<h1\b/i, 'Missing heading in initial HTML');
        if (path === '/') {
            const schema = [...html.matchAll(/<script\b[^>]*type="application\/ld\+json"[^>]*>(.*?)<\/script>/gs)];
            const website = schema.flatMap(match => JSON.parse(match[1])['@graph'] || []).find(node => node['@type'] === 'WebSite');
            assert.equal(website?.name, 'Orbix');
            for (const name of ['The Orbix', 'The Orbix World', 'TheOrbix', 'TheOrbixWorld']) assert.ok(website.alternateName.includes(name), `Missing brand name: ${name}`);
        }
    }]),
    ['/robots.txt', async () => {
        const { html } = await get('/robots.txt');
        assert.ok(html.includes(`Sitemap: ${origin}/sitemap.xml`), 'Missing production sitemap directive');
        assert.match(html, /User-agent: OAI-SearchBot\s+Allow: \//i);
    }],
    ['/sitemap.xml', async () => {
        const { html } = await get('/sitemap.xml');
        assert.ok(html.includes(`<loc>${origin}/sitemaps/static.xml</loc>`));
    }],
    ['/sitemaps/static.xml', async () => {
        const { html } = await get('/sitemaps/static.xml');
        for (const path of paths) assert.ok(html.includes(`<loc>${origin + path}</loc>`), `Missing: ${path}`);
    }],
    ['/auth/signin', async () => {
        const { robots } = await get('/auth/signin');
        assert.match(robots, /^noindex\b/i);
    }],
];

await Promise.all(checks.map(async ([path, check]) => {
    try {
        await check();
        console.log(`PASS ${path}`);
    } catch (error) {
        process.exitCode = 1;
        console.error(`FAIL ${path}: ${error.cause?.message || error.message}`);
    }
}));
