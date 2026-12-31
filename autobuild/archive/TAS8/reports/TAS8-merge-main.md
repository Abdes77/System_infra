STATUS: DONE

# TAS8: merge of main (b069e2035) into claude/final-build-tas8-f

Merge base dac7efae5, ours 239918403. All 41 conflicts are resolved and everything is staged; nothing is committed.

## What a reviewer should look at first

1. `packages/server/src/middleware/rpc.ts`, end of `authorizeInState`, against main's version, with `gate.ts` (table below).
2. The class of the rows marked "judgement" in the table of rows, above all `apiKeys.*`, `webhooks.list`/`.update`, `schedule.calendars.list`, `dataSources.rows`, `inbox.widget.rotateKey`.
3. `packages/server/src/webhooks/reaction.ts` and `calendarsReact` in `schedule/calendars/sync.ts`: without them an unasked save could send a record outside the workspace.
4. `packages/server/src/assistant/names.ts`: five new readers of names (`importSchedule`, `dataSource`, `counter`, `endpoint`, `delivery`), and `buttonOf` on main's `checkButtonStart`.
5. `failure()` in `packages/server/src/assistant/run.ts`: the two new error answers of main.

## middleware: every change of main and where it is now

`errors.ts` is main's file unchanged; `procedure-errors.ts` is main's with `reportable` exported (the track's copy is gone). `rpc.ts` is main's file with only the last five checks replaced by the gate.

| Change of main | Where it is now |
| --- | --- |
| Checks moved out of the oRPC stage into `authorizeProcedure`/`authorizeInState`; `Authorized`, `AuthorizeDeps`; also called by `routes/audit-export.ts` | `rpc.ts`, as main; the export route therefore passes the gate too |
| Network allow-list (`authenticate(..., features)`, `NETWORK_NOT_ALLOWED`) before the limits | `rpc.ts`, `session.ts`, `network.ts`, as main |
| A session whose methods were switched off is refused before the buckets | `rpc.ts`, as main |
| `TENANT_MOVING` (503) for a tenant that moves; `withRetryAfter`, `retryAfterOf` | `rpc.ts`, `hosting.ts`, as main; also in `runAction` |
| `SERVICE_UNAVAILABLE` (503) for a lost database, reported once; `procedureErrors` | `rpc.ts`, `procedure-errors.ts`, as main; also in `runAction` |
| `endOfTenantRequest`, tenant work settings and usage of the request | `rpc.ts`, as main |
| `baseContext` with `apiKey: null` | `context.ts`, as main |
| Order: tenant active, stage, feature, access, grant, quota | tenant active in `rpc.ts`; the other five in `gate.ts`, same order, same codes and data |
| Lazy access (`changes.since`), one build per request | the `access` callback `rpc.ts` gives the gate |
| Access built with `roles` and `attributes` caches | same callback |
| Quota read with the tenant's limits | `gate.ts`, from `ctx.runtime.limits`, the object main uses as `ctx.limits` |
| API keys (`api-keys/stage.ts`): own order, monthly calls between feature and access | untouched, as main |
| `allowance`, `cache`, `client-ip`, `common`, `network`, `route-limiter`, `runtime`, `session`, `tenant-state` | merged without a conflict, equal to main |

Proof: `parity.test.ts` compares both doors for all 295 procedures in 16 cells (KAS1: 8432 of 8432 alike); `gate.test.ts` checks the order.

## The other conflicts with meaning

- Findings: main had taken F-38 only (TAS9). The track's F-38 is F-46 in the json, the lock, `ping.test.ts`, BUILD_REPORT and the notes of TAS8S11r; F-39 to F-45 keep their numbers.
- `docs/contracts/permissions.md`: 5.5, 5.6 (main), then 5.7. `pnpm contract:record` asked for one merge record line; it is in DECISIONS and needs no review of its own (HOWTO).
- `procedures/workflows.ts`: main's. Its `checkButtonStart` replaces the track's `startableButton`; the card uses it.
- `Grounds`: one type, `ai/grounds.ts`; `assistant/rules/types.ts` hands it on.
- `autobuild/kpi.json`: main's readings plus KAS1, KAS2, KTAS8F, measured again. `docs/acceptance/suites.json`: main's.
- `tenant-tables.test.ts`: the counts of the merged list (65 kept in all, 63 without T06A's two, 56 in the restore manifest) with the assertions of both sides.
- `testing.ts` and `billing/support.ts`: main's lists, every key `assistant.*` left out by its prefix.
- `no-record-data.test.ts`: both inputs, and main's new block for the export by link.
- Feature keys, contracts, schema files, catalogs, documents: both sides, main's first.
- The three test files the track had set back equal main's.

## Rule rows added (70) and changed

| Procedure | Class | Why |
| --- | --- | --- |
| `access.explain` | read, overflow | reads only; a condition can hold a record id |
| `ai.actionConfirm`, `.actionDismiss` | never | the person's own answer to the assistant |
| `ai.conversationGet`, `.conversationList`, `.conversationRemove`, `.converse` | never | the assistant itself |
| `assistantFiles.add`, `.get`, `.remove` | never | the assistant itself |
| `apiKeys.create` | never | returns a secret |
| `apiKeys.list`, `.rename`, `.revoke`, `.usage` | never (judgement) | a key is a sign-in; shows its last characters and the callers' addresses |
| `audit.list` | read, overflow | reads only; rows hold values and ids without their type |
| `dataSources.rows` | always, once (judgement) | calls an outside system, counts against the month |
| `importSchedules.list` | read, overflow | the definition's free JSON |
| `importSchedules.pause`, `.remove` | always, safe | stops or deletes |
| `importSchedules.create`, `.update`, `.resume`, `.runNow` | never | mass data in one call |
| `importSchedules.preview` | never (judgement) | calls outside; only part of setting one up |
| `inbox.channels.verify` | always, once | sends a message |
| `inbox.whatsapp.templates.list` | read, none | our copy of the templates |
| `inbox.whatsapp.templates.sync` | always, once | starts calls outside |
| `inbox.widget.rotateKey` | always, safe (judgement) | ends sessions; the secret is neither taken nor returned; the version guards a second call |
| `knowledge.playbook.get` | read, none | reads only |
| `knowledge.playbook.override`, `.reset` | always, once | for everybody; no version is checked |
| `money.numbering.list` | read, overflow | a scope can hold a record id |
| `money.numbering.setNext` | always, safe | money; forward only |
| `money.packs.list`, `.status`, `.defaults` | read, none | read only |
| `money.packs.apply` | always, safe | money; writes nothing when up to date |
| `offline.check` | never | a device, mass data |
| `publicApi.schema`, `.self` | never | answers an API key only |
| `schedule.calendars.list` | always, once (judgement) | effect `read`, but the call outside writes |
| `schedule.calendars.connect` | never | self-working sign-in link |
| `schedule.calendars.choose` | never (judgement) | an outside id that names nothing to a person |
| `schedule.calendars.disconnect` | always, safe | for everybody |
| `screens.check` | read, overflow | reads only; a filter can hold a record id |
| `signin.directoryGroups`, `.directoryMapGet`, `.directoryMapSet`, `.domainAdd`, `.domainCheck`, `.domainRemove`, `.networkGet`, `.networkSet`, `.scimTokenCreate`, `.scimTokenRevoke`, `.scimTokens`, `.ssoList`, `.ssoRemove`, `.ssoSave` | never | sign-in and its rules |
| `webhooks.create`, `.rotateSecret` | never | return a secret |
| `webhooks.list`, `.update` | never (judgement) | show or take an address that can work by itself |
| `webhooks.events` | read, none | names of events |
| `webhooks.deliveries` | read, overflow | a record id without its type |
| `webhooks.redeliver`, `.resume`, `.test` | always, once | send |
| `webhooks.remove` | always, safe | deletes |

Changed: `portalUsers.invite` and `.update` name `roleIds` on the card; `portalUsers.update` repeats `once` now that it takes roles. The closed list of nine `write` rows is unchanged. In main's changes to the procedure files no existing `read` row gained a save, a send or a spend (`schedule.slots` reads the stored busy time only); the modules below them were not read line by line.

## Reactions

- `webhooks` (new): yes when an active or paused endpoint wants the event of that type. Registered by `webhooks/reaction.ts`, `events.ts`, `payload.ts` and `jobs/webhooks-fanout.ts` with one function.
- `schedule.calendars` (new): yes for the bound booking type while the feature is on. `schedule/jobs.ts` names its topics as constants now.
- `totals.sync`, `totals.check` (new): no; sums reach nobody and start nothing.

## Tests changed

- `parity.test.ts`: a form for the new id kind, and a wrong input for a procedure without members (one unknown member).
- `gate.test.ts`: main gave a quota a default, so "no quota is set" became "each limit is far above the usage", and only then is the usage asked.
- `grounds.test.ts`: seeds for templates and the playbook; `EMPTY` names `overriddenSections`, because no playbook is published in that world.
- `rules.test.ts`, `card.test.ts`, `reactions.test.ts`, `run.test.ts`: cases for the new rows, names, reactions and answers.

## Commands

| Command | Exit | Result |
| --- | --- | --- |
| `node tools/verify.mjs --only typecheck` | 0 | |
| `node tools/verify.mjs --only lint` | 0 | |
| `node tools/verify.mjs --only check` | 0 | 295 procedures have a row |
| `pnpm test` of `server/test/assistant`, all of `server/test/isolation`, `server/test/request-path`, `server-admin/test/assistant-switch.test.ts` | 0 | 117 files, 5048 tests |
| `pnpm test` of api-contract, api-contract-admin, config, db, i18n, server-admin, and server's billing-stage, billing, auth, webhooks, schedule, jobs, totals | 0 | 485 files passed, 3 skipped; 9392 tests passed, 8 skipped (live services without a key, and the split-database run) |
| `pnpm test` of server's network, api-keys, limits, front-door, feed, routes, permissions, live, logs, health, assistant-files, datasources, import-schedules, settings-module, handoff | 0 | 92 files passed, 25 skipped; 1133 tests passed, 40 skipped |
| `KAS_STEP=TAS8S11r pnpm kpi:assistant --gate` | 0 | KTAS8F 1.125 ms, KAS2 0 of 12000 differ, KAS1 8432 of 8432 |
| `node tools/checks/findings.mjs --schema`, `--closed TAS8S11r` | 0, 0 | |
| `git diff --name-only --diff-filter=U` | 0 | empty |

There is no folder `packages/server/test/middleware`; the middleware is tested by request-path, front-door, network, limits, api-keys and `assistant/gate.test.ts`.

No test was red at the end, so nothing had to be compared with main. The full `pnpm verify` was not run, as asked.

## Deviations

- `run.ts` and `names.ts` changed beyond the conflict, so that both doors give main's new answers and the card uses main's button check.
- `node tools/checks/frozen.mjs --reviewed` was not run: `autobuild/reports/TAS8S11r.review.md` does not exist yet.

## Skipped

None.
