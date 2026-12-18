# Cloudflare Workers of the script sandbox

The two Workers the owner deploys at Cloudflare for staff scripts (docs/design/part-19.md 2.4,
2.5, 4.1 and section 8). The platform's adapter is `packages/script-sandbox/src/cloudflare.ts`;
it uploads each script version as a user Worker into the dispatch namespace and sends each run,
signed, to the dispatch Worker.

- `dispatch.mjs`: answers `POST /run` only. It refuses before anything else when its secret is
  missing or short (500), then checks the body size (at most 1.1 MB, else 413) and the signature
  header `x-erp-dispatch` (`t=<unix seconds>,v1=<hex HMAC-SHA256 of "<t>.<body>">`, within 300
  seconds, else 401), then the run (400). Only then it looks up the user Worker with the run's CPU
  and call limits and the tenant's API host for the outbound Worker, and runs it with the run's
  wall-clock limit. The secret and the signature never reach the script.
- `outbound.mjs`: every `fetch` of a script passes here. Only an `https:` request to the run's
  own API host (no port, no user-info, no IP literal) goes on, with redirects not followed;
  anything else is answered 403. Outside systems are reached only through the platform's
  connections (`scriptApi.connector`).

Both run on Workers as they are: no build step, no imports. Their rules are tested in
`tools/script-sandbox/test/` (`pnpm test tools/script-sandbox`).

## Deploy

Needs Wrangler (`npx wrangler`, logged in with `npx wrangler login`) and the account id in place
of `<account id>` in both `wrangler.*.toml` files.

1. **Account and namespace.** Open a Cloudflare account, subscribe to Workers for Platforms, and
   create the dispatch namespace:

   ```sh
   npx wrangler dispatch-namespace create erp-scripts
   ```

   Confirm it under Workers for Platforms in the dashboard.

2. **The two Workers, the secret, Logs off.** Deploy the outbound Worker first (the dispatch
   Worker's binding names it), then the dispatch Worker:

   ```sh
   npx wrangler deploy --config tools/script-sandbox/cloudflare/wrangler.outbound.toml
   npx wrangler deploy --config tools/script-sandbox/cloudflare/wrangler.dispatch.toml
   ```

   Set the dispatch secret, at least 32 bytes (the Worker answers 500 to every request until it
   has one), and keep the same value for the platform's `SCRIPT_DISPATCH_SECRET`:

   ```sh
   openssl rand -base64 48   # the value
   npx wrangler secret put SCRIPT_DISPATCH_SECRET --config tools/script-sandbox/cloudflare/wrangler.dispatch.toml
   ```

   Workers Logs stay off (decision 018: the provider keeps no console output): both files set
   `[observability] enabled = false` and `logpush = false`, and the adapter uploads every script
   with the same settings. Check in the dashboard that Logs are off for both Workers and for the
   namespace's scripts; turn them off there if not.

   Confirm: `pnpm test:live scripts`.

3. **The API token and the variables.** Create an API token limited to "Workers Scripts: Edit" on
   this account (nothing else). Set on the client project, the admin project and the worker host:
   `SCRIPT_SANDBOX=cloudflare`, `CF_ACCOUNT_ID`, `CF_API_TOKEN` (that token),
   `CF_DISPATCH_NAMESPACE=erp-scripts`, `SCRIPT_DISPATCH_URL` (the dispatch Worker's address, for
   example `https://erp-scripts-dispatch.<your subdomain>.workers.dev`; the platform adds `/run`) and
   `SCRIPT_DISPATCH_SECRET` (the value of step 2).

The `compatibility_date` of both files equals `CLOUDFLARE_COMPATIBILITY_DATE` of
`packages/script-sandbox/src/cloudflare.ts`; change them together (a test checks it).
