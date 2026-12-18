# Storefront infrastructure (AWS CDK)

Deploys `frontend/build` as a public website: a private S3 bucket served only through CloudFront.

## What gets created (us-east-1)

| Resource | Settings |
|----------|----------|
| Site bucket | Block Public Access on, SSE-S3, TLS 1.2+ only, ACLs disabled, server access logs. Readable only by the distribution (Origin Access Control). Emptied and deleted with the stack. |
| CloudFront distribution | HTTPS only (HTTP redirects), HTTP/2 + HTTP/3, IPv6, GET/HEAD only, compression, price class 100. |
| Response headers policy | Content-Security-Policy, HSTS (1 year), X-Content-Type-Options, X-Frame-Options DENY, Referrer-Policy, Permissions-Policy, Cross-Origin-Opener-Policy. |
| CloudFront Function and KeyValueStore | Serves prerendered HTML for built product URLs. New slugs, missing translations and failed lookups reach the storefront shell at `/index.html`. File and API requests pass through. |
| Product route publisher | A CloudFormation custom resource reconciles the store with the HTML in the current build. |
| AWS WAF web ACL | AWS IP reputation list, Common Rule Set, Known Bad Inputs, and a limit of 5000 requests per IP per 5 minutes. |
| Log bucket | CloudFront access logs (`AWSLogs/<account>/CloudFront/`, JSON) and S3 access logs (`s3-access/`). Expires objects after 90 days. Kept when the stack is deleted. |

Caching: files under `static/` have hashed names and get `max-age=1 year, immutable`. Everything else gets `no-cache`, so a new deploy shows up on the next page load. Each deploy also invalidates `/*`. Source maps are not uploaded.

The site upload fills in the CloudFront origin in the product HTML, sitemap files and `robots.txt` when the build used the local preview origin. To publish links under a custom storefront origin, set `PUBLIC_BASE_URL` for the frontend build. [Frontend build settings](../frontend/README.md#build-the-product-sitemap)

### Product routing

1. CDK discovers the product `index.html` files in `frontend/build`. Each store key is the SHA-256 of the clean path, including its locale prefix. A trailing slash resolves to the same key.
2. CloudFormation uploads hashed bundles, then product HTML and a private, content-addressed manifest, then the shell and sitemaps. The publisher reads that manifest and adds or removes up to 50 keys per request using the store’s current ETag.
3. When a route retires, its clean URL returns to the shell after the store update propagates. S3 keeps the retired HTML and earlier manifests for edges still using the old index and for stack rollback. These objects remain until the site bucket is deleted.

The viewer function applies to the static origin. A missing static file returns the S3 `404`. Other storefront routes continue to use React Router. [CloudFront hosting issue](../docs/issues/30-frontend-platform/08-cloudfront-prerender-hosting.md)

`cdk synth` runs [cdk-nag](https://github.com/cdklabs/cdk-nag) (AWS Solutions pack) and fails on any unacknowledged finding. Each acknowledgement in `lib/static-site-stack.ts` states its reason.

## Deploy

```bash
cp .env.example .env   # set ACCOUNT_ID
./deploy.sh            # add -y to skip the confirmations
```

The script gets credentials with ADA when the profile has none, checks the account, builds the frontend, bootstraps CDK if needed, shows `cdk diff` and asks before deploying. Its live checks compare a clean product URL with the built HTML and compare an unbuilt slug and `/cart` with the shell. They also check missing-file status, HTTPS redirects, security headers and anonymous bucket access.

## Remove

```bash
npx cdk destroy ValkeyShopStaticSite
```

The log bucket is retained; delete it by hand if you no longer need the logs.

## Known limits

- No custom domain, so CloudFront uses its default `*.cloudfront.net` certificate, which still accepts TLS 1.0 clients. Add a domain and an ACM certificate to enforce TLS 1.2.
- The CSP allows `unpkg.com` (Phosphor icon CSS and fonts) and `'unsafe-inline'` for styles. Update `lib/static-site-stack.ts` if the frontend adds other origins.
- Cost: AWS WAF is about $9/month (web ACL + 4 rules) plus $0.60 per million requests, on top of CloudFront, S3 and log delivery usage.
