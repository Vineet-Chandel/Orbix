# Orbix search rollout

## Canonical production website

Set `SITE_URL=https://theorbix.world` and `SEO_INDEXING_ENABLED=true` when building the frontend and running the production backend. Keep indexing disabled for development and previews.

```sh
SITE_URL=https://theorbix.world SEO_INDEXING_ENABLED=true npm run build --prefix Frontend
```

Start the production backend with `NODE_ENV=production` and `SERVE_FRONTEND=true`. Keep `Frontend/dist` and `Frontend/dist-server` beside `Backend` in the deployed repository layout. Forward the original `Host` header at the reverse proxy. Route page URLs, `/robots.txt`, `/sitemap.xml` and `/sitemaps/*` through the SSR backend. Use the TLS edge to redirect HTTP and the www alias to the HTTPS apex, preserving the path and query string. Check that a CDN or bot protection layer lets search crawlers fetch the public HTML and assets.

If Orbix maintains official profiles on LinkedIn, Instagram, X, YouTube or GitHub, add their full HTTPS URLs to `SEO_OFFICIAL_PROFILES`. Each official profile should link back to `https://theorbix.world/` and use a consistent Orbix or The Orbix World display name. The homepage represents the brand and its alternate spellings at one canonical URL.

```sh
npm run check:search --prefix Backend
```

This checks production status codes, robots directives, canonical URLs, sitemap coverage, the homepage brand schema and public headings in the initial HTML. It also checks that sign-in stays out of search. Resolve failures before requesting indexing.

## Google, Bing and AI search

1. Verify the apex domain property in [Google Search Console](https://search.google.com/search-console/) via DNS. Submit `https://theorbix.world/sitemap.xml` and inspect the homepage and About page. Request a recrawl when they pass the live URL check. See [Google's recrawl instructions](https://developers.google.com/search/docs/crawling-indexing/ask-google-to-recrawl).
2. Add the same site to [Bing Webmaster Tools](https://www.bing.com/webmasters/) and submit the sitemap there. Set `INDEXNOW_KEY` on the production backend to enable its public verification file. Run the command with the changed canonical paths after a successful release. See [Bing's IndexNow documentation](https://www.bing.com/indexnow/getstarted).

   ```sh
   npm run submit:indexnow --prefix Backend -- / /about
   ```

3. Verify that the production robots file allows the public search crawlers for [ChatGPT](https://developers.openai.com/api/docs/bots), [Perplexity](https://docs.perplexity.ai/docs/resources/perplexity-crawlers), and [Claude](https://support.claude.com/en/articles/8896518-does-anthropic-crawl-data-from-the-web-and-how-can-site-owners-block-the-crawler). Browse the same public pages with JavaScript disabled to check that the product descriptions and links are present. Use the existing public docs and guides for fuller explanations with links to current product pages.
4. In Search Console and Bing Webmaster Tools, track impressions, clicks and position for `Orbix`, `The Orbix`, `TheOrbix`, `The Orbix World`, `TheOrbixWorld`, `Orbix World` and `theorbix.world`. Track the homepage and About page separately. Check answer engines with questions such as “What is The Orbix World?” and “How does the Orbix leaderboard work?” Record which pages they cite.
