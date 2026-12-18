import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { buildProductSitemaps } from './product-sitemap.mjs';
import { serveProductPage } from './product-preview.mjs';

const origin = 'https://shop.example';
const options = { origin, apiOrigin: origin, apiMode: 'api', prefixes: ['', '/es'], publicDir: 'public' };
const date = '2026-12-15T12:00:00Z';
const row = (slug) => ({ id: 'product:' + slug, slug, updatedAt: date });
const xml = (source) => new DOMParser().parseFromString(source, 'application/xml');
const locations = (source) => [...xml(source).querySelectorAll('url > loc')].map((loc) => loc.textContent);

afterEach(() => vi.unstubAllGlobals());

test('follows opaque cursors to the final page and emits both stored product paths', async () => {
  const cursor = 'a+/=&';
  const fetch = vi.fn()
    .mockResolvedValueOnce(Response.json({ items: [row('lamp')], nextCursor: cursor }))
    .mockResolvedValueOnce(Response.json({ items: [row('lamp-')], nextCursor: null }));
  vi.stubGlobal('fetch', fetch);
  const files = await buildProductSitemaps(options);
  expect(fetch).toHaveBeenCalledTimes(2);
  const [first, second] = fetch.mock.calls;
  expect(first[0].origin + first[0].pathname).toBe(origin + '/api/products/slugs');
  expect(first[0].searchParams.get('limit')).toBe('100');
  expect(first[0].searchParams.get('include')).toBe('updatedAt');
  expect(first[0].searchParams.has('cursor')).toBe(false);
  expect(second[0].searchParams.get('cursor')).toBe(cursor);
  expect(second[1].credentials).toBe('omit');
  expect(locations(files['sitemap.xml']).sort()).toEqual([
    origin + '/es/p/lamp', origin + '/es/p/lamp-', origin + '/p/lamp', origin + '/p/lamp-',
  ]);
  expect([...xml(files['sitemap.xml']).querySelectorAll('lastmod')].map((el) => Date.parse(el.textContent)))
    .toEqual(Array(4).fill(Date.parse(date)));
  expect(files['robots.txt']).toContain('Sitemap: ' + origin + '/sitemap.xml');
});

test('catalogs over 50,000 localized URLs produce a sitemap index with bounded parts', async () => {
  const fetch = vi.fn((url) => {
    const start = Number(url.searchParams.get('cursor') || 0);
    const end = Math.min(start + 100, 25_001);
    const items = Array.from({ length: end - start }, (_, i) => row('p-' + (start + i)));
    return Response.json({ items, nextCursor: end === 25_001 ? null : String(end) });
  });
  vi.stubGlobal('fetch', fetch);
  const files = await buildProductSitemaps(options);
  const parts = [...xml(files['sitemap.xml']).querySelectorAll('sitemap > loc')].map((el) => el.textContent);
  expect(parts).toEqual([origin + '/sitemap-1.xml', origin + '/sitemap-2.xml']);
  expect(files['sitemap-1.xml'].match(/<url>/g)).toHaveLength(50_000);
  expect(locations(files['sitemap-2.xml'])).toEqual([origin + '/p/p-25000', origin + '/es/p/p-25000']);
});

test('the production build emits and serves a detail page for every localized product sitemap URL', async () => {
  const catalog = JSON.parse(readFileSync('public/data/catalog/products.json', 'utf8'));
  const expected = catalog.filter((p) => p.status === 'active').flatMap(({ slug }) =>
    [origin + '/p/' + slug, origin + '/fr/p/' + slug]);
  const outDir = mkdtempSync(path.join(tmpdir(), 'product-sitemap-'));
  try {
    execFileSync(process.execPath, [path.resolve('node_modules/vite/bin/vite.js'), 'build', '--outDir', outDir], {
      env: { ...process.env, NODE_ENV: 'production', PUBLIC_BASE_URL: origin, VITE_API_MODE: 'mock', DEFAULT_LOCALE: 'en', ENABLED_LOCALES: 'en,fr' },
      stdio: ['ignore', 'ignore', 'inherit'],
    });
    expect(locations(readFileSync(path.join(outDir, 'sitemap.xml'), 'utf8')).sort()).toEqual(expected.sort());
    for (const url of expected) {
      const page = readFileSync(path.join(outDir, new URL(url).pathname, 'index.html'), 'utf8');
      expect(page).toContain('href="' + url + '"');
    }
    const product = catalog.find((p) => p.slug.endsWith('-'));
    const route = '/fr/p/' + product.slug;
    const page = new DOMParser().parseFromString(readFileSync(path.join(outDir, route, 'index.html'), 'utf8'), 'text/html');
    expect(page.querySelector('h1').textContent).toBe(product.name);
    expect(page.documentElement.lang).toBe('fr');
    expect(page.querySelector('link[rel=canonical]').href).toBe(origin + route);
    expect([...page.querySelectorAll('[hreflang]')].map((el) => el.hreflang)).toEqual(['en', 'fr']);
    const schema = JSON.parse(page.querySelector('script[type="application/ld+json"]').textContent);
    expect(schema).toMatchObject({ '@type': 'Product', name: product.name, offers: {
      '@type': 'Offer', priceCurrency: 'USD', price: (product.price.amount * 0.012).toFixed(2),
    } });
    expect(page.querySelector('script[type=module]').getAttribute('src')).toMatch(/^\/static\//);
    for (const [input, output] of [
      [route + '/?ref=shop', route + '/index.html?ref=shop'],
      ['/p/unbuilt-product', '/p/unbuilt-product'], ['/cart', '/cart'],
    ]) {
      const request = { url: input };
      const next = vi.fn();
      await serveProductPage(outDir)(request, null, next);
      expect(next).toHaveBeenCalledWith();
      expect(request.url).toBe(output);
    }
    const robots = readFileSync(path.join(outDir, 'robots.txt'), 'utf8');
    expect(robots).toContain('Sitemap: ' + origin + '/sitemap.xml');
    for (const route of ['/staff', '/account', '/checkout', '/cart']) expect(robots).toContain('Disallow: ' + route);
  } finally {
    rmSync(outDir, { recursive: true, force: true });
  }
}, 60_000);

test.each([
  ['HTTP error', () => new Response(null, { status: 503 })],
  ['missing nextCursor', () => Response.json({ items: [] })],
  ['repeated cursor', () => Response.json({ items: [row('lamp')], nextCursor: 'again' })],
  ['invalid slug', () => Response.json({ items: [row('bad/path')], nextCursor: null })],
])('a later page with %s fails the build', async (_, badPage) => {
  const fetch = vi.fn()
    .mockResolvedValueOnce(Response.json({ items: [row('first')], nextCursor: 'again' }))
    .mockImplementation(badPage);
  vi.stubGlobal('fetch', fetch);
  await expect(buildProductSitemaps(options)).rejects.toThrow();
  expect(fetch).toHaveBeenCalledTimes(2);
});
