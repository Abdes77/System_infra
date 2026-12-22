# TADFS03b · Fixtures: reading

## Outcome

Each operation below has fixtures written from the research document before any code exists. They are the
specification of the build steps, so every expected value is worked out by hand.
Operations: listAccounts, getAccount, listIdentities, listObjects, getObject, findByMarker, findTargets, readFigures, videoState, listLeadForms, listLeads, getLead, listConversions, findAccounts, identityState.

## Read

- autobuild/steps/TADF-common.md (all of it)
- `node autobuild/steps/tadf-checks.mjs show` with the operations above, "Error codes", and requirements 707 709 711 to 715, 725, 727
- packages/ads-wire-meta/src/wire.ts (the types of these operations), test/conformance/{run,context}.ts

## Owns

- test/fixtures/<the operations above>/**
- test/conformance/open.json: these names leave `fixtures` (they stay in `code`)
- test/conformance.test.ts, test/conformance/{run,context}.ts: only to repair a mistake in the runner; the report says which

## Do not change

- `src/wire.ts`, `autobuild/steps/tadf-checks.mjs`, every other package

## Rules

- One `build`, `answer` and `error` at least for each operation, and these files under exactly these names:
  - listAccounts `answer-next`, `answer-last` (without `paging.next` the cursor is null); getAccount
    `answer-cap-none` (`"0"`), `answer-cap-set`;
  - listObjects `build-campaign`, `build-ad-group`, `build-ad`, `build-parent`, `answer-campaign`,
    `answer-ad-group`, `answer-ad`, `answer-no-budget` (`"0"` and absent give null), `answer-campaign-end`
    (`stop_time`);
  - getObject `answer-bare-id` (a 17-digit id sent as a bare number, by `bodyText`), `error-absent` (803, `value`
    null), `error-100-33` (an error); getLead `error-absent`, `error-100-33`; findByMarker `answer-empty-page`;
  - findTargets `answer-other-type` (a `subcity` in the list is left out; the key of a zip already holds the country:
    `US:94304`); videoState `answer-expired` (`failed`); listLeadForms `answer-no-status` (absent or unknown is not active);
  - readFigures `build-account` (no status filter), `build-campaign` (filter), `answer-usd`, `answer-jpy`,
    `error-missing-day`, `error-too-much`;
  - identityState `answer-granted`, `answer-pending`, `answer-none` (one list absent, one empty),
    `error-truncated`, `error-unreadable` (a pending entry whose Page cannot be told is `unknown`).
- The request: `https://graph.facebook.com/v27.0/...`, header `authorization` `Bearer
  {{secret:oauthAccessToken}}`, query part `appsecret_proof={{secret:appSecretProof}}` never percent-encoded, both
  secrets named; a JSON body with header `content-type` `application/json`. `headers` holds all of them, names in lower case.
- `error` holds the whole `WireError` by points 2 to 5 of the common file's section 2.
- `confirmed` is true only when the page itself shows the shape; `note` says what does not stand there. An answer
  made up to test us (no `success`, no id) is `confirmed` false with that note.
- `creative.link_url` is never asked for: it is not the destination. The filters of findByMarker and readFigures never
  hold `DELETED`.
- The purchase value is the action `omni_purchase` and the leads the action `lead`: one action each, never a sum.
- `confirmed` is false for every file of identityState, for readFigures at level campaign and ad set (the filter's name)
  and for listLeadForms (`status`).

## Done when

- `node autobuild/steps/tadf-checks.mjs fixtures reads` passes
- `pnpm test packages/ads-wire-meta` and `node tools/verify.mjs --only lint` pass
- the report has the line `Not confirmed:` naming every fixture with `confirmed: false`

## Out of scope

- Code of any operation. Inputs that throw are unit tests of the build steps. No full `pnpm verify`: only JSON is added.

## For the reviewer

- Compare each file with the reviewed research document; open a page only where the research marks a point as unconfirmed, different or open, or where money is read.
- Work out every expected value of figures, caps and budgets again from the spec and the common file.
