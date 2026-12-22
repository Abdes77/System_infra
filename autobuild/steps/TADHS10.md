# TADHS10 · The manager sign-in tool

## Outcome

A staff member signs our company in at a platform on their own machine with one command, and the credential
goes straight to `advertisingManagers.setCredential`: nobody copies, sees or stores it.

## Read

- packages/server/src/connectors/oauth/flow.ts, dialects.ts, pkce.ts, state.ts; packages/server/src/connectors/types/index.ts
  (importable without secret box or store); packages/server/src/advertising/transport/platforms.ts
- packages/server-admin/src/auth/allow-list.ts lines 1 to 45 and src/testing.ts (the requests of a browser sign-in:
  `/email-otp/send-verification-otp`, `/sign-in/email-otp`, `/two-factor/verify-totp`, `/sign-out`; `cookiesOf`)
- packages/api-contract-admin/src/advertising/managers.ts; tools/staff/owner.mjs lines 1 to 75 (arguments);
  tools/settings/docs.mjs (`tsImport`)
- packages/egress/src/testing.ts (`startTestServer`); packages/server/test/connectors/ads-fake.ts, needles.ts;
  packages/db/test/ads-managers-lock.ts
- docs/research/advertising-sign-in.md: loopback redirects, "Differs from the spec"

## Owns

- tools/ads/manager-sign-in.mjs, tools/test/ads-manager-sign-in.test.ts (new)
- docs/DECISIONS.md: one line per choice, `- TADHS10: <choice and why>`, at the very end under `## Final build, track TADH`
  (add the heading if missing); older lines are not touched

## Do not change

- packages/** (this step only reads it).
- oauth-golden.json, oauth-golden.test.ts and body-limit.test.ts in packages/server/test/connectors/, and
  packages/egress/test/body-limit.test.ts (TADHS02): the specification of "nothing changed".

## The contract (autobuild/SPEC.md, word for word)

**Q41.412 The sign-in tool.** `node tools/ads/manager-sign-in.mjs <platform> --external-id <id>
[--billing-id <id>] --admin <https URL>`. It runs on the staff member's own machine. It signs the
staff member in to the admin API as a browser does (e-mail code, then authenticator code), keeps
that session in memory, and signs out at the end. It prints the vendor's address, waits on
`http://127.0.0.1:<port>/callback` for one callback with the right `state`, exchanges the code
with the app's id and secret from the machine's environment, and calls
`advertisingManagers.setCredential`. It prints "stored" and nothing of the credential. It writes
no file and never takes a credential as an argument (arguments show in the process list).
`--paste` reads the redirected address, or for Meta's system user the token, from a prompt without
echo, for vendors that refuse a loopback address. It reads `dialects.ts` and the connector
definitions, so nothing is written twice. `--dry-run` prints the steps. Tests run it against the
fake vendor and the admin test app; this track never runs it against a vendor.

Settled here:

- Plain `node` cannot load the connector definitions (they reach TypeScript that needs a compiler), so the tool
  loads them with `tsImport` of `tsx/esm/api`, as `tools/settings/docs.mjs` does.
- `main(argv, deps)` is exported; `deps` holds `fetch`, the prompt, the output, the clock, the environment and
  the opener of the loopback server, so tests run it whole. Defaults: `fetch` to exactly two hosts, the
  connector's token host and the `--admin` host, `redirect: 'error'`; `--admin` must be `https`.
- The token request is built by `tokenRequest` and read by `readTokenAnswer`; placeholders are filled in here.
  Google, Microsoft and LinkedIn need a refresh token in the answer: without one the tool says so and stores
  nothing. Meta and TikTok give the token without an end.
- The loopback server listens on 127.0.0.1 only, takes one `GET /callback`, compares the state in constant time,
  answers a page without any value, closes after the first right state or 10 minutes; a wrong state is
  answered 400 and does not end the wait.
- `--paste` for an address checks its state too. A prompt without echo needs a terminal; without one the tool
  ends with an error. A credential given as an argument (any unknown argument) ends it and is not repeated.
- `--dry-run` prints the steps, the scopes and the redirect address, needs no variable, opens nothing, calls nothing.
- Sign-out runs also after an error. Errors print a code, never a body of either side.

Tests: a whole run per platform against the fake vendor and the admin test app (`staffApp`, a staff user with an
authenticator); wrong state, two callbacks, a vendor error, a staff member without `advertising.money`; the
process list and all output, all files under a temporary home searched for marked values (`needles.ts`).

## Verify on this machine

`pg_ctlcluster 16 main start` first. The gate does not run `pnpm verify` (about 20 minutes on these 4
CPUs, over its 1,000 s limit; `autobuild/CHAIN_C.md`, difference 8). **You run it once, in full, when your
work is complete**, as a background command with a timeout of 3,600,000 ms:
`mkdir -p .tmp; pnpm verify > .tmp/verify-TADHS10.log 2>&1; echo "exit $?" >> .tmp/verify-TADHS10.log`.
Wait with foreground commands under ten minutes until the log's last line starts with `exit`. Only when it
is `exit 0`, write the line `Verify: exit 0` (alone on its line) into your report; the gate reads both.
A failing test this step can have caused is repaired in the code. One in a file this step cannot
touch, which passes when run alone, is named in the report and the full run is repeated.
Known cause: `packages/server/test/limits/import-start.test.ts` fails on a fresh `erp_test` (the plan row
`records.csv` is missing). After a rebuild run `pnpm test tools/seed/platform.test.ts` once before any other test; when that file fails
for this reason, seed and repeat the run. No limit raised, no test loosened, no skip, no retry. Leave no
process of yours running.

**For the reviewer** (independent review: you must not have seen the work; this review was owed to Fable and runs on Opus at high). Read the step's diff against this brief. If you changed something, run
every command of "Done when" and `pnpm test` for the packages you touched, and write
`Verify: not run, <the commands you ran>` into `autobuild/reports/TADHS10.review.md`. **If you changed
`packages/egress`, `packages/db` or `packages/config`**, or `.tmp/verify-TADHS10.log` does not end with
`exit 0` (a replaced machine), run the full `pnpm verify` as above into the same log and write
`Verify: exit 0`. If you changed nothing: `Verify: not run, nothing changed`. The golden JSON never changes.
List each changed file under `packages/*/test/contract/` or `docs/contracts/` by full path.

## Done when

- `pnpm test tools/test/ads-manager-sign-in.test.ts packages/server/test/connectors/oauth-golden.test.ts` passes
- `node tools/ads/manager-sign-in.mjs google --external-id 1234567890 --admin https://admin.example.test --dry-run` exits 0
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; `Verify: exit 0` in the report

## Out of scope

- Any run against a vendor (`autobuild/CHAIN_E.md`, difference 7); the owner's lines (TADHS18).
