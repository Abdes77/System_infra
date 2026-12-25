STATUS: DONE

# TADHS05: five connectors, seven keys, the variables

## What was built

- Connectors `google_ads`, `meta_ads`, `microsoft_ads`, `tiktok_ads`, `linkedin_ads`
  (`packages/server/src/connectors/types/*-ads.ts`): features `advertising.<platform>`, no operation,
  `clientAuth: 'body'`, hosts in the spec's order, LinkedIn's scopes from "Differs from the spec".
- Feature keys `advertising.core`, `.google`, `.meta`, `.microsoft`, `.tiktok`, `.linkedin`, `.managed`;
  no plan holds one.
- Fourteen variables in `.env.example`, each empty with one sentence.
- `packages/server/src/advertising/transport/wire-types.ts` (lines 1 to 86 of the contract file) and
  `platforms.ts` (`ADS_PLATFORMS`, frozen; `platformAvailable`).
- Texts in `packages/i18n/locales/en.json` and `ar-XB.json` (added lines only).

## Done when

1. `pnpm test packages/server/test/connectors packages/server/test/advertising/transport packages/server-admin/test/connector-types packages/config`
   (run with `packages/api-contract` added): `Test Files 71 passed (71)`, `Tests 1976 passed (1976)`.
2. `node tools/verify.mjs --only typecheck`: exit 0. `--only lint`: exit 0. `--only check`: exit 0
   (`env-example` and `feature-keys` are in the `check ok:` list).
3. Full `pnpm verify` after the last change, into `.tmp/verify-TADHS05.log`: typecheck, lint, check and
   test ok; `Test Files 1390 passed | 26 skipped (1416)`, `Tests 50817 passed | 46 skipped (50863)`;
   last line `exit 0`.

Verify: exit 0

The tests of the brief: `connectors/ads-connectors.test.ts` (per connector the whole row, a sign-in
through both hops with address, query, token request, stored state and host order; each missing
variable; `connections.types` with `enabled: false`; the seven keys in no plan; `callConnector` finds no
operation), `advertising/transport/platforms.test.ts`, `advertising/transport/wire-types.test.ts`.

## Changed tests, and why (builder rule 4)

- `connectors/registry.test.ts`: the three lists of registered keys get the five new keys at the end,
  because the registry now holds them. "The built-in connectors have no oauth" is no longer true of every
  connector: it keeps the same assertions for `http`, `slack` and `calendly`, named by key, and a new test
  holds for each new one that it has `oauth`, is unusable without `connectors.oauth`, and has no
  operation, test or secret. The five files join the scan for secret, store and adapter imports.
- `packages/api-contract/test/contract.test.ts`: the exact list of feature keys and its title get the seven.
- `server-admin/test/connector-types`: added assertions for the five; nothing removed.
- `connectors/ads-fake.ts`: the stand-in definitions are gone, `adsConnector` answers the registered
  connectors; the spec's table now stands in `ads-connectors.test.ts`.
- `packages/server/src/testing.ts` and `test/billing/support.ts`: test plans leave `advertising.*` off.

## Reuse (rule 14)

No search: the step is definitions on the platform's own connector and OAuth code (research document,
"Reuse"). Nothing copied, no new dependency.

## For the review

- I did not open any vendor page: this machine reaches none. Addresses, hosts and scopes are those of the
  spec and `docs/research/advertising-sign-in.md`. The page comparison is the reviewer's.
- No file under `packages/*/test/contract/` or `docs/contracts/` changed. `packages/config` changed
  (`features.ts`).
- `autobuild/state.json` was already modified when the step started; I did not touch it.

## For `autobuild/UI_DEFERRED.md`

- Track TADH, step TADHS05: where a Microsoft Advertising connection is added and signed in, the
  connections screen must show the text `connectors:microsoft_ads.secondFactor` (Microsoft asks for a
  second sign-in factor). Procedures: `connections.types`, `connections.create`, `connections.oauth.start`.

Deviations:

- "Each missing variable gives `oauth_not_configured` at the start": not for
  `ADS_MICROSOFT_DEVELOPER_TOKEN`. The sign-in does not use it, and making it block the sign-in would have
  needed a change to the flow outside this step. `platformAvailable('microsoft')` names it, and a test
  holds both facts (`docs/DECISIONS.md`).
- `apps/admin/src/routes/connectors.tsx` is outside "Owns". The long host names of the new connectors made
  the table of the existing Connectors page scroll sideways, and the accessibility scan of
  `e2e/admin/connectors.spec.ts` failed (`scrollable-region-focusable`). The hosts and operations cells now
  wrap; no new element. `pnpm test:e2e e2e/admin/connectors.spec.ts`: 1 passed; `e2e/connections.spec.ts`
  passed too. The browser suites were otherwise not run.

Skipped:

- No new live check. TikTok's authorize address and Meta's token request by POST stay unconfirmed, as
  `docs/HUMAN_TODO.md` 41-TADH-1 and 41-TADH-2 already say.
