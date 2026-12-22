# TADFS03c · Fixtures: campaign, ad set, ad, media

## Outcome

Each operation below has fixtures written from the research document before any code exists. They are the
specification of the build steps, so every expected value is worked out by hand.
Operations: createCampaign, createAdGroup, createAd, uploadImage, uploadVideo.

## Read

- autobuild/steps/TADF-common.md (all of it)
- `node autobuild/steps/tadf-checks.mjs show` with the operations above, "Error codes", Tables, "Open points", and requirements 707, 709, 716 to 720, 723
- packages/ads-wire-meta/src/wire.ts (the types of these operations), test/conformance/{run,context}.ts

## Owns

- test/fixtures/<the operations above>/**
- test/conformance/open.json: these names leave `fixtures` (they stay in `code`)
- test/conformance.test.ts, test/conformance/{run,context}.ts: only to repair a mistake in the runner; the report says which

## Do not change

- `src/wire.ts`, `autobuild/steps/tadf-checks.mjs`, every other package

## Rules

- One `build`, `answer` and `error` at least for each operation, and these files under exactly these names:
  - createCampaign `build-leads`, `build-calls`, `build-sales`, `build-visits`, `build-category`, `error-no-id`;
  - createAdGroup `build-leads`, `build-calls`, `build-sales`, `build-visits`, `error-rate-transient` (code 17 with
    `is_transient` true: class `rate`), `error-no-id`;
  - createAd `build-image`, `build-video`, `build-lead-form`, `build-phone`, `error-policy`, `error-no-id`;
  - uploadImage `error-no-hash`; uploadVideo `error-no-id`.
- The request: `https://graph.facebook.com/v27.0/...`, header `authorization` `Bearer
  {{secret:oauthAccessToken}}`, query part `appsecret_proof={{secret:appSecretProof}}` never percent-encoded, both
  secrets named; a JSON body with header `content-type` `application/json`.
- `error` holds the whole `WireError` by points 2 to 5 of the common file's section 2.
- `confirmed` is true only when the page itself shows the shape; `note` says what does not stand there. An answer
  made up to test us (no `success`, no id) is `confirmed` false with that note.

## Done when

- `node autobuild/steps/tadf-checks.mjs fixtures ads` passes
- `pnpm test packages/ads-wire-meta` and `node tools/verify.mjs --only lint` pass
- the report has the line `Not confirmed:` naming every fixture with `confirmed: false`

## Out of scope

- Code of any operation. Inputs that throw are unit tests of the build steps. No full `pnpm verify`: only JSON is added.

## For the reviewer

- Work out goal, objective, optimisation, destination and bid of every `build` file again from the spec and the research, without the builder's reasoning.
- Open Meta's page for the bid and budget fields, for special categories and for every creative switch; elsewhere only where the research is unsure.
