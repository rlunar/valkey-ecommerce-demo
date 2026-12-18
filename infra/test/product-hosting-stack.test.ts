import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { App } from 'aws-cdk-lib';
import { Template } from 'aws-cdk-lib/assertions';
import { afterAll, expect, test } from 'vitest';
import { StaticSiteStack } from '../lib/static-site-stack';

const root = fs.mkdtempSync(path.join(tmpdir(), 'product-hosting-stack-'));
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));
const build = path.join(root, 'build');
const output = path.join(root, 'cdk.out');
for (const file of ['index.html', 'robots.txt', 'sitemap.xml', 'static/app.js', 'es/p/tea/index.html']) {
  fs.mkdirSync(path.join(build, path.dirname(file)), { recursive: true });
  fs.writeFileSync(path.join(build, file), 'test');
}
const { context } = JSON.parse(fs.readFileSync(path.join(__dirname, '../cdk.json'), 'utf8'));
const stack = new StaticSiteStack(new App({ outdir: output, context }), 'TestShop', {
  env: { account: '123456789012', region: 'us-east-1' }, siteBuildDir: build,
});
const template = Template.fromStack(stack);

test('the viewer function uses its store on the static behavior and preserves origin errors', () => {
  const [store] = Object.keys(template.findResources('AWS::CloudFront::KeyValueStore'));
  const [[fn, { Properties }]] = Object.entries(template.findResources('AWS::CloudFront::Function'));
  expect(Properties.FunctionConfig).toMatchObject({
    Runtime: 'cloudfront-js-2.0', KeyValueStoreAssociations: [{ KeyValueStoreARN: { 'Fn::GetAtt': [store, 'Arn'] } }],
  });
  expect(Buffer.byteLength(Properties.FunctionCode)).toBeLessThan(10 * 1024);
  const [[dist, distribution]] = Object.entries(template.findResources('AWS::CloudFront::Distribution'));
  const config = distribution.Properties.DistributionConfig;
  expect(config.DefaultRootObject).toBe('index.html');
  expect(config.DefaultCacheBehavior.FunctionAssociations).toEqual([{
    EventType: 'viewer-request', FunctionARN: { 'Fn::GetAtt': [fn, 'FunctionARN'] },
  }]);
  expect(config.CustomErrorResponses ?? []).toEqual([]);
  const policies = Object.values(template.findResources('AWS::S3::BucketPolicy'));
  const statements = policies.flatMap(p => p.Properties.PolicyDocument.Statement);
  const grant = statements.find(s => s.Principal?.Service === 'cloudfront.amazonaws.com' && s.Action.includes('s3:ListBucket'));
  expect(grant?.Effect).toBe('Allow');
  expect(JSON.stringify(grant.Condition.StringEquals['AWS:SourceArn'])).toContain(JSON.stringify({ Ref: dist }));
});

test('uploads bundles, product HTML and shell before publishing the matching private manifest', () => {
  const uploads = template.findResources('Custom::CDKBucketDeployment');
  const upload = (prefix: string) => Object.entries(uploads).find(([id]) => id.startsWith(prefix))!;
  const [staticId, assets] = upload('DeployStaticAssets');
  const [pagesId, pages] = upload('DeployProductPages');
  const [shellId, shell] = upload('DeploySiteShell');
  const [publish] = Object.values(template.findResources('Custom::ProductRouteIndex'));
  expect(pages.DependsOn).toContain(staticId);
  expect(shell.DependsOn).toContain(pagesId);
  expect(publish.DependsOn).toContain(shellId);
  expect(assets.Properties.SystemMetadata['cache-control']).toBe('public, max-age=31536000, immutable');
  for (const deployment of [pages, shell]) expect(deployment.Properties.SystemMetadata['cache-control']).toBe('no-cache');
  expect(pages.Properties.Prune).toBe(false);
  expect(shell.Properties.Exclude).toEqual(expect.arrayContaining(['static/*', 'p/*/index.html', '*/p/*/index.html', '__route-index/*']));
  const [pagesDir, manifestDir] = pages.Properties.SourceObjectKeys.map((key: string) =>
    path.join(output, 'asset.' + path.basename(key, '.zip')));
  expect(fs.existsSync(path.join(pagesDir, 'es/p/tea/index.html'))).toBe(true);
  expect(fs.existsSync(path.join(pagesDir, 'index.html'))).toBe(false);
  const manifest = fs.readFileSync(path.join(manifestDir, publish.Properties.ManifestKey), 'utf8');
  expect(JSON.parse(manifest)).toEqual([createHash('sha256').update('/es/p/tea').digest('hex')]);
  expect(publish.Properties.ManifestKey).toBe('__route-index/' + createHash('sha256').update(manifest).digest('hex') + '.json');
});
