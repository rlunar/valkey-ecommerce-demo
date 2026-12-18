import { stat } from 'node:fs/promises';
import path from 'node:path';

export function serveProductPage(output) {
  return async (req, _res, next) => {
    const url = req.url || '';
    const pathname = url.split('?', 1)[0];
    // Check the build on disk. Preview can run with different locale settings.
    if (!/^(?:\/[a-zA-Z0-9-]+)?\/p\/[a-z0-9][a-z0-9-]*\/?$/.test(pathname)) return next();
    const file = pathname.replace(/\/$/, '') + '/index.html';
    try {
      if ((await stat(path.join(output, file))).isFile()) req.url = file + url.slice(pathname.length);
    } catch (error) {
      if (error.code !== 'ENOENT' && error.code !== 'ENOTDIR') return next(error);
    }
    next();
  };
}
