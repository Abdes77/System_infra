STATUS: DONE

# TAS8: second closing merge (main 8976146039, chain F's bundle 2, main 67c333883b)

Everything the brief asks to run is green. Two things are open: the reading of `test:e2e` in `docs/acceptance/suites.json`, so `node tools/accept/run.mjs --floor` fails (see "Not run"), and finding L4, which stays by order.

| Merge | State |
| --- | --- |
| 1. main `8976146039` | committed `87cad1da93` |
| 2a. chain F's bundle 2, `0322dd3d4e` | committed `b182a64cf9` |
| 2b. its moved head, `d62abd3e16` (with bundle 3 and part 60's documents) | committed `a360d0f686` |
| 3. main `67c333883b` (13 files), and the repair of review point L1 | **staged, not committed** |

Nothing was pushed.

## Merge 1: main 8976146039

### Conflicts (20)

| File | Settled |
| --- | --- |
| `autobuild/UI_DEFERRED.md`, `docs/RUNBOOK.md`, `docs/ARCHITECTURE.md`, `docs/DECISIONS.md`, `docs/KPI_LOG.md`, `docs/BUILD_REPORT.md` | both sides, main's first; the Security line made again with `findings.mjs --report --write` |
| `autobuild/kpi.json` | main's readings; KTAS8F, KAS2, KAS1 of the track kept |
| `docs/acceptance/suites.json` | the newest reading of each suite |
| `docs/security/findings.json`, `findings.lock.json` | both; 118 unique ids |
| `packages/api-contract-admin/test/contract.test.ts` | main's title and `assistantSwitch` |
| `packages/db/src/platform-api.ts` | main's `withinLimit`, `pingDb`, `rows(text, params, limitMs)`; the track's `readWithin` removed, `assistant_mode()` uses main's limit (4 s) |
| `packages/db/src/schema/tenant.ts`, `src/tenant-tables.ts`, `test/tenant-rows.ts`, `test/tenant-tables.test.ts` | both sides' tables; counts 71 and 66 |
| `packages/server/src/testing.ts`, `test/billing/support.ts` | the exclusion of `assistant.` keys and `payments.tenant` |
| `packages/server/src/middleware/rpc.ts` | the track's version, which calls the gate |
| `tools/contract-frozen.json` | made again, nothing to record |

Without a conflict in git, but broken: both `en.json` had two top-level `assistant` blocks (main's voice, the track's). They are one block; `ar-XB.json` was made again.

### The gate

main's new rule (`billedBeyond` handed to `quotaRefusal`, `billing/beyond.ts`) stands in `packages/server/src/middleware/gate.ts`, so it holds for the request path and the assistant. `route-limiter.ts`, `private-paths.ts` and `app.ts` equal main's. New test: `packages/server/test/assistant/beyond.test.ts` (the quota rule through the assistant's door).

A conflict of meaning: main's setting `ai.sends` decides what of the knowledge base may go to an AI, and an answer to the assistant goes to one. `runAction` now sets `RequestContext.toModel`, and `procedures/knowledge.ts` reads it: at `off` lists and the profile are `FORBIDDEN` and a search finds nothing; at `public` internal facts are left out. Over HTTP nothing changes. Test: `packages/server/test/assistant/knowledge.test.ts`.

### Rows, new or changed

| Procedure | Class | Options | Reason |
| --- | --- | --- | --- |
| `knowledge.profile.get` | read | grounds none | only reads the stored profile |
| `knowledge.profile.update` | always | repeat safe, id `fields.logoId` is a picture | the AI tells customers this; an old version is refused |
| `payments.account.get` | read | grounds none | stored state; Stripe is not asked, no account id in it |
| `payments.account.connect` | never | | answers a link into the Stripe account that works by itself |
| `payments.account.disconnect` | always | repeat once | names no account; a second call could close one connected since |
| `payments.refund` | never | | money given back cannot be fetched; no card can name payment and payer |
| `shell.module` | never | | asks the payment provider for prices |
| `voice.transcribe`, `voice.speak` | never | | the assistant itself (D4), and each call costs money |
| `voice.recordingList`, `voice.recordingRemove` | never | page `/settings/voice` | the assistant itself |
| `knowledge.items.create`, `.update` | always, as before | `about` changed | the line now says that `audience` can be internal |

A picture has no name, so a card with one is hidden. Rows read again because main changed the handler, and kept: `settings.module.*`, `builder.draftApply`, `builder.rollback`, `limits.status`, `billing.status`, `records.importStatus`, `audit.list`, `me.get`, `connections`, `design`, `device`, `money`, `org`, `domains`, `email`, `members`, `schedule`, `importSchedules`.

New routes `POST /api/hooks/payments` and `/api/pay/:token` have no procedure; a pay token never reaches a model. The new jobs read no saved records, so there is no new reaction; the check counts 14 files.

### Sign-in, permissions, tenant isolation

`auth` and `permissions` equal main's. The join itself moved the place of the quota rule and added `toModel`, which only leaves out more.

## Merge 2a: chain F's bundle 2 (0322dd3d4e)

### Conflicts (9)

| File | Settled |
| --- | --- |
| `autobuild/FINDINGS.md`, `docs/BUILD_REPORT.md`, `docs/DECISIONS.md` | both sides |
| `docs/THREAT_MODEL.md` | both; the two rows CF-8 (T01AS23) that merge 1 had left are one row with the functions of all three sides |
| `docs/contracts/tenancy.md` (frozen, §1.7) | both sides' words; byte for byte what `d62abd3e16` has too |
| `packages/server/src/middleware/context.ts` | `toModel` and `freshAccess` |
| `packages/server/src/middleware/procedure-errors.ts` | `busyRefusal` asks F's `busySeconds` |
| `packages/server/src/middleware/rpc.ts` | the gate; `freshAccess` is made in its access callback |
| `tools/contract-frozen.json` | made again |

`docs/contracts/permissions.md` joined by itself and has a merge line.

### The gate, hidden fields, cards, reactions

- `runAction` hands `freshAccess` on with `toModel`, so a long write that reads its access again still knows its answer goes to a model.
- A field whose default reads a hidden field is hidden in the assistant's answers and cards, and a confirmed `builder.publish` is refused as over HTTP: `packages/server/test/assistant/hidden-rules.test.ts`.
- The access reaction covers link rules with `action: 'update'`: a case in `packages/server/test/assistant/reactions.test.ts`.
- main's four payment jobs name `account: 'records'`, as F's new check asks (comment words of `d62abd3e16` since merge 2b).

### Rows, new

| Procedure | Class | Reason |
| --- | --- | --- |
| `portalUsers.resetSignIn` | never | gives back the codes of an hour, so it lifts the limit on guessing; stricter than its neighbours, which are `always` |
| `signin.policyLoosen` | never | a sign-in rule |

318 procedures have a row. Kept after reading the changed handlers: `builder.publish`, `builder.rollback`, `records.uniqueStatus`, `records.uniqueRecheck`, `records.importCsv`, `records.importStart`, `formulas`, `comments`, `files`, `portalUsers`, `signin` (all `never`), `webhooks`, `workflows`, `money`, `ai`, `aiBuilder`. No new reader of record events.

### Sign-in, permissions, tenant isolation

What changed is chain F's own: saved sign-in rules and the network list hold without feature keys, the publish check, the `via` action, defaults that read hidden fields. The join itself changed only `freshAccess` through the gate, `toModel` on it, and `busyRefusal` through `busySeconds`.

## Merge 2b: d62abd3e16

### Conflicts (8)

| File | Settled |
| --- | --- |
| `autobuild/FINDINGS.md`, `docs/ARCHITECTURE.md`, `docs/BUILD_REPORT.md`, `docs/DECISIONS.md`, `docs/KPI_LOG.md` | both sides |
| `autobuild/kpi.json` | theirs, and the track's three keys |
| `docs/acceptance/suites.json` | newest per suite: `kpi:k2`, `kpi:k6`, `frozen:reviewed`, `e2e-gate:reviewed` theirs; `test:e2e`, `check:selftest`, `kpi:k1`, `kpi:k4`, `kpi:k1:selftest` the track's |
| `packages/server/src/tenant-payments/jobs.ts` | theirs (a comment) |

The two record lines this track had written for `docs/contracts/tenancy.md` were dropped, because theirs name the same hashes and an existing review. **No record names `TAS8closing2.review.md` any more**; `frozen.mjs --reviewed` passes without it.

### Rows

None new or changed. Checked in the diff: bundle 3 changes no contract, procedure, route, middleware, sign-in or permission file, and reads no record events. The monday.com and Notion connectors take their token through `connections.create` and `.update`, which are `never`.

### By hand

- `packages/server-admin/src/lifecycle/export-columns.ts`: the export a customer gets names `tenant.assistant_settings` (user id and two switches). Chain F's rule asks for a decision on every table.
- `packages/server/test/export/export-secrets.test.ts`: red on `d62abd3e16` as merged, because its list lacked `payments.session_url`, which their own code leaves out. main `67c333883b` has the same repair, and its words stand now.
- `packages/i18n/test/i18n.test.ts`: named `assistant` twice, left from merge 1; the second is gone.

## Merge 3: main 67c333883b (staged)

Two conflicts: `docs/DECISIONS.md` (both sides, main's line first) and `packages/server/test/export/export-secrets.test.ts` (main's file). No procedure, route or rule changed; nothing in sign-in, permissions or isolation.

### Review point L1, repaired here

The cards of `settings.module.set` and `settings.module.reset` show the module, the setting by its label, the value now (`old`) and the value after. A reset shows the value that then applies: the preset's, else the default. Example: "What the AI may be sent", "Off", then "Facts for everyone".

- Code: `packages/server/src/assistant/setting-rows.ts` (new), `names.ts`, `rules/settings.ts`, `rules/types.ts`. The classes of both rows did not change (`always`, repeat safe); they have a `card` now.
- Rights: the values come from `settings.module.get` behind the gate. The card is hidden for whoever may not read it, for a setting only staff decide, and for a value the setting does not take. Before, such a card was shown.
- A stored value that is not valid is "not known", never the default: `ai.sends` counts as `off` then.
- The sentence said aloud holds the value after, not the value now, as for every other card.
- Texts: the labels stand a second time in the server's catalog, since the server may not import `@erp/i18n`; both `en.json` and `ar-XB.json` have them, the languages there are. A test fails when a setting's words are missing or differ from its screen. One line in `docs/HOWTO.md`.
- Test: `packages/server/test/assistant/setting-card.test.ts`, 9 cases, all red before the code. Their expectations were then corrected in three places that were mistakes of the test (a role name, the feature key not granted, "To be done" for "To be saved").

L4 (`routes/payments-pay.ts` judges "busy" itself) is one line in `autobuild/FINDINGS.md`; the code is untouched.

## Commands

**Tree of merge 1**, before its commit: typecheck, lint, check 0; a narrow set of 7 files, 200 tests passed. `erp_test` was dropped and made again here (order 165), with `pnpm db:setup` and `pnpm db:migrate`.

**Tree of merge 2a**, before its commit: typecheck, lint, check 0; the new tests passed. The long lists were started and stopped by me when the head moved; they gave no result.

**Tree of merge 2b** (`a360d0f686`, before the corrections of the two tests named above):

| Command | Exit | Result |
| --- | --- | --- |
| server tests: assistant, isolation, request-path, permissions, procedures, auth | 0 | 277 files, 7982 tests |
| server tests: limits, billing, billing-stage, ai, inbox, feed, background, schedule, jobs, knowledge, tenant-payments, portal, export | 1 | 4476 passed, 1 failed (`export-secrets`, repaired) |
| packages config, api-contract, api-contract-admin, i18n, db, server-admin, permissions, jobs | 1 | 29201 passed, 11 skipped (live, slow and tool-dependent cases), 1 failed (`i18n.test.ts`, repaired) |
| `pnpm kpi:assistant --gate` | 0 | KTAS8F 1.211 ms, KAS2 0 of 12000, KAS1 9120 of 9120 (318 procedures) |
| `pnpm kpi:k1 --gate` | 0 | 0 leaks, 4280 cases |

With the two corrections in: export, i18n, tenant-payments and harden-t12d, 19 files, 694 tests, exit 0; typecheck, lint, check 0. The two long lists with a failure were not run whole again. `harden-t12d.test.ts` "cannot strip or raise anybody" is four cases now, 750 to 821 ms each against the limit of 5 s.

**Final tree** (merge 3 with L1, staged):

| Command | Exit | Result |
| --- | --- | --- |
| `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` | 0, 0, 0 | |
| `node tools/checks/findings.mjs --schema`, `node tools/checks/frozen.mjs` | 0, 0 | 54 frozen files |
| `node tools/checks/frozen.mjs --reviewed` | 0 | on a simulated merge commit in a scratch clone |
| tests: server assistant, settings-module, export, `isolation/settings-module`, `isolation/assistant`, `billing/revenue-webhook`; db `migrate`; i18n, ui, settings-registry; runtime `render/nav` | 0 | 74 files, 2005 tests |

## Not run

- `pnpm verify` and every browser suite, as briefed. The three browser files of merge 3 (`e2e/a11y/shell.spec.ts`, `e2e/second-factor/*`) were only type-checked and linted.
- `node tools/accept/run.mjs --floor` fails: the newest `test:e2e` (16:42 UTC) is a run that was stopped on time, and `test:a11y` has 33 passed where 34 are asked. Both need a run of the browser suites on the final commit.
- The long lists and both KPI gates on the final tree, as told: it differs from merge 2b by main's 13 files and the L1 change, whose folders were run.

## Deviations

- The L1 change stands in the staged merge 3, not in a commit of its own, because only the merges were to be committed.
- `packages/server/src/routes/payments-pay.ts` keeps its own rule for "busy" (L4).
- The playbook sections a workspace wrote itself are not held back by `ai.sends` in the assistant's answers either (`knowledge.playbook.get`): decision TWS5S13 says that the setting covers facts, not the playbook.
- Left behind: unreferenced simulated commits in the object store and a scratch clone outside the repository. No server or test run is left running.

## GitHub's run on 4daf8cf57 and one repair (added by the orchestrator, 25 December 2026)

One test was red: `packages/server/test/tenant-payments/transport.test.ts`, "runs from the first look at it" (119 in place of 120). It is main's own code (TWS9). Cause: `TimeBudget.left()` computed `now + ms - now`, which rounds below `ms` for about 1 clock value in 7,000 (297 of 2,000,000 tried). It now subtracts the elapsed time. A test with such a clock value was red before and is green now. The local `pnpm verify` of that head was stopped for the repair after 995 test files without a red one; it did not run to its end.

## After the merge (25 December 2026)

Pull request 260 was merged at head 4cfe39f73, green in every job on GitHub (verify, e2e, second-factor). Readings of the same head on the 4-CPU container:

- `test:a11y`: pass, 37 passed, 456.6 s of 566 s.
- `test:e2e`: stopped at its limit of 2400 s after test 220, none failed before it. Recorded as `fail`, `timedOut`. The suite no longer fits its limit on this container; GitHub runs it in three parts.
