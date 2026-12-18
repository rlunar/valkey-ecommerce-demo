import * as fs from 'node:fs';
import * as path from 'node:path';
import { createHash } from 'node:crypto';
import { Aws, CfnOutput, CustomResource, Duration, IgnoreMode, RemovalPolicy, Stack, Validations, type StackProps } from 'aws-cdk-lib';
import * as cloudfront from 'aws-cdk-lib/aws-cloudfront';
import * as origins from 'aws-cdk-lib/aws-cloudfront-origins';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import * as nodejs from 'aws-cdk-lib/aws-lambda-nodejs';
import * as logs from 'aws-cdk-lib/aws-logs';
import * as s3 from 'aws-cdk-lib/aws-s3';
import * as s3deploy from 'aws-cdk-lib/aws-s3-deployment';
import * as wafv2 from 'aws-cdk-lib/aws-wafv2';
import { Provider } from 'aws-cdk-lib/custom-resources';
import type { Construct } from 'constructs';
import { productRouteKeys } from './product-routes';

export interface StaticSiteStackProps extends StackProps {
  /** Directory holding the production build of the React app (frontend/build). */
  readonly siteBuildDir: string;
  /**
   * Requests allowed per client IP in any 5-minute window before AWS WAF blocks it.
   * Kept high because hackathon attendees often share one venue IP.
   * @default 5000
   */
  readonly rateLimitPer5Min?: number;
}

/**
 * Public storefront for anonymous shoppers.
 *
 * - The S3 bucket is private (Block Public Access, TLS only, no ACLs). Only this
 *   CloudFront distribution can read it, through Origin Access Control.
 * - CloudFront serves HTTPS only, with security headers and a Content Security Policy.
 * - AWS WAF applies AWS managed rules and a per-IP rate limit.
 * - CloudFront access logs (standard logging v2) and S3 server access logs go to a
 *   separate private log bucket that expires objects after 90 days.
 *
 * The site is public content, so the distribution has no authentication.
 * Must be deployed in us-east-1: CloudFront-scoped WAF web ACLs and CloudFront
 * log delivery sources only exist there.
 */
export class StaticSiteStack extends Stack {
  public readonly distribution: cloudfront.Distribution;

