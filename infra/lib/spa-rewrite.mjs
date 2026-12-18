import cf from 'cloudfront';
const crypto = require('crypto');
let store;
try {
  store = cf.kvs();
} catch (error) {
  // Files and the storefront shell also work when the store is unavailable.
}

async function handler(event) {
  const request = event.request;
  const uri = request.uri;
  if (/^\/__route-index(?:\/|$)/.test(uri)) {
    return { statusCode: 404, statusDescription: 'Not Found' };
  }
  if (/^\/(?:api|assets|static|data)(?:\/|$)/.test(uri) || uri.substring(uri.lastIndexOf('/') + 1).includes('.')) {
    return request;
  }
  const page = uri.replace(/\/$/, '');
  if (store && /^(?:\/[a-zA-Z0-9-]+)?\/p\/[a-z0-9][a-z0-9-]*$/.test(page)) {
    try {
      const key = crypto.createHash('sha256').update(page).digest('hex');
      if (await store.exists(key)) {
        request.uri = page + '/index.html';
        return request;
      }
    } catch (error) {
      // A shopper can still open the product through the client-side route.
    }
  }
  request.uri = '/index.html';
  return request;
}
