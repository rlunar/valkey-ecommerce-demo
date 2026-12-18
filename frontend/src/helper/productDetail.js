import { loadCatalog } from './catalog';

async function readBundledProduct(slug, id) {
  const { products, categories, vendors } = await loadCatalog();
  const active = products.filter((p) => (p.status ?? 'active') === 'active');
  let product;
  if (slug != null) product = active.find((p) => p.slug === slug);
  else if (id != null) product = active.find((p) => p.id === id);
  else product = active.sort((a, b) => b.popularity - a.popularity)[0];
  if (!product) return { product: null };

  const breadcrumbs = [];
  let category = categories.find((c) => c.id === product.categoryId);
  while (category) {
    breadcrumbs.unshift(category);
    category = categories.find((c) => c.id === category.parentId);
  }
  return { product, breadcrumbs, vendor: vendors.find((v) => v.id === product.vendorId) };
}

export async function loadProductDetail({ slug, id, currency, locale, signal }) {
  if (import.meta.env.VITE_API_MODE !== 'api' || (slug == null && id == null)) {
    return readBundledProduct(slug, id);
  }

  const path = slug != null ? 'by-slug/' + encodeURIComponent(slug) : encodeURIComponent(id);
  let response;
  try {
    response = await fetch('/api/products/' + path, {
      headers: { 'X-Currency': currency, 'Accept-Language': locale },
      signal,
    });
  } catch (error) {
    if (signal.aborted) throw error;
  }
  if (!response || response.status === 503) {
    const saved = await readBundledProduct(slug, id);
    if (!saved.product) throw new Error("We can't reach the shop right now.");
    return { ...saved, offline: true };
  }
  if (response.status === 404) return { product: null };
  if (!response.ok) throw new Error(`Could not load the product (HTTP ${response.status}).`);
  const product = await response.json();
  if (product.status !== 'active' || (slug != null ? product.slug !== slug : product.id !== id)) {
    return { product: null };
  }
  return { product, breadcrumbs: product.breadcrumbs, live: true, locale };
}
