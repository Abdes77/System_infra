# Spec of track TWEM: chat widget client (logic only)

Part 37 (owner, 10 December 2026, "recycle as much as possible…"). Design:
`docs/design/part-37.md` (M1, M8); port list and overlaps: `autobuild/designs/modules-cs.md`. Step
ids `TWEMS01` to `TWEMS08`. No migration. Branch `claude/final-build-twem`. Suggested priority 4.

Needs: TINB2 (the widget routes `POST /api/inbox/widget/session`, `POST` and `GET
/api/inbox/widget/messages`). Not merged when the track was planned: TWEMS01 to TWEMS04 are built
before it is (against `autobuild/archive/TWEM/steps/TWEM-wire.md`), TWEMS05 to TWEMS08 after `main` with TINB2 was
merged here. Port source (rule 15): the logic of
`packages/widget-embed/src/browser/main.ts` (session, send, poll, storage), `bundler/{bundle,
write}.ts`, `bundle.test.ts`, commit `5e75fe36b576617e6b0c1c77781239d5c18196c1`. Not ported:
`realtime.ts` (Supabase Realtime; the platform has no such channel), the DOM and `styles.ts`
(deferred to the mockups).

## Requirements

- **Q37.150 Package `@erp/inbox-widget-client`.** Browser-safe, no framework, no DOM:
  `createWidgetClient({ baseUrl, key, storage, fetch, clock })` with `start({ name?, email?,
  phone? })`, `send(text)`, `onMessages(listener)`, `stop()`; the token kept in the given storage
  under a key per widget key and origin; polling every 3 seconds while visible and 30 seconds
  hidden, backoff on errors and `429`, stops on `401` and starts a new session once.
  Completed by the plan review (22 December 2026): also `retry(id)`, `discard(id)` and
  `setVisible(visible)`; `start` answers `{ greeting, resumed, profileTaken }`; the listener gets the
  whole ordered list and a status; a message whose answer was lost is never sent again by itself.
  TINB2's `401` cannot be read by a script on another site: how the client keeps this requirement all
  the same is D1 to D12 of `TWEMS01`, recorded in `docs/DECISIONS.md`.
- **Q37.151 Bundle.** `pnpm build:widget` (esbuild, MIT, development dependency) writes one
  minified script exposing `window.VanyreWidget.createClient`; size at most 15 KiB gzipped; a test
  checks the bundle builds and exposes only that name. No route serves it yet (with the UI).
- **Q37.152 Proof.** Unit tests against a fake server implementing TINB2's three routes: start,
  send, receive, token reuse, expiry, `429` backoff, origin-scoped storage. The same contract cases run
  against TINB2's real routes in the server's own suite, so that a change there turns a test red.
- **Q37.153 No screen, no browser test; ported, recorded.**

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| KW1 client | every case of Q37.152 passes, on the fake and on the real routes | `pnpm test packages/inbox-widget-client packages/server/test/inbox/widget/client-contract.test.ts` |
| KW2 bundle | builds; at most 15 KiB gzipped | `pnpm build:widget` and its test |
| Browser suite | 0 new tests | `node autobuild/archive/TWEM/steps/twem-checks.mjs code TWEMS07` (no change under `e2e` by this track, compared with TINB2 or `main`, whichever is later) |
| Whole suite | exit 0 | the full `pnpm verify` in TWEMS07 and at closing; `pnpm test:e2e` once, at closing, before the pull request (`autobuild/CHAIN.md` step 6 c) |

## What changes for people using the app

Nothing until the widget's look is built from the owner's mockups.

## Frozen clauses changed

None.

## Out of scope

The bubble, the message list, the input, the styles and the embed snippet's page (UI_DEFERRED);
push updates.

## Decisions taken by default

- The global name is `VanyreWidget`; it changes with the product's name if the owner decides so.

## Screens for later

| Track | Step | What the screen must do | API procedures |
| --- | --- | --- | --- |
| TWEM | the screen's own step | The widget on the customer's website: bubble, panel, start form (before `start`), messages with retry and discard of a failed one, input, upload (`uploadStart` and `fileId` are still missing in the client), greeting, built on `@erp/inbox-widget-client`; the route that serves the script. First check of that step, because no real browser ran in TWEM: the built script on a second origin in a real browser (start, send, reply, expired token, `429`) | widget routes of TINB2 |

## Step outline

As planned and reviewed on 22 December 2026 (`autobuild/plan.json`, `autobuild/PLAN_REVIEW.md`). Group A is built before
TINB2 is in `main`, group B after it.

| Step | Group | Title | Kind | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TWEMS01 | A | Package, input rules, token storage and transport | build | sonnet, medium | opus, high | Q37.150 |
| TWEMS02 | A | Fake server and the contract as runnable cases | test | sonnet, medium | opus, high | Q37.152 |
| TWEMS03 | A | The client: session, sending, polling, recovery (KW1) | build | opus, high | opus, high | Q37.150, Q37.152, Q37.153 |
| TWEMS04 | A | The script: `pnpm build:widget` (KW2); closes group A | integrate | sonnet, medium | opus, high | Q37.151, Q37.153 |
| TWEMS05 | B | Proof against TINB2's real routes | integrate | opus, high | opus, high | Q37.152 |
| TWEMS06 | B | Independent review of the client on a stranger's website | harden | opus, high | opus, high | Q37.150, Q37.151 |
| TWEMS07 | B | Acceptance: the full `pnpm verify`, `pnpm accept:run --only check:selftest --strict`, `frozen.mjs --reviewed`, `e2e-gate.mjs --reviewed`, KW1, KW2; `test:e2e` recorded as owed at closing | accept | sonnet, medium | — | all |
| TWEMS08 | B | Documents, screens recorded | docs | sonnet, medium | opus, high | Q37.153 |

Order: as listed.
