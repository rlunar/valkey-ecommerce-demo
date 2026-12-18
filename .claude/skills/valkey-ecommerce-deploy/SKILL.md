---
name: valkey-ecommerce-deploy
description: Gated deploy of the ValkeyMarket storefront. Stage 1 tests and builds the frontend and synthesizes the CDK app locally; stage 2 rehearses the CloudFormation deployment against the local AWS emulator; stage 3 deploys to real AWS with infra/deploy.sh only after both pass and the user confirms. Use when the user asks to deploy the website, rehearse a deploy, or validate the stack before deploying.
---

# ValkeyMarket gated deploy

Three stages, strictly in order. A stage runs only when every earlier stage passed in this
session. Report each stage's outcome before starting the next. Never skip to stage 3.

Paths are relative to the repo root (the directory with `HACKATHON.md`). Logs from `deploy.sh`
land in `infra/.deploy-logs/`.

## Stage 1 — local build and synth

1. `npm ci --prefix frontend && npm test --prefix frontend && npm run build --prefix frontend`
   - All tests must pass. The build must produce `frontend/build/index.html` (and, once
     feature 30 prerendering lands, `frontend/build/p/<slug>/index.html` pages — check for one).
2. `npm ci --prefix infra`, then from `infra/`:
   `ACCOUNT_ID=000000000000 npx --no-install cdk synth --strict -q`
   - cdk-nag runs during synth; any error fails the stage. The placeholder account is fine for
     synth; the real deploy reads `ACCOUNT_ID` from `infra/.env`.
3. On failure: stop, show the failing output, fix or report. Do not continue to stage 2.

## Stage 2 — rehearse against the AWS emulator

Load the `aws-emulator` skill and follow it; it is policy for this stage (`references/connect.md`
for the environment, `references/troubleshooting.md` for errors and issue reporting).

1. **Run it in Docker** (no `sudo`; the package install needs it). Build the image from the
   `LTS/latest` RPM exactly as `references/container.md` shows (rebuild with
   `docker build --pull --no-cache -t aws-emulator .` when `gh release view -R aws/aws-emulator`
   shows a newer release than `docker run --rm --entrypoint aws-emulator aws-emulator -v`), then:

   ```bash
   mkdir -p ~/.aws/emulator/9297
   docker network create aws-emulator 2>/dev/null || true
   docker run -d --rm --name aws-emulator --network aws-emulator \
     --cap-drop ALL --security-opt no-new-privileges --read-only \
     -p 127.0.0.1:9297:9297 --user "$(id -u):$(id -g)" -e EMULATOR_TELEMETRY=off \
     -v "$HOME/.aws/emulator/9297:/home/emulator/.aws/emulator/9297" aws-emulator --idle-timeout 3600
   ```

   Wait on `curl -sf --cacert ~/.aws/emulator/9297/ca.pem https://127.0.0.1:9297/__admin/health`
   (the first probes fail until `ca.pem` exists). Tell the user telemetry is off for this run and
   on by default otherwise.
