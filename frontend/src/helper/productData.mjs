export function bundledProductDetail(product, categories, vendors) {
  if (!product) return { product: null };
  const breadcrumbs = [];
  let category = categories.find((c) => c.id === product.categoryId);
  while (category) {
    breadcrumbs.unshift(category);
    category = categories.find((c) => c.id === category.parentId);
  }
  return { product, breadcrumbs, vendor: vendors.find((v) => v.id === product.vendorId) };
}

export function imagePath(image, large = false) {
  const value = (large && image?.largeUrl) || image?.url || image?.objectKey;
  if (!value || value.startsWith('/') || /^[a-z][a-z0-9.+-]*:/i.test(value)) return value;
  return '/' + value;
}

export function productQuantity(product, live) {
  const { quantity, reserved = 0 } = product.inventory;
  return quantity == null ? null : Math.max(0, live ? quantity : quantity - reserved);
}
