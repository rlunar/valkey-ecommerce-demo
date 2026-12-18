import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';

export function productRouteKeys(buildDir: string): string[] {
  const keys: string[] = [];
  for (const entry of fs.readdirSync(buildDir, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile() || entry.name !== 'index.html') continue;
    const uri = '/' + path.relative(buildDir, entry.parentPath).split(path.sep).join('/');
    if (/^(?:\/[a-zA-Z0-9-]+)?\/p\/[a-z0-9][a-z0-9-]*$/.test(uri)) {
      keys.push(createHash('sha256').update(uri).digest('hex'));
    }
  }
  return keys.sort();
}
