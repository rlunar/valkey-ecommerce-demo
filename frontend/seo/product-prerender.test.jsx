import { readFileSync } from 'node:fs';
import { buildProductPages } from './product-prerender';

const sample = JSON.parse(readFileSync('public/data/catalog/products.json', 'utf8'))[0];
const template = readFileSync('index.html', 'utf8');
const options = {
  apiMode: 'api', apiOrigin: 'https://api.example', origin: 'https://shop.example',
  publicDir: 'public', defaultLocale: 'en', prefixes: ['', '/es'], currency: 'USD',
};
const rows = [sample, { ...sample, id: 'product:two', slug: 'new-lamp-' }];
const productPage = (row, cursor) => Response.json({ items: [{ id: row.id, slug: row.slug }], nextCursor: cursor });
afterEach(() => vi.unstubAllGlobals());

test('renders live locale and currency detail for every discovered URL, including the last page', async () => {
  const name = 'Lámpara </script><b> $&';
  const fetch = vi.fn((url, init) => {
    expect(init.credentials).toBe('omit');
    if (url.pathname.endsWith('/slugs')) return url.searchParams.has('cursor') ? productPage(rows[1], null) : productPage(rows[0], 'more');
    const row = rows.find((r) => url.pathname === '/api/products/by-slug/' + r.slug);
    expect(url.searchParams.get('currency')).toBe('USD');
    return Response.json({
      ...row, name: url.searchParams.get('locale') === 'es' ? name : 'Reading lamp',
      price: { amount: 1234, currency: 'EUR' }, inventory: { quantity: null }, breadcrumbs: [],
    });
  });
  vi.stubGlobal('fetch', fetch);
  const files = {};
  expect(await buildProductPages(options, template, (name, source) => { files[name] = source; })).toBe(4);
  expect(fetch).toHaveBeenCalledTimes(6);
  const page = new DOMParser().parseFromString(files['es/p/new-lamp-/index.html'], 'text/html');
  expect(page.querySelector('h1').textContent).toBe(name);
  expect(page.querySelector('h1 b')).toBeNull();
  expect(page.querySelector('title').textContent).toContain(name);
  expect(page.querySelector('meta[property="og:title"]').content).toContain(name);
  expect(page.querySelector('link[rel=canonical]').href).toBe('https://shop.example/es/p/new-lamp-');
  const schema = JSON.parse(page.querySelector('script[type="application/ld+json"]').textContent);
  expect(schema.name).toBe(name);
  expect(schema.offers).toMatchObject({ priceCurrency: 'EUR', price: '12.34' });
  expect(schema.offers).not.toHaveProperty('availability');
  const saved = JSON.parse(page.getElementById('product-snapshot').textContent);
  expect(saved.detail.product.name).toBe(name);
  expect(saved.detail.product).not.toHaveProperty('source');
});

test.each([404, 503])('a public detail returning %s fails the build', async (status) => {
  vi.stubGlobal('fetch', vi.fn((url) => url.pathname.endsWith('/slugs') ? productPage(sample, null) : new Response(null, { status })));
  await expect(buildProductPages(options, template, vi.fn())).rejects.toThrow('HTTP ' + status);
});
