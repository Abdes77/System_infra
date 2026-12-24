# TUI01: merge of main (f1fd90d20), 24 December 2026

Merge commit `1cc33ca42` (parents `d67d88710` and `f1fd90d20`), then one commit with a test (`0753bcb72`). The agent that did the merge pushed nothing; `git reflog` shows that something else in this clone pushed the branch up to `0753bcb72` at 10:08:36 UTC, while `pnpm verify` was still running and before any review. `ab.mjs` was not run; state, plan and steps are untouched.

## The ten conflicts

| File | Resolution |
| --- | --- |
| `packages/server/src/procedures/members.ts` | Only imports conflicted. Main's directory rules (`../scim/mapping.ts`) and our `registerShellEntries` both stay. Against main the file has only the import and the entry `members` more. |
| `packages/server/src/procedures/org.ts` | The same: main's imports and rules, plus our entries `organisation` and `groups`. No line of main is gone. |
| `packages/server/src/procedures/device.ts` | Main moved `checkIds`, `readablePolicy` and `byType` to `device/check.ts`; our side held the old copies only because they stood beside our entry. Old copies dropped, main's re-export and our entry `device` stay. |
| `apps/client/src/page-data.ts` | A locked module's page is decided first (nothing is read), then main's checks: no waiting without a connection, and not before another user's offline use has ended. |
| `apps/client/src/router.tsx` | Imports of both. Main's `read`, `takesCache` and lazy navigation page stay; our gate, module page and `screens/` stay. Our branch had already moved connections, design and staff access to `screens/`, so main's lines for them are not repeated. |
| `packages/runtime/src/index.ts` | Both exports. |
| `e2e/helpers.ts` | Both imports. |
| `docs/ARCHITECTURE.md` | Both sides; our section "The client draws the server's entries" stands after main's sections, at the end. |
| `docs/DECISIONS.md` | Main's lines first, unchanged; ours after them under a heading of their own, because they would have stood under chain C's heading. One new line for this merge. |
| `autobuild/kpi.json` | Main's readings. |

`pnpm-lock.yaml` is main's; `pnpm install` changed nothing. `.claude/agents/` is as on main. No frozen file had to be recorded.

## New pages or menu entries of main

None. Main hard-coded no new entry in the client's shell and added no route; its new server modules (API keys, webhooks, company sign-on, screens) have no page yet. Main's navigation settings page is a lazy chunk now and keeps its route.

## Files that differ from both sides

- Resolved by hand: the ten above except `kpi.json`.
- Changed by hand beyond the merge:
  - `apps/client/src/gate.ts:49`: `askAnew` reads `me` with `networkMode: 'always'` (see below).
  - `apps/client/test/page-data-settings.test.tsx` (see below).
  - `apps/client/test/shell-entries.test.tsx`: one new test (second commit).
- Merged by git without a conflict, both sides' changes in them: `apps/client/src/views/shell.tsx`, `views/billing/billing.tsx`; `packages/api-contract/src/index.ts`, `src/contract/index.ts`; `packages/blocks/src/blocks/tabs/Component.tsx`; `packages/config/src/index.ts`; `packages/i18n/locales/en.json`, `ar-XB.json`, `src/init.ts`, `test/i18n.test.ts`; `packages/server/src/procedures/connections.ts`, `index.ts`; `packages/server/test/billing-stage/matrix.test.ts`.

## Silent mismatches found

1. **A screen could wait without an end.** Main can start the app without a connection from a kept `me`; one without `shell` makes our gate ask `me.get`, and TanStack Query holds such a call back until the connection returns. It fails at once now and the page offers another try. The new test fails without the repair (time-out) and passes with it.
2. **`page-data-settings.test.tsx`, "keeps the previous page visible ..."** failed once: it expected the call of the staff access page after ten turns of the event loop, but that page is a chunk of its own on our branch. It now waits for the call (`vi.waitFor`, still exactly one), and main's hook that compiles the app beforehand compiles this chunk too. The other assertions are unchanged. Three runs alone passed, and the full run.
3. **The two `test:split` rows in `docs/BUILD_REPORT.md`** (lines 91 and 93) are main's own and the file is main's. `node tools/checks/report.mjs --extras` answers `report: ok` now.
4. No test asserting the old menu was found among main's changes.

## What the reviewer must look at

Permission and sign-in code, by file and line after the merge:

- `packages/server/src/procedures/members.ts:32-50` (imports, entry); main's rules at 123-133, 434 and 438.
- `packages/server/src/procedures/org.ts:27-63` (imports, entries); main's rules at 100, 138, 148, 157, 185 and 188.
- `packages/server/src/procedures/device.ts:17-34`; the check of stored rows is only in `packages/server/src/device/check.ts`, which is main's.
- `packages/server/src/procedures/me.ts:57-110`: `buildMe` with `shell`. Main did not change this file; its request path (`middleware/context.ts`, `middleware/rpc.ts`) did change.
- `apps/client/src/page-data.ts:87-100`: order of the locked check, `isAway` and `offlineEnding`.
- `apps/client/src/router.tsx:85-135` and `160-180`; `apps/client/src/gate.ts:45-54`.
- `apps/client/src/views/shell.tsx`: main's asking before a sign-out (`signOut({ before })`), `waiting` and the runtime's `key` beside our menu from `me.shell`.

To repeat the comparison: `git diff f1fd90d20 HEAD -- packages/server/src apps/client/src`.

## Commands

| Command | Result |
| --- | --- |
| `pnpm install`, `pnpm db:setup`, `pnpm db:migrate` | ok; 5 roles, 10 databases; migrations applied |
| `pnpm typecheck` | 47 of 47 tasks |
| `pnpm lint` | exit 0; the rule for promises nobody waits for finds nothing |
| `node tools/checks/run.mjs` | exit 0 |
| `node tools/checks/frozen.mjs --reviewed` | exit 0, 53 files. Before the merge commit existed it exited 1, because main's merges were not yet in the history. |
| `node tools/checks/report.mjs --extras` | `report: ok` |
| `pnpm test` of client, admin, runtime, ui, i18n, api-contract, blocks | first run exit 1: 2,668 passed, 1 failed (mismatch 2, repaired) |
| `pnpm test` of the server folders shell, procedures, billing-stage, members, org, scim, device, isolation (those that exist) | exit 0, 4,875 passed |
| `pnpm test:e2e` navigation, dialog-place, a11y/shell, members, org-units, connections; also e2e/device, assistant-files, a11y/connections | exit 0, 32 passed in 14.1 min |
| `pnpm bundle:report` | shell **332.32 kB** (limit 340); main f1fd90d20 built the same way on this machine: **318.81 kB** |
| `pnpm verify` | exit 0 in 3,130 s; 2,145 files, 84,218 tests passed, 62 skipped |

`pnpm verify`, the browser specs and the frozen check ran on the final code; this file came after them. The bundle was built from the merge commit; the commit after it changes a test only.

## Not verified

- The other browser specs, among them the staff app, the builder, `e2e/pwa` and `e2e/perf`.
- No KPI was measured again: `autobuild/kpi.json` holds main's readings, so its K6 (331.26 kB) is not this branch's shell, and K1 does not count `shell.module` yet.
- Offline use with our frame in a real browser: only component tests and the device specs cover it.
- The independent review of the permission code.
