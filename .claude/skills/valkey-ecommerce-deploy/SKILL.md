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

Load the `aws-emulator` skill and follow it; it is policy for this stage. In particular read
`references/connect.md` for the exact environment setup and `references/troubleshooting.md` for
error classification. Summary of what this stage must do:

1. Ensure the latest emulator release is installed and running on `127.0.0.1:9297`
   (background start, wait on the health check; start it with telemetry off for this automated
   run and tell the user telemetry is otherwise on by default).
2. In a dedicated shell environment, point the AWS CLI and CDK at the emulator exactly as
   `references/connect.md` says: its per-run config, credentials and CA files under
   `~/.aws/emulator/<port>/`, endpoint and CA-bundle variables, and **unset every real AWS
   credential variable and `AWS_PROFILE`**. Verify `aws sts get-caller-identity` returns account
   `000000000000` before any CDK command. Never weaken TLS verification; never commit the
   per-run `config`, `emulator_credentials` or `ca.pem`.
3. From `infra/`, against the emulator:
   - `ACCOUNT_ID=000000000000 npx --no-install cdk bootstrap aws://000000000000/us-east-1`
   - `ACCOUNT_ID=000000000000 npx --no-install cdk deploy ValkeyShopStaticSite --require-approval never`
4. Classify the result:
   - **Deploy succeeds**: stage 2 passed. Optionally spot-check (`aws s3 ls`, describe-stacks)
     against the emulator.
   - **Fails with HTTP 501 / `NotImplemented`** (CloudFront, WAF or another service this stack
     uses may not be covered by the installed build): that is an emulator coverage gap, not a
     project defect. Report exactly which resource/operation hit the gap, offer the
     aws-emulator compatibility check for evidence, and ask the user whether the rehearsal
     counts as passed for the resources the emulator could create. Only the user may wave a
     coverage gap through.
   - **Fails for any other reason** (template validation, asset bundling, permissions logic,
     bad parameters): a real defect. Stage 2 failed; stop and fix. Do not proceed.
5. Emulator state is in-memory and single-account; restart the process for a clean slate.
   Leave the emulator running or stop it — but either way, stage 3 must not inherit its
   environment.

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
3. **Ask the user to confirm the deploy in the conversation** (name the stack
   `ValkeyShopStaticSite`, the account from `infra/.env`, and region `us-east-1`). This is the
   production gate; `-y` below suppresses the script's own TTY prompts, so the conversation
   confirmation replaces them. Without an explicit yes, stop.
4. Run `cd infra && ./deploy.sh -y` with a generous timeout (10 minutes; CloudFront
   distribution updates are slow). The script rebuilds the frontend, synthesizes with cdk-nag,
   diffs, deploys, and then smoke-tests the live site itself (home page, client routes,
   prerendered product HTML, SPA fallback, 404s, HTTPS redirect, security headers, private
   bucket).
5. Report the outcome faithfully: the `SiteUrl` from `infra/cdk-outputs.json` on success, or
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
