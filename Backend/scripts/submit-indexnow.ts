import '../src/config/loadEnv.js';
import { canonicalUrl, siteConfig } from '../../shared/seo/site.js';
import { routePolicy } from '../../shared/seo/routes.js';

const { origin, indexable } = siteConfig(process.env);
const key = process.env.INDEXNOW_KEY;
if (!origin || !indexable || !key || !/^[A-Za-z0-9-]{8,128}$/.test(key)) {
    throw new Error('Configure the production SITE_URL, indexing, and INDEXNOW_KEY before submitting.');
}
const paths = [...new Set(process.argv.slice(2))];
if (!paths.length || paths.length > 10000) throw new Error('Pass between 1 and 10,000 changed canonical paths.');

const urls = paths.map(path => {
    const policy = routePolicy(path);
    const url = canonicalUrl(origin, path);
    if (!url || url !== origin + path || policy.redirect || !(policy.indexable || ['club', 'event', 'educator'].includes(policy.kind))) {
        throw new Error(`Expected a canonical public content path: ${path}`);
    }
    return url;
});

const keyLocation = `${origin}/${key}.txt`;
const keyResponse = await fetch(keyLocation, { redirect: 'error', signal: AbortSignal.timeout(10000) });
if (!keyResponse.ok || (await keyResponse.text()).trim() !== key) throw new Error('The live IndexNow verification file is unavailable.');

// Match the URLs actually served to search engines. Never submit account-only or unlisted pages.
for (const url of urls) {
    const response = await fetch(url, { method: 'HEAD', redirect: 'manual', signal: AbortSignal.timeout(10000) });
    if (response.status !== 200 || !/^index\b/i.test(response.headers.get('x-robots-tag') || '')) {
        throw new Error(`URL is currently unavailable to search engines: ${url}`);
    }
}

const response = await fetch('https://api.indexnow.org/indexnow', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
    body: JSON.stringify({ host: new URL(origin).host, key, keyLocation, urlList: urls }),
    signal: AbortSignal.timeout(15000),
});
if (![200, 202].includes(response.status)) throw new Error(`IndexNow returned HTTP ${response.status}.`);
console.log(`IndexNow received ${urls.length} URL(s), HTTP ${response.status}.`);