  constructor(scope: Construct, id: string, props: StaticSiteStackProps) {
    super(scope, id, props);

    const buildDir = path.resolve(props.siteBuildDir);
    for (const required of ['index.html', 'static', 'sitemap.xml', 'robots.txt']) {
      if (!fs.existsSync(path.join(buildDir, required))) {
        throw new Error(
          `Missing ${required} in ${buildDir}. Run "npm ci && npm run build" in frontend/ first.`,
        );
      }
    }

    // ---------- Log bucket ----------
    const logBucket = new s3.Bucket(this, 'LogBucket', {
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      encryption: s3.BucketEncryption.S3_MANAGED,
      enforceSSL: true,
      minimumTLSVersion: 1.2,
      objectOwnership: s3.ObjectOwnership.BUCKET_OWNER_ENFORCED,
      versioned: false,
      lifecycleRules: [
        { expiration: Duration.days(90), abortIncompleteMultipartUploadAfter: Duration.days(1) },
      ],
      // Logs are audit records: keep them if the stack is deleted.
      removalPolicy: RemovalPolicy.RETAIN,
    });

    // ---------- Site bucket ----------
    const siteBucket = new s3.Bucket(this, 'SiteBucket', {
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      encryption: s3.BucketEncryption.S3_MANAGED,
      enforceSSL: true,
      minimumTLSVersion: 1.2,
      objectOwnership: s3.ObjectOwnership.BUCKET_OWNER_ENFORCED,
      serverAccessLogsBucket: logBucket,
      serverAccessLogsPrefix: 's3-access/site/',
      // Contents are rebuilt from source on every deploy, so the bucket is disposable.
      removalPolicy: RemovalPolicy.DESTROY,
      autoDeleteObjects: true,
    });

    // ---------- AWS WAF ----------
    const managedRule = (name: string, priority: number): wafv2.CfnWebACL.RuleProperty => ({
      name,
      priority,
      overrideAction: { none: {} },
      statement: { managedRuleGroupStatement: { vendorName: 'AWS', name } },
      visibilityConfig: {
        cloudWatchMetricsEnabled: true,
        metricName: name,
        sampledRequestsEnabled: true,
      },
    });

    const webAcl = new wafv2.CfnWebACL(this, 'WebAcl', {
      scope: 'CLOUDFRONT',
      defaultAction: { allow: {} },
      visibilityConfig: {
        cloudWatchMetricsEnabled: true,
        metricName: 'ValkeyShopWebAcl',
        sampledRequestsEnabled: true,
      },
      rules: [
        managedRule('AWSManagedRulesAmazonIpReputationList', 0),
        {
          name: 'RateLimitPerIp',
          priority: 1,
          action: { block: {} },
          statement: {
            rateBasedStatement: {
              aggregateKeyType: 'IP',
              limit: props.rateLimitPer5Min ?? 5000,
              evaluationWindowSec: 300,
            },
          },
          visibilityConfig: {
            cloudWatchMetricsEnabled: true,
            metricName: 'RateLimitPerIp',
            sampledRequestsEnabled: true,
          },
        },
        managedRule('AWSManagedRulesCommonRuleSet', 2),
        managedRule('AWSManagedRulesKnownBadInputsRuleSet', 3),
      ],
    });

    // ---------- Response headers ----------
    // Brand fonts are self-hosted. The only third-party origin is unpkg.com for
    // Phosphor icon CSS + fonts (src/helper/PhosphorIconInit.js).
    // 'unsafe-inline' for styles only: React components use inline style attributes.
    const csp = [
      "default-src 'self'",
      "script-src 'self'",
      "style-src 'self' 'unsafe-inline' https://unpkg.com",
      "font-src 'self' data: https://unpkg.com",
      "img-src 'self' data: blob:",
      "connect-src 'self'",
      "object-src 'none'",
      "base-uri 'self'",
      "form-action 'self'",
      "frame-ancestors 'none'",
      'upgrade-insecure-requests',
    ].join('; ');

    const securityHeaders = new cloudfront.ResponseHeadersPolicy(this, 'SecurityHeaders', {
      comment: 'Security headers for the Valkey shop storefront',
      securityHeadersBehavior: {
        contentSecurityPolicy: { contentSecurityPolicy: csp, override: true },
        strictTransportSecurity: {
          accessControlMaxAge: Duration.days(365),
          includeSubdomains: true,
          override: true,
        },
        contentTypeOptions: { override: true },
        frameOptions: { frameOption: cloudfront.HeadersFrameOption.DENY, override: true },
        referrerPolicy: {
          referrerPolicy: cloudfront.HeadersReferrerPolicy.STRICT_ORIGIN_WHEN_CROSS_ORIGIN,
          override: true,
        },
      },
      customHeadersBehavior: {
        customHeaders: [
          {
            header: 'Permissions-Policy',
            value: 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
            override: true,
          },
          { header: 'Cross-Origin-Opener-Policy', value: 'same-origin', override: true },
        ],
      },
    });

    // ---------- Storefront routing ----------
    const routeStore = new cloudfront.KeyValueStore(this, 'ProductRouteStore');
    const spaRewrite = new cloudfront.Function(this, 'SpaRewrite', {
      comment: 'Serve built product HTML and fall back to React Router',
      runtime: cloudfront.FunctionRuntime.JS_2_0,
      keyValueStore: routeStore,
      code: cloudfront.FunctionCode.fromFile({ filePath: path.join(__dirname, 'spa-rewrite.mjs') }),
    });

    // ---------- CloudFront ----------
    this.distribution = new cloudfront.Distribution(this, 'Distribution', {
      comment: 'Valkey e-commerce demo storefront',
      defaultRootObject: 'index.html',
      priceClass: cloudfront.PriceClass.PRICE_CLASS_100,
      httpVersion: cloudfront.HttpVersion.HTTP2_AND_3,
      enableIpv6: true,
      webAclId: webAcl.attrArn,
      defaultBehavior: {
        origin: origins.S3BucketOrigin.withOriginAccessControl(siteBucket, {
          // ListBucket lets S3 return 404 for a missing file through this distribution.
          originAccessLevels: [cloudfront.AccessLevel.READ, cloudfront.AccessLevel.LIST],
        }),
        viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
        allowedMethods: cloudfront.AllowedMethods.ALLOW_GET_HEAD,
        cachedMethods: cloudfront.CachedMethods.CACHE_GET_HEAD,
        cachePolicy: cloudfront.CachePolicy.CACHING_OPTIMIZED,
        responseHeadersPolicy: securityHeaders,
        compress: true,
        functionAssociations: [
          { function: spaRewrite, eventType: cloudfront.FunctionEventType.VIEWER_REQUEST },
        ],
      },
    });
    siteBucket.addToResourcePolicy(new iam.PolicyStatement({
      effect: iam.Effect.DENY,
      principals: [new iam.ServicePrincipal('cloudfront.amazonaws.com')],
      actions: ['s3:GetObject'],
      resources: [siteBucket.arnForObjects('__route-index/*')],
    }));
    Validations.of(this.distribution).acknowledge({
      id: 'Annotation::@aws-cdk/aws-cloudfront-origins:listBucketSecurityRisk',
      reason: 'The default root object and viewer-request function both route / to index.html.',
    });

    // ---------- CloudFront access logs (standard logging v2) ----------
    // With no prefix on the destination, CloudFront writes to AWSLogs/<account>/CloudFront/.
    logBucket.addToResourcePolicy(
      new iam.PolicyStatement({
        sid: 'AWSLogDeliveryWrite',
        principals: [new iam.ServicePrincipal('delivery.logs.amazonaws.com')],
        actions: ['s3:PutObject'],
        resources: [logBucket.arnForObjects(`AWSLogs/${Aws.ACCOUNT_ID}/*`)],
        conditions: {
          StringEquals: {
            's3:x-amz-acl': 'bucket-owner-full-control',
            'aws:SourceAccount': Aws.ACCOUNT_ID,
          },
          ArnLike: {
            'aws:SourceArn': `arn:${Aws.PARTITION}:logs:${Aws.REGION}:${Aws.ACCOUNT_ID}:delivery-source:*`,
          },
        },
      }),
    );

    const logSource = new logs.CfnDeliverySource(this, 'CloudFrontLogSource', {
      name: `${this.stackName}-cf-access`,
      logType: 'ACCESS_LOGS',
      resourceArn: this.distribution.distributionArn,
    });
    const logDestination = new logs.CfnDeliveryDestination(this, 'CloudFrontLogDestination', {
      name: `${this.stackName}-cf-access-s3`,
      destinationResourceArn: logBucket.bucketArn,
      outputFormat: 'json',
    });
    logDestination.node.addDependency(logBucket.policy!);
    const logDelivery = new logs.CfnDelivery(this, 'CloudFrontLogDelivery', {
      deliverySourceName: logSource.name,
      deliveryDestinationArn: logDestination.attrArn,
    });
    logDelivery.addResourceDependency(logSource);

    // ---------- Site content ----------
    // Hashed bundles under static/ never change for a given name: cache for a year.
    // Old bundles are kept (prune: false) so open tabs on the previous release can
    // still lazy-load their chunks after a deploy.
    const staticDeployment = new s3deploy.BucketDeployment(this, 'DeployStaticAssets', {
      sources: [s3deploy.Source.asset(path.join(buildDir, 'static'), { exclude: ['**/*.map'] })],
      destinationBucket: siteBucket,
      destinationKeyPrefix: 'static/',
      prune: false,
      cacheControl: [
        s3deploy.CacheControl.setPublic(),
        s3deploy.CacheControl.maxAge(Duration.days(365)),
        s3deploy.CacheControl.immutable(),
      ],
      memoryLimit: 1024,
    });

    const withPublicOrigin = (patterns: string[]): s3deploy.ISource => {
      const asset = s3deploy.Source.asset(buildDir, {
        ignoreMode: IgnoreMode.GIT,
        exclude: ['**', '!**/', ...patterns.map(pattern => '!/' + pattern)],
      });
      // The assigned distribution origin becomes available during deployment.
      return {
        bind: (scope, context) => ({
          ...asset.bind(scope, context),
          markers: { 'http://localhost:4173/': `https://${this.distribution.distributionDomainName}/` },
        }),
      };
    };
    const productHtml = ['p/*/index.html', '*/p/*/index.html'];
    const sitemaps = ['robots.txt', 'sitemap.xml', 'sitemap-*.xml'];
    const keys = productRouteKeys(buildDir);
    const manifest = JSON.stringify(keys);
    const manifestKey = '__route-index/' + createHash('sha256').update(manifest).digest('hex') + '.json';
    const productDeployment = new s3deploy.BucketDeployment(this, 'DeployProductPages', {
      sources: [...(keys.length ? [withPublicOrigin(productHtml)] : []), s3deploy.Source.data(manifestKey, manifest)],
      destinationBucket: siteBucket,
      prune: false,
      cacheControl: [s3deploy.CacheControl.noCache()],
      distribution: this.distribution,
      distributionPaths: ['/*'],
      memoryLimit: 1024,
    });
    productDeployment.node.addDependency(staticDeployment);

    const shellDeployment = new s3deploy.BucketDeployment(this, 'DeploySiteShell', {
      sources: [
        s3deploy.Source.asset(buildDir, { exclude: ['static/**', '**/*.map', '.htaccess', '_redirects', ...sitemaps, ...productHtml] }),
        withPublicOrigin(sitemaps),
      ],
      destinationBucket: siteBucket,
      // An edge can still reference a retired page while store updates propagate.
      exclude: ['static/*', ...productHtml, '__route-index/*'],
      prune: true,
      cacheControl: [s3deploy.CacheControl.noCache()],
      distribution: this.distribution,
      distributionPaths: ['/*'],
      memoryLimit: 1024,
    });
    shellDeployment.node.addDependency(productDeployment);

    const publisherLogs = new logs.LogGroup(this, 'ProductRouteLogs', { retention: logs.RetentionDays.ONE_MONTH });
    const routeRole = (id: string) => {
      const role = new iam.Role(this, id, { assumedBy: new iam.ServicePrincipal('lambda.amazonaws.com') });
      publisherLogs.grantWrite(role);
      return role;
    };
    const publisherRole = routeRole('ProductRoutePublisherRole');
    const publisher = new nodejs.NodejsFunction(this, 'ProductRoutePublisher', {
      entry: path.join(__dirname, 'route-index-publisher.ts'),
      depsLockFilePath: path.join(__dirname, '../package-lock.json'),
      runtime: lambda.Runtime.NODEJS_26_X,
      role: publisherRole,
      logGroup: publisherLogs,
      bundling: { bundleAwsSDK: true, minify: true },
      timeout: Duration.minutes(10),
    });
    publisher.addToRolePolicy(new iam.PolicyStatement({
      actions: ['s3:GetObject'],
      resources: [siteBucket.arnForObjects('__route-index/*')],
    }));
    publisher.addToRolePolicy(new iam.PolicyStatement({
      actions: ['cloudfront-keyvaluestore:DescribeKeyValueStore', 'cloudfront-keyvaluestore:ListKeys', 'cloudfront-keyvaluestore:UpdateKeys'],
      resources: [routeStore.keyValueStoreArn],
    }));
    const providerRole = routeRole('ProductRouteProviderRole');
    const provider = new Provider(this, 'ProductRouteProvider', {
      onEventHandler: publisher,
      frameworkOnEventRole: providerRole,
      logGroup: publisherLogs,
    });
    const bucketId = this.getLogicalId(siteBucket.node.defaultChild as s3.CfnBucket);
    Validations.of(publisherRole).acknowledge({
      id: `AwsSolutions-IAM5[Resource::<${bucketId}.Arn>/__route-index/*]`,
      reason: 'Each release has an immutable manifest key. Rollback reads older manifests in this prefix.',
    });
    const publisherId = this.getLogicalId(publisher.node.defaultChild as lambda.CfnFunction);
    Validations.of(providerRole).acknowledge({
      id: `AwsSolutions-IAM5[Resource::<${publisherId}.Arn>:*]`,
      reason: 'The CDK provider grants invocation of the publisher and its qualified versions.',
    });
    Validations.of(provider).acknowledge({
      id: 'AwsSolutions-L1',
      reason: 'The framework Lambda runtime is selected and maintained by the CDK Provider construct.',
    });
    const index = new CustomResource(this, 'PublishProductRoutes', {
      resourceType: 'Custom::ProductRouteIndex',
      serviceToken: provider.serviceToken,
      properties: { StoreArn: routeStore.keyValueStoreArn, Bucket: siteBucket.bucketName, ManifestKey: manifestKey },
    });
    index.node.addDependency(shellDeployment);

    new CfnOutput(this, 'SiteUrl', { value: `https://${this.distribution.distributionDomainName}` });
    new CfnOutput(this, 'DistributionId', { value: this.distribution.distributionId });
    new CfnOutput(this, 'BucketName', { value: siteBucket.bucketName });
    new CfnOutput(this, 'BucketRegionalDomainName', { value: siteBucket.bucketRegionalDomainName });
    new CfnOutput(this, 'LogBucketName', { value: logBucket.bucketName });

    this.addNagSuppressions(logBucket);
  }

