# Video call

A minimal, private 1:1 video call that runs in the browser. Open the app, click
**Start a call**, and send the link to one other person. There are no accounts and
nothing is recorded. Media goes peer-to-peer over WebRTC (DTLS-SRTP), so it never
passes through our backend. The only exception is when a TURN relay is needed, and
the relay sees encrypted packets only.

```
packages/
  core/       shared types: signaling messages, room ID rules
  functions/  Lambda handlers: WebSocket signaling and GET /ice
  web/        Vite + React SPA
sst.config.ts infrastructure (SST v4, AWS ap-south-1)
```

See [ARCHITECTURE.md](./ARCHITECTURE.md) for the signaling flow and message types.

## Prerequisites

- Node.js 22 or newer. Lambdas run on `nodejs24.x` arm64.
- pnpm 12 (`corepack enable`).
- An AWS account, with credentials available locally. SST uses the standard AWS
  credential chain: `AWS_PROFILE`, `aws sso login`, or environment variables. The
  AWS CLI is optional but handy.
- A Cloudflare account, for TURN.

```sh
pnpm install
```

## Cloudflare TURN key and SST secrets

1. In the Cloudflare dashboard, go to **Realtime → TURN Server → Create**.
2. Copy the **Turn Token ID** and the **API Token** it shows. The token is shown once.
3. Store both as SST secrets. Do this for every stage you deploy:

   ```sh
   pnpm sst secret set CloudflareTurnKeyId   <turn-token-id>
   pnpm sst secret set CloudflareTurnApiToken <api-token>

   # and for production
   pnpm sst secret set CloudflareTurnKeyId   <turn-token-id> --stage prod
   pnpm sst secret set CloudflareTurnApiToken <api-token>  --stage prod
   ```

The token is used only inside the `GET /ice` Lambda and never reaches the browser.
If Cloudflare is unreachable, `/ice` returns STUN only with `relay: false`. The UI
then warns that some networks may not connect.

## Local development

```sh
pnpm dev        # = sst dev, deploys your personal stage and runs Vite locally
```

`sst dev` deploys the table, both APIs and live Lambda stubs to a stage named after
you. It then starts the Vite dev server on http://localhost:5173 with `VITE_WS_URL`
and `VITE_API_URL` injected. Lambda code changes reload live. Non-prod stages allow
CORS from `localhost:5173`.

Other commands:

```sh
pnpm test        # Vitest: core, functions (mocked DynamoDB + management API), web
pnpm typecheck
pnpm lint
pnpm format
pnpm sst remove  # tear down your personal stage
```

To test on a phone on your LAN, note that browsers only allow camera access on
`https://` or `localhost`. Use the deployed CloudFront URL, or a tunnel, instead.

## Deploying to prod

```sh
pnpm sst deploy --stage prod
```

The command prints the CloudFront URL (`web`), the WebSocket URL and the API URL.
The prod stage uses `removal: retain` and `protect: true`, so resources are not
deleted by accident.

**Custom domain (optional).** In `sst.config.ts`, uncomment the `domain:` line on the
`Web` StaticSite and set your hostname. With Route 53 DNS, SST creates the certificate
and records for you. For other DNS providers, see SST's custom domain docs.

## CI/CD (GitHub Actions)

`.github/workflows/ci.yml` runs on two events:

- **Pull requests:** install, typecheck, lint, format check, test.
- **Push to `main`:** the same checks, then `sst deploy --stage prod`.

AWS access uses GitHub OIDC, so no long-lived keys are stored. One-time setup:

1. **Create the OIDC provider.** In IAM, go to Identity providers → Add provider and
   choose OpenID Connect. Use:
   - Provider URL: `https://token.actions.githubusercontent.com`
   - Audience: `sts.amazonaws.com`

2. **Create a role**, for example `video-call-github-deploy`, with this trust policy.
   Replace `ACCOUNT_ID`, `OWNER` and `REPO`:

   ```json
   {
     "Version": "2012-10-17",
     "Statement": [
       {
         "Effect": "Allow",
         "Principal": {
           "Federated": "arn:aws:iam::ACCOUNT_ID:oidc-provider/token.actions.githubusercontent.com"
         },
         "Action": "sts:AssumeRoleWithWebIdentity",
         "Condition": {
           "StringEquals": {
             "token.actions.githubusercontent.com:aud": "sts.amazonaws.com",
             "token.actions.githubusercontent.com:sub": "repo:OWNER/REPO:environment:prod"
           }
         }
       }
     ]
   }
   ```

3. **Attach permissions** that let SST deploy. The simplest option is
   `AdministratorAccess`. For something tighter, follow SST's IAM credentials guide.

4. **Configure GitHub.** In the repo settings, create an environment named `prod`.
   Optionally add required reviewers. Then add a repository variable
   `AWS_DEPLOY_ROLE_ARN` set to the role ARN.

5. **Set the prod secrets once**, from your machine (see above). CI does not need the
   TURN token.

## Manual test checklist

Run these against a deployed stage. Camera access needs HTTPS.

1. **Two tabs in one browser.** Start a call in tab A, open the link in tab B, and join
   in both. Video and audio connect within a few seconds, and the timer starts at
   connect.
2. **Two devices on different networks**, for example a laptop on Wi-Fi and a desktop
   elsewhere.
3. **A phone on mobile data**, which exercises TURN. In `chrome://webrtc-internals`,
   the selected candidate pair should show `relay`.
4. **Deny permissions, then recover.** Block the camera when prompted. The help text
   appears. Re-enable it in browser settings and click **Try again**.
5. **A third person opens the link** and sees "This call already has two people."
6. **Refresh mid-call** on one side. The other side shows reconnecting or waiting,
   then the call re-establishes after the refreshed side clicks **Join call**.
7. **Calls over 15 minutes stay connected.** The heartbeat keeps the signaling socket
   alive. Also run a 30-minute call.
8. **Hang up from each side.** Both sides show "Call ended · mm:ss", and the camera
   light turns off.
9. **Check across browsers:** current Chrome, Safari (macOS and iOS), Firefox, and
   Android Chrome, in both portrait and landscape.