2. **Environment: inline, in one subshell per command.** Writing `~/.aws/emulator/9297.env` may
   be denied by the harness; don't depend on it. Use this prefix and keep every emulator command
   inside the parentheses, so nothing leaks into later commands or into stage 3:

   ```bash
   ( unset AWS_ACCESS_KEY_ID AWS_SECRET_ACCESS_KEY AWS_SESSION_TOKEN AWS_PROFILE AWS_DEFAULT_PROFILE \
       AWS_WEB_IDENTITY_TOKEN_FILE AWS_ROLE_ARN AWS_ROLE_SESSION_NAME AWS_CONTAINER_CREDENTIALS_RELATIVE_URI \
       AWS_CONTAINER_CREDENTIALS_FULL_URI AWS_CONTAINER_AUTHORIZATION_TOKEN
     E=$HOME/.aws/emulator/9297
     export AWS_ENDPOINT_URL=https://127.0.0.1:9297 AWS_SHARED_CREDENTIALS_FILE=$E/emulator_credentials \
       AWS_CONFIG_FILE=$E/config AWS_EC2_METADATA_DISABLED=true AWS_REGION=us-east-1 AWS_DEFAULT_REGION=us-east-1 \
       AWS_CA_BUNDLE=$E/ca.pem NODE_EXTRA_CA_CERTS=$E/ca.pem AWS_PAGER=""
     [ "$(aws sts get-caller-identity --query Account --output text)" = 000000000000 ] || { echo NOT-EMULATOR; exit 9; }
     <command> )
   ```

   `NODE_EXTRA_CA_CERTS` is required: the CDK CLI is the JavaScript SDK, which ignores
   `AWS_CA_BUNDLE`. `AWS_CA_BUNDLE` is required because the generated `config` points at a
   container path. The account guard must stay in every subshell. Never weaken TLS verification;
   never commit the per-run `config`, `emulator_credentials` or `ca.pem`.
3. From `infra/`, inside that subshell:
   - `ACCOUNT_ID=000000000000 npx --no-install cdk bootstrap aws://000000000000/us-east-1`
   - `ACCOUNT_ID=000000000000 npx --no-install cdk deploy ValkeyShopStaticSite --require-approval never`
