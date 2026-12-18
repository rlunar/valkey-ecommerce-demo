import { readFileSync } from 'node:fs';
import path from 'node:path';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import select2 from 'select2/dist/js/select2.min.js';
import App from './App';
import { ShopProvider } from './helper/shop';

vi.mock('react-slick', () => ({ default: ({ children }) => children }));
select2();
const fixtures = Object.fromEntries(['products', 'categories', 'vendors', 'brands'].map((name) => [
  name, JSON.parse(readFileSync(path.join(__dirname, '../public/data/catalog', name + '.json'), 'utf8')),
]));
const seeded = fixtures.products.find((p) => p.slug.endsWith('-'));
const fresh = {
  ...seeded, id: 'product:00000000-0000-7000-8000-000000000001', slug: 'new-reading-lamp',
  name: 'New reading lamp', price: { amount: 1299, currency: 'USD', compareAt: null },
  inventory: { quantity: 7 }, breadcrumbs: [{ id: seeded.categoryId, name: 'Reading lamps', path: '/lighting/lamps' }],
};

function openProduct(route, api) {
  vi.stubEnv('VITE_API_MODE', api ? 'api' : 'mock');
  window.scrollTo = vi.fn();
  window.history.replaceState({}, '', route);
  vi.stubGlobal('fetch', vi.fn(async (url, options) => {
    if (url.startsWith('/api/')) return api(url, options);
    const name = url.split('/').pop().replace('.json', '');
    return { ok: true, json: async () => fixtures[name] };
  }));
  return render(<ShopProvider><App /></ShopProvider>);
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  window.history.replaceState({}, '', '/');
});

test('a direct stored slug wins over an id query and drives detail, breadcrumbs and related links', async () => {
  const { container } = openProduct('/p/' + seeded.slug + '?id=' + fresh.id);
  expect(await screen.findByRole('heading', { name: seeded.name })).toBeInTheDocument();
  const breadcrumb = container.querySelector('.breadcrumb');
  expect(breadcrumb.querySelector('[aria-current="page"]').textContent).toContain(seeded.name.split(' ')[0]);
  const category = fixtures.categories.find((c) => c.id === seeded.categoryId);
  expect(within(breadcrumb).getByRole('link', { name: category.name })).toBeInTheDocument();
  fireEvent.click(within(container.querySelector('.product-details')).getByRole('button', { name: 'Add To Cart' }));
  expect(await screen.findByText('Added 1 to your cart.')).toBeInTheDocument();
  const related = await waitFor(() => {
    const link = container.querySelector('.new-arrival .title a[href^="/p/"]');
    expect(link).toBeTruthy();
    return link;
  });
  expect(related.pathname).not.toBe('/p/' + seeded.slug);
  const other = fixtures.products.find((p) => related.pathname === '/p/' + p.slug);
  fireEvent.click(related);
  expect(await screen.findByRole('heading', { name: other.name, level: 1 })).toBeInTheDocument();
});

test('an existing ID bookmark redirects to the stored slug', async () => {
  openProduct('/product-details?id=' + encodeURIComponent(seeded.id) + '&ref=order#specs');
  await waitFor(() => expect(window.location.pathname).toBe('/p/' + seeded.slug));
  expect(window.location.search + window.location.hash).toBe('?ref=order#specs');
  expect(await screen.findByRole('heading', { name: seeded.name })).toBeInTheDocument();
});

test('a newly published product loads by slug from the API with its own price, stock and breadcrumbs', async () => {
  const api = vi.fn(async () => ({ ok: true, json: async () => fresh }));
  const { container } = openProduct('/p/' + fresh.slug, api);
  expect(await screen.findByRole('heading', { name: fresh.name })).toBeInTheDocument();
  expect(api).toHaveBeenCalledTimes(1);
  expect(api).toHaveBeenCalledWith('/api/products/by-slug/' + fresh.slug, expect.objectContaining({
    headers: expect.objectContaining({ 'X-Currency': 'USD', 'Accept-Language': navigator.language }),
  }));
  expect(screen.getByText('$12.99')).toBeInTheDocument();
  expect(screen.getByText('Only 7 left')).toBeInTheDocument();
  expect(within(container.querySelector('.breadcrumb')).getByRole('link', { name: 'Reading lamps' })).toBeInTheDocument();
});