  private addNagSuppressions(logBucket: s3.Bucket): void {
    Validations.of(logBucket).acknowledge({
      id: 'AwsSolutions-S1',
      reason: 'This is the access log bucket; logging it to itself would loop.',
    });
    const distributionAcks = [
      {
        id: 'AwsSolutions-CFR1',
        reason: 'Public storefront for a global audience; no geo restriction wanted.',
      },
      {
        id: 'AwsSolutions-CFR3',
        reason: 'Access logging uses CloudFront standard logging v2 (AWS::Logs::Delivery), which cdk-nag does not detect.',
      },
      {
        id: 'AwsSolutions-CFR4',
        reason:
          'No custom domain: the default *.cloudfront.net certificate does not allow setting a minimum TLS version. Add a domain + ACM certificate to enforce TLSv1.2_2021.',
      },
    ];
    for (const ack of distributionAcks) Validations.of(this.distribution).acknowledge(ack);

    // The singleton Lambda that CDK creates for BucketDeployment. Its role and
    // runtime are owned by aws-cdk-lib, which scopes S3 access to the CDK assets
    // bucket and the site bucket; the Resource::* grant is cloudfront:CreateInvalidation.
    const deploymentHandlers = this.node.children.filter((c) =>
      c.node.id.startsWith('Custom::CDKBucketDeployment'),
    );
    if (deploymentHandlers.length === 0) {
      throw new Error('BucketDeployment handler not found; update the cdk-nag acknowledgements.');
    }
    for (const handler of deploymentHandlers) {
      for (const id of ['AwsSolutions-IAM4', 'AwsSolutions-IAM5', 'AwsSolutions-L1']) {
        Validations.of(handler).acknowledge({
          id,
          reason: 'CDK-managed BucketDeployment handler: role, policy and runtime come from aws-cdk-lib.',
        });
      }
    }
  }
}