4. **Known emulator gaps for this stack** (emulator 1.0.1312, 2026-12-18). Check each issue's
   state with `gh issue view <n> -R aws/aws-emulator --json state`; while open, expect the failure
   and treat it as a coverage gap, not a project defect:

   | Symptom | Cause | Tracking |
   |---------|-------|----------|
   | `Template format error: Unrecognized resource types: [AWS::Logs::DeliverySource, AWS::Logs::DeliveryDestination, AWS::Logs::Delivery]` | CloudFront standard logging v2 resource types not in the emulator's CloudFormation | [aws/aws-emulator#885](https://github.com/aws/aws-emulator/issues/885) |
   | `DeployStaticAssets` (`Custom::CDKBucketDeployment`) fails after about 90 s with no reason; its log group shows `AttributeError: 'str' object has no attribute 'decode'` from `os.environ` in `urllib.request.getproxies_environment` | Python Lambda runtime bug, CDK's BucketDeployment handler can't answer CloudFormation | [aws/aws-emulator#734](https://github.com/aws/aws-emulator/issues/734) |
   | During rollback, `SiteBucketAutoDeleteObjectsCustomResource` `DELETE_FAILED`: `AccessDenied ... s3:GetBucketTagging ... because no identity-based policy allows` | The role is granted only by the bucket policy; either the policy was deleted first (likely [#254](https://github.com/aws/aws-emulator/issues/254)) or bucket-policy grants aren't evaluated. Bucket policies are outside the emulator's design scope | [aws/aws-emulator#942](https://github.com/aws/aws-emulator/issues/942) (may be a symptom of #254) |

5. **Rehearse the rest after a resource-type gap.** When CloudFormation rejects only unsupported
   resource types, ask the user, then deploy a temporary copy of
   `infra/cdk.out/ValkeyShopStaticSite.template.json` with just those resources removed (first
   check that no other resource or output refers to them), in a `mktemp -d` directory, through
   `aws cloudformation deploy --template-file <copy> --stack-name ValkeyShopStaticSite
   --capabilities CAPABILITY_IAM CAPABILITY_NAMED_IAM CAPABILITY_AUTO_EXPAND` inside the emulator
   subshell (`cdk deploy` must run first so the assets are published to the emulator's bootstrap
   bucket). Never change the stack code for this. On failure, read the stack events in time order:
   the `ROLLBACK_IN_PROGRESS` reason names the resource that failed; then read that Lambda's log
   group with `aws logs filter-log-events` for the real error.
6. Classify every failure:
   - Matches a row above, a `NotImplemented` (HTTP 501), or another emulator issue you find with
     `gh issue list -R aws/aws-emulator --state all --search "<error>"`: coverage gap. Report the
     resources that were and weren't exercised, link the issue, and ask the user whether to waive
     it. Only the user may wave a gap through.
   - Anything else (template validation of supported types, asset bundling, a handler bug in our
     own code, bad parameters): a real defect. Stage 2 failed; stop and fix.
7. Stop the emulator when done (`docker stop aws-emulator`): its state, including a stack stuck
   in `ROLLBACK_FAILED`, is in memory only. Stage 3 must not inherit any of its environment.
8. New emulator gaps: draft a report as `references/troubleshooting.md` "Reporting issues" says
   (search first; show the user the full draft; file only after they confirm).

## Stage 3 — deploy to real AWS

Only after stages 1 and 2 passed (or the user explicitly waved through a stage-2 coverage gap).

1. **Clean environment first.** In a fresh shell (or by explicitly unsetting them), make sure
   none of the emulator variables are set: `AWS_ENDPOINT_URL`, `AWS_CA_BUNDLE`,
   `AWS_CONFIG_FILE`, `AWS_SHARED_CREDENTIALS_FILE`, `AWS_ACCESS_KEY_ID`,
   `AWS_SECRET_ACCESS_KEY`, `AWS_SESSION_TOKEN`. A real deploy pointed at the emulator, or an
   emulator credential sent to AWS, are both failures of this skill.
2. Preconditions: `infra/.env` exists with a 12-digit `ACCOUNT_ID` (copy `infra/.env.example`
   if missing and ask the user for the account). `gum`, `aws`, `node`, `npm`, `curl` installed;
   `ada` only if the profile has no valid credentials.
3. **Show the impact first.** Run the read-only `npx --no-install cdk diff ValkeyShopStaticSite`
   against the real account (in a subshell with the emulator variables unset, `AWS_PROFILE` and
   `ACCOUNT_ID` from `infra/.env`, `ada credentials update ... --once` only if
   `aws sts get-caller-identity` isn't that account) and tell the user what changes, or that
   there are none. `deploy.sh -y` deploys right after its own diff without pausing.
4. **Ask the user to confirm the deploy in the conversation** (name the stack
   `ValkeyShopStaticSite`, the account from `infra/.env`, and region `us-east-1`). This is the
   production gate; `-y` below suppresses the script's own TTY prompts, so the conversation
   confirmation replaces them. Without an explicit yes, stop.
5. Run `cd infra && ./deploy.sh -y` in a subshell that first unsets `AWS_ENDPOINT_URL AWS_CA_BUNDLE AWS_CONFIG_FILE AWS_SHARED_CREDENTIALS_FILE AWS_ACCESS_KEY_ID AWS_SECRET_ACCESS_KEY AWS_SESSION_TOKEN NODE_EXTRA_CA_CERTS`, with a generous timeout (10 minutes; CloudFront
   distribution updates are slow). The script rebuilds the frontend, synthesizes with cdk-nag,
   diffs, deploys, and then smoke-tests the live site itself (home page, client routes,
   prerendered product HTML, SPA fallback, 404s, HTTPS redirect, security headers, private
   bucket).
6. Report the outcome faithfully: the `SiteUrl` from `infra/cdk-outputs.json` on success, or
   the failing check and the tail of the relevant log in `infra/.deploy-logs/` on failure.
   Never mark the deploy done if any smoke check failed.

## Rules

- Stages are a gate, not a suggestion: no stage 3 without green stages 1 and 2 in this session.
- Never run the real deploy with emulator environment variables set, and never point stage-2
  commands at real AWS.
- Do not edit `infra/.env`, rotate credentials, or change the stack to make a stage pass
  without telling the user what changed and why.
- `deploy.sh` refuses to run beside another CDK process using `infra/cdk.out`; respect that
  rather than deleting lock state.
