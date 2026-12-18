import { CloudFrontKeyValueStore, ConflictException, type UpdateKeysRequest } from '@aws-sdk/client-cloudfront-keyvaluestore';
import { randomUUID } from 'node:crypto';
import { expect, test, vi } from 'vitest';
import { parseManifest, publishKeys } from '../lib/route-index-publisher';

function storeFixture(initial: string[]) {
  const client = new CloudFrontKeyValueStore({});
  const keys = new Set(initial);
  let version = 0;
  const describe = vi.spyOn(client, 'describeKeyValueStore').mockImplementation(async () => ({
    ETag: String(version), KvsARN: 'store', ItemCount: keys.size, TotalSizeInBytes: 0, $metadata: {},
  }));
  vi.spyOn(client, 'listKeys').mockImplementation(async ({ NextToken }) => {
    const start = Number(NextToken || 0);
    return {
      Items: [...keys].slice(start, start + 10).map(Key => ({ Key, Value: '1' })),
      NextToken: start + 10 < keys.size ? String(start + 10) : undefined, $metadata: {},
    };
  });
  function apply({ IfMatch, Puts = [], Deletes = [] }: UpdateKeysRequest) {
    expect(IfMatch).toBe(String(version));
    expect(Puts.length + Deletes.length).toBeLessThanOrEqual(50);
    Deletes.forEach(({ Key }) => keys.delete(Key!));
    Puts.forEach(({ Key }) => keys.add(Key!));
    return { ETag: String(++version), ItemCount: keys.size, TotalSizeInBytes: 0, $metadata: {} };
  }
  const update = vi.spyOn(client, 'updateKeys').mockImplementation(async input => apply(input));
  return { client, keys, describe, update, apply };
}

test('resumes partial publication, retries stale ETags, and restores the previous manifest on rollback', async () => {
  const old = Array.from({ length: 72 }, (_, n) => String(n));
  const next = Array.from({ length: 115 }, (_, n) => String(n + 60));
  const { client, keys, describe, update, apply } = storeFixture(old);
  update.mockImplementationOnce(async input => apply(input)).mockRejectedValueOnce(new Error('interrupted'));
  await expect(publishKeys(client, 'store', next)).rejects.toThrow('interrupted');
  expect(keys).not.toEqual(new Set(old));
  update.mockRejectedValueOnce(new ConflictException({ message: 'stale ETag', $metadata: {} }));
  await publishKeys(client, 'store', next);
  expect(describe).toHaveBeenCalledTimes(3);
  expect(keys).toEqual(new Set(next));
  update.mockClear();
  await publishKeys(client, 'store', next);
  expect(update).not.toHaveBeenCalled();
  await publishKeys(client, 'store', old);
  expect(keys).toEqual(new Set(old));
  await publishKeys(client, 'store', []);
  expect(keys.size).toBe(0);
});

test('rejects malformed manifests before changing membership', () => {
  expect(() => parseManifest('{}')).toThrow();
  expect(() => parseManifest('["bad"]')).toThrow();
  expect(parseManifest(JSON.stringify(['a'.repeat(64)]))).toEqual(['a'.repeat(64)]);
});

test('signs a request to the global store with SigV4A', async () => {
  let signatureAlgorithm = '';
  const client = new CloudFrontKeyValueStore({
    region: 'us-east-1',
    credentials: { accessKeyId: randomUUID(), secretAccessKey: randomUUID() },
    requestHandler: { handle: async (request: { headers: Record<string, string> }) => {
      signatureAlgorithm = request.headers.authorization.split(' ')[0];
      return { response: { statusCode: 200, headers: { etag: '1' }, body: Buffer.from('{}') } };
    } },
  });
  await client.describeKeyValueStore({ KvsARN: 'arn:aws:cloudfront::123456789012:key-value-store/' + randomUUID() });
  expect(signatureAlgorithm).toBe('AWS4-ECDSA-P256-SHA256');
});
