import '@aws-sdk/signature-v4a';
import { CloudFrontKeyValueStore, ConflictException, type UpdateKeysRequest } from '@aws-sdk/client-cloudfront-keyvaluestore';
import { GetObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { setTimeout as delay } from 'node:timers/promises';

const batchSize = 50; // KeyValueStore limits both ListKeys and UpdateKeys to 50 keys per call.

export function parseManifest(contents: string): string[] {
  const keys: unknown = JSON.parse(contents);
  if (!Array.isArray(keys) || !keys.every(key => typeof key === 'string' && /^[0-9a-f]{64}$/.test(key))) {
    throw new Error('Invalid product route manifest. Expected an array of SHA-256 keys.');
  }
  return keys;
}

async function reconcile(client: CloudFrontKeyValueStore, arn: string, desired: Set<string>) {
  let { ETag } = await client.describeKeyValueStore({ KvsARN: arn });
  let token: string | undefined;
  const additions = new Set(desired);
  const removals: string[] = [];
  do {
    const page = await client.listKeys({ KvsARN: arn, NextToken: token, MaxResults: batchSize });
    for (const { Key } of page.Items ?? []) {
      if (!Key) throw new Error('Missing key in route store response');
      if (!desired.has(Key)) removals.push(Key);
      additions.delete(Key);
    }
    token = page.NextToken;
  } while (token);

  async function update(batch: Pick<UpdateKeysRequest, 'Puts' | 'Deletes'>) {
    if (!ETag) throw new Error('Missing ETag in route store response');
    const response = await client.updateKeys({ KvsARN: arn, IfMatch: ETag, ...batch });
    ETag = response.ETag;
  }

  // Remove retired entries first so replacements fit when the store is near capacity.
  for (let i = 0; i < removals.length; i += batchSize) {
    await update({ Deletes: removals.slice(i, i + batchSize).map(Key => ({ Key })) });
  }
  const puts = [...additions];
  for (let i = 0; i < puts.length; i += batchSize) {
    await update({ Puts: puts.slice(i, i + batchSize).map(Key => ({ Key, Value: '1' })) });
  }
}

export async function publishKeys(client: CloudFrontKeyValueStore, arn: string, keys: string[]) {
  const desired = new Set(keys);
  for (let attempt = 0; ; attempt++) {
    try {
      await reconcile(client, arn, desired);
      return;
    } catch (error) {
      if (!(error instanceof ConflictException) || attempt >= 4) throw error;
      await delay(100 * 2 ** attempt);
    }
  }
}

interface PublishEvent {
  RequestType: 'Create' | 'Update' | 'Delete';
  ResourceProperties: { Bucket: string; ManifestKey: string; StoreArn: string };
  PhysicalResourceId?: string;
}

export async function handler(event: PublishEvent) {
  const { Bucket, ManifestKey, StoreArn } = event.ResourceProperties;
  if (event.RequestType === 'Delete') return { PhysicalResourceId: event.PhysicalResourceId };

  const object = await new S3Client({}).send(new GetObjectCommand({ Bucket, Key: ManifestKey }));
  if (!object.Body) throw new Error('Product route manifest has no body');
  await publishKeys(new CloudFrontKeyValueStore({}), StoreArn, parseManifest(await object.Body.transformToString()));
  return { PhysicalResourceId: StoreArn };
}