test('a prerendered offer stays visible until fresh detail arrives and is cleared when the product is archived', async () => {
  const pathname = '/p/' + fresh.slug;
  const data = document.createElement('script');
  data.id = 'product-snapshot';
  data.type = 'application/json';
  data.textContent = JSON.stringify({ pathname, detail: {
    snapshot: true, live: true, locale: 'en', currency: 'USD', product: fresh, breadcrumbs: fresh.breadcrumbs,
  } });
  document.body.append(data);
  let finish;
  const response = new Promise((resolve) => { finish = resolve; });
  try {
    openProduct(pathname, () => response);
    expect(screen.getByRole('heading', { name: fresh.name })).toBeInTheDocument();
    expect(screen.getByText('$12.99')).toBeInTheDocument();
    expect(document.head.querySelector('link[rel=canonical]').getAttribute('href')).toBe(window.location.origin + pathname);
    await act(() => { finish({ status: 404, ok: false }); });
    expect(await screen.findByText("We couldn't find that product")).toBeInTheDocument();
    expect(document.head.querySelector('link[rel=canonical]')).toBeNull();
    expect(document.head.querySelector('script[type="application/ld+json"]')).toBeNull();
  } finally {
    data.remove();
  }
});

test('an API 404 hides a product that is still in the bundled catalog', async () => {
  const robots = document.createElement('meta');
  robots.name = 'robots';
  robots.content = 'index, follow';
  document.head.append(robots);
  const { container, unmount } = openProduct('/p/' + seeded.slug, async () => ({ status: 404, ok: false }));
  expect(await screen.findByText("We couldn't find that product")).toBeInTheDocument();
  expect(screen.queryByRole('heading', { name: seeded.name })).toBeNull();
  expect(container.querySelector('.new-arrival')).toBeNull();
  expect(robots.content).toBe('noindex, follow');
  unmount();
  expect(robots.content).toBe('index, follow');
  robots.remove();
});

test('a catalog outage displays the matching saved product with an offline notice', async () => {
  openProduct('/p/' + seeded.slug, async () => ({ status: 503, ok: false }));
  expect(await screen.findByRole('heading', { name: seeded.name })).toBeInTheDocument();
  expect(screen.getByText(/showing saved product details/i)).toBeInTheDocument();
});

test('a new Spanish product URL requests the route locale and keeps it on related product links', async () => {
  const api = vi.fn(async () => ({ ok: true, json: async () => fresh }));
  const { container } = openProduct('/es/p/' + fresh.slug, api);
  expect(await screen.findByRole('heading', { name: fresh.name })).toBeInTheDocument();
  expect(api.mock.calls[0][1].headers['Accept-Language']).toBe('es');
  await waitFor(() => expect(container.querySelector('.new-arrival .title a').pathname).toMatch(/^\/es\/p\//));
});

test('a network error for an unbuilt product shows unavailability without substituting a seeded item', async () => {
  openProduct('/p/' + fresh.slug, async () => { throw new TypeError('Failed to fetch'); });
  expect(await screen.findByRole('alert')).toHaveTextContent("We can't reach the shop right now.");
  expect(screen.queryByRole('heading', { name: seeded.name })).toBeNull();
});

test('a late response from the previous slug cannot replace the current product', async () => {
  let finishFirst;
  const firstResponse = new Promise((resolve) => { finishFirst = resolve; });
  const api = vi.fn(async (url) => url.endsWith('/first-product')
    ? firstResponse
    : { ok: true, json: async () => fresh });
  openProduct('/p/first-product', api);
  await waitFor(() => expect(api).toHaveBeenCalledTimes(1));
  act(() => {
    window.history.pushState({}, '', '/p/' + fresh.slug);
    window.dispatchEvent(new PopStateEvent('popstate'));
  });
  expect(await screen.findByRole('heading', { name: fresh.name })).toBeInTheDocument();
  expect(api.mock.calls[0][1].signal.aborted).toBe(true);
  await act(async () => { finishFirst({ ok: false, status: 404 }); });
  expect(screen.getByRole('heading', { name: fresh.name })).toBeInTheDocument();
});
