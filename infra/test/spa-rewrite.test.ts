import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { runInNewContext } from 'node:vm';
import { afterAll, expect, test, vi } from 'vitest';
import { productRouteKeys } from '../lib/product-routes';

const build = fs.mkdtempSync(path.join(tmpdir(), 'storefront-routes-'));
afterAll(() => fs.rmSync(build, { recursive: true, force: true }));
for (const file of ['p/blue-lamp/index.html', 'fr-CA/p/tea-/index.html', 'index.html',
  'shop/index.html', 'p/no-page/image.png', 'p/deeper/path/index.html']) {
  fs.mkdirSync(path.dirname(path.join(build, file)), { recursive: true });
  fs.writeFileSync(path.join(build, file), '');
}
const routes = ['/p/blue-lamp', '/fr-CA/p/tea-'];
const keys = new Set(productRouteKeys(build));
const source = fs.readFileSync(path.join(__dirname, '../lib/spa-rewrite.mjs'), 'utf8');
function viewer(exists: (key: string) => Promise<boolean>, kvs = () => ({ exists })) {
  return runInNewContext(source.replace("import cf from 'cloudfront';", '') + '\nhandler', {
    cf: { kvs }, require: (name: string) => {
      expect(name).toBe('crypto');
      return { createHash };
    },
  });
}

test('index includes only built product HTML, preserving locale and exact slug', () => {
  expect([...keys]).toEqual(routes.map(uri => createHash('sha256').update(uri).digest('hex')).sort());
});

test.each(routes.flatMap(route => [route, route + '/']))('serves product HTML for %s', async uri => {
  const request = { uri, querystring: { ref: { value: 'home' } } };
  expect(await viewer(async key => keys.has(key))({ request })).toEqual({
    uri: uri.replace(/\/$/, '') + '/index.html', querystring: { ref: { value: 'home' } },
  });
});

test.each(['/es/p/blue-lamp', '/p/new-product'])('serves shell for unbuilt %s', async uri => {
  expect((await viewer(async key => keys.has(key))({ request: { uri } })).uri).toBe('/index.html');
});

test('a lookup outage serves the shell', async () => {
  const handle = viewer(async () => { throw new Error('unavailable'); });
  expect((await handle({ request: { uri: routes[0] } })).uri).toBe('/index.html');
});

test('can serve files and the shell when the store handle is unavailable', async () => {
  const handle = viewer(async () => true, () => { throw new Error('unavailable'); });
  expect((await handle({ request: { uri: routes[0] } })).uri).toBe('/index.html');
  expect((await handle({ request: { uri: '/sitemap.xml' } })).uri).toBe('/sitemap.xml');
});

test('shell routes, asset and API requests bypass the store', async () => {
  const lookup = vi.fn(async () => true);
  const handle = viewer(lookup);
  for (const uri of ['/', '/shop', '/cart', '/staff/orders', '/product-details']) {
    expect(await handle({ request: { uri, querystring: { id: { value: '3' } } } })).toEqual({
      uri: '/index.html', querystring: { id: { value: '3' } },
    });
  }
  for (const uri of ['/assets/missing', '/static/missing.js', '/data/catalog/products.json',
    '/p/blue-lamp.data', '/p/blue-lamp/index.html', '/sitemap.xml', '/api/products/slugs']) {
    expect((await handle({ request: { uri } })).uri).toBe(uri);
  }
  expect((await handle({ request: { uri: '/__route-index/keys.json' } })).statusCode).toBe(404);
  expect(lookup).not.toHaveBeenCalled();
});
