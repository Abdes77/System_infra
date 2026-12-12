# Spec of track TWEM: chat widget client (logic only)

Part 37 (owner, 10 December 2026, "recycle as much as possible…"). Design:
`docs/design/part-37.md` (M1, M8); port list and overlaps: `autobuild/designs/modules-cs.md`. Step
ids `TWEMS01` to `TWEMS06`. No migration. Branch `claude/final-build-twem`. Suggested priority 4.

Needs: TINB2 (the widget routes `POST /api/inbox/widget/session`, `POST` and `GET
/api/inbox/widget/messages`). Not merged today. Port source (rule 15): the logic of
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
- **Q37.151 Bundle.** `pnpm build:widget` (esbuild, MIT, development dependency) writes one
  minified script exposing `window.VanyreWidget.createClient`; size at most 15 KiB gzipped; a test
  checks the bundle builds and exposes only that name. No route serves it yet (with the UI).
- **Q37.152 Proof.** Unit tests against a fake server implementing TINB2's three routes: start,
  send, receive, token reuse, expiry, `429` backoff, origin-scoped storage.
- **Q37.153 No screen, no browser test; ported, recorded.**

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| KW1 client | every case of Q37.152 passes | `pnpm test packages/inbox-widget-client` |
| KW2 bundle | builds; at most 15 KiB gzipped | `pnpm build:widget` and its test |
| Browser suite | 0 new tests | `git diff --stat origin/main -- e2e` empty |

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
| TWEM | TWEMS04 | The widget on the customer's website: bubble, panel, messages, input, upload, greeting, built on `@erp/inbox-widget-client` | widget routes of TINB2 |

## Step outline

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TWEMS01 | Package and client | build | `packages/inbox-widget-client`; the client logic ported; checks updated. Proven by `pnpm check` | opus, medium | opus, medium | Q37.150 |
| TWEMS02 | Tests against a fake server | build | KW1 cases. Proven by `pnpm test packages/inbox-widget-client` | opus, medium | opus, medium | Q37.152 |
| TWEMS03 | Bundle | build | `pnpm build:widget`, the bundle test (KW2); esbuild pinned. Proven by the test, `pnpm check:licences` | sonnet, high | opus, medium | Q37.151 |
| TWEMS04 | Review, screens recorded | review | An agent on `opus` at `high` that saw none of the work: token storage, nothing in global scope but the one name, no data to other origins; UI_DEFERRED row. Proven by `node tools/checks/findings.mjs --closed TWEMS04` | opus, high | — | Q37.150 |
| TWEMS05 | Acceptance | accept | `pnpm accept:run --only verify,test:e2e,check:selftest --strict`; KW1, KW2; `e2e` untouched | opus, medium | opus, medium | all |
| TWEMS06 | Documents | docs | `docs/HOWTO.md` ("Use the widget client"), `docs/BUILD_REPORT.md`, `THIRD_PARTY.md`. Proven by `pnpm verify` | sonnet, medium | opus, medium | Q37.153 |

Order: as listed.
