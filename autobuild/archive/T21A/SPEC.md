# Spec of track T21A: offline queue engine

Part 21 of `docs/plan/BUILD_ORDER.md`, work group V1 of `docs/plan/ROADMAP.md`. The design is
`docs/design/part-21.md` (sections 2.10 to 2.14, 2.19, 4.1, 9, 10); it holds the exact names, and
this spec points at its sections. Step ids `T21AS01` to `T21AS10`. No migration, no online step.
Branch `claude/final-build-t21a`.

Words: the *queue* is the list of record changes made on a device and not yet confirmed by the
server; a *command* is one queued change with its `commandId`; *replay* is sending the queue one
command at a time; the *overlay* is the queue's pending changes shown on top of rows without
changing them; a *conflict* is a change the server refused because a colleague changed the same
field.

## Where the track starts

Track T00 is merged (frozen-contract guard, `--gate` on KPI commands, `pnpm accept:run --only …
--strict`, the findings check). Nothing else is needed: this track is pure browser code in
`packages/runtime/src/offline/` over a storage interface (`QueueStorage`) and a send function it
is given. It writes no IndexedDB code, calls no API, and changes no existing file except
`packages/runtime/src/index.ts` (exports) and `packages/i18n/locales/en.json` (a new namespace),
plus the reuse edits the plan names, each with its DECISIONS line: `data/optimistic.ts`
(`placeRow` extracted), `data/errors.ts` and `RuntimeDataProvider.tsx` (`endedWithoutAnswer`
moved), the `@erp/records` expr and model index files (export lines), `packages/i18n/src/init.ts`,
its test and the generated `ar-XB.json` (the namespace).
Track T21C binds it to the device copy (T13A), the repeat-safe record procedures (T03) and the
change feed (T06A) later; T21B runs beside this track.

Today: `packages/runtime/src/data/` holds the in-memory data layer: `optimistic.ts` (`ListPage`,
`ListData`, `applyPatch`, `insertRow`'s placement rule), `errors.ts` (`RuntimeDataError`,
`toDataError`: `code`, `message`, `current` on `CONFLICT`), `keys.ts`. `@erp/records/expr`
exports `evaluate(expr, record, scope)` and `parseExpr`, browser-safe. `@erp/records/model` has
`RecordRow`, `Values`, `ValuesPatch`. `@erp/blocks` exports `FieldValue` and the types
`RecordsQuery`, `RecordSort`. `@erp/config` has `ResolvedRecordType` with `labelFieldId?`.
Runtime tests render with `react-dom` in `happy-dom` (no Testing Library). Ids come from
`newId()` of `@erp/db/id`. Part 3 (T03) is merged: `CONFLICT` data carries `current`, `fields`
(the clashing field ids) and, for a remove of a referenced record, the reason `referenced`;
`records.create`, `records.update` and `records.remove` take a `commandId`, and a repeated one
answers as `get` finds the record now (docs/contracts/records.md §6.9, §6.14). This engine reads
those members (and still works when an answer lacks them).

## Requirements

- **Q21.1 Types and storage.** `packages/runtime/src/offline/types.ts` with exactly the types and
  constants of design 4.1 (`QueueKind`, `QueueState`, `QueueItem`, `QueueProblem`, `QueueChange`,
  `QueueStorage`, `QUEUE_MAX_ITEMS = 1000`, `QUEUE_MAX_BYTES = 5 MiB`, `QUEUE_SEND_AFTER_DAYS = 13`)
  and `memoryQueueStorage()`. Times are ISO strings in UTC. Exported from `@erp/runtime`.
- **Q21.2 Merging new changes.** `createOfflineQueue(...).enqueue(change)` applies the merge rules
  of design 2.11 to a record's latest command when its state is `pending` or `held`: update into create, update
  into update (first base kept), remove into update (base of the update), remove into create
  (both gone, nothing to send). A change to a record whose pending command is a remove throws
  `QueueRecordGoneError`. Each enqueue is one `storage.write` call. Unit tests cover every pair.
- **Q21.3 Limits.** Beyond 1,000 items or 5 MiB (`storage.bytes()`), `enqueue` throws
  `QueueFullError`; nothing is written.
- **Q21.4 Order and the version a command is sent with.** Items carry `seq` from
  `storage.nextSeq()`. `next(now)` returns the lowest-`seq` item that is `pending`, whose
  `nextAttemptAt` has passed, whose `after` is null, and that does not wait for a referenced
  create (a create whose values contain the `recordId` of an earlier unsent create waits for it).
  A change to a record whose command is `sending`, `conflict`, `refused` or `old` is queued with `after`
  = that command's `seq`; while that command is in `conflict`, `refused` or `old` the later one is
  `held`. When a command is applied, every item with `after` = its `seq` gets `base` = the
  returned row's `version` and `after` = null; when it is discarded, they take its `base` and
  `after`. A create whose referenced create is refused is `held` with `problem.waitReason =
  'depends_on_refused'`.
- **Q21.5 Outcomes.** `settle(seq, outcome)` for every `SendOutcome` kind of design 4.1 as the
  table of design 2.12 says: `applied` removes the item; `retry` sets `pending`, `attempts + 1` and
  `nextAttemptAt` after 5, 15, 30, 60, then 120 seconds (±10 %); `wait` keeps it `pending` with the
  problem and 60 seconds; `conflict` and `refused` keep the problem (with `current`, `fields`,
  `reason`, `issues` when given). `resolveConflict(seq, keep)` turns a conflict into a new
  `pending` command with a new `commandId`, `base` = `current.version`, and only the fields kept as
  `mine`; when every field is `theirs` the item is discarded. `retry(seq)` puts a `refused` or
  `old` item back to `pending` with the same `commandId` (an `old` item gets a new one).
  `discard(seq)` removes it. An item whose `madeAt` is more than 13 days old is not returned by
  `next` and is shown as `old`. After `createOfflineQueue` loads, every `sending` item is
  `pending`. `counts()` and `subscribe` report changes.
- **Q21.6 Classifying answers.** `classify(error, item)` returns the outcome of each row of design
  2.12, from a returned row, an oRPC error with `code` and `data`, a `RuntimeDataError`, a
  `TypeError` of a failed fetch, an abort, and HTTP 5xx. A table-driven test covers each row.
- **Q21.7 The connection.** `createConnection` (design 2.14): states `online`, `weak`, `offline`;
  a network failure gives `offline` until `probe()` answers true; three answers in a row slower
  than 5 seconds give `weak`, one faster gives `online`; the probe runs every 15 seconds while
  offline and every 60 seconds when the document is hidden; browser `online` and `offline`
  events start a probe at once. Tests use a fake clock.
- **Q21.8 Replay.** `createReplayer` sends one command at a time while the connection is not
  `offline`, marks it `sending` before the call, aborts after `timeoutMs` (20,000) as `retry`,
  stops on `auth` and `refresh` and calls `onAuth` or `onRefresh`, calls `verifyCreate` on
  `verify` (true: applied with no row; false: refused with code `id_taken`), calls
  `onApplied(item, row)` after an applied item, and starts at once on `kick()` or when the
  connection returns.
- **Q21.9 The overlay.** `pending()` builds a `PendingView` from the items in order;
  `overlayRecord`, `overlayList` and `overlayLabels` (design 4.1) return new values and never
  change their input: a pending create enters a list only when the query's filter holds for it
  (`evaluate`), placed as `insertRow` places rows; removed rows leave lists and give `null` for a
  record; patched rows show the patch (`applyPatch`). Items in `conflict` or `refused` still show
  (the user's value stays visible until they decide).
- **Q21.10 Local answers.** `answerList(rows, query, scope)` filters with `evaluate`, sorts by the
  query's sort (custom and system fields; text with `localeCompare` and base sensitivity;
  numbers, dates, money by amount; nulls last; ties by id), cuts to `query.limit` (default 50), and
  answers `{ rows, nextCursor: null }`; `answerRecord` and `answerLabels` (the label field's text,
  else the id is left out).
- **Q21.11 The reference model.** `packages/runtime/test/offline/model.test.ts` with an own seeded
  generator (no new dependency) and a fake server that follows the merged part 3 rules exactly
  (docs/contracts/records.md §6.8 to §6.11, §6.14: an older `expectedVersion` merges when no field
  clashes; a remove with an older version is refused; a remove of a referenced record is
  `CONFLICT` `referenced`; a repeated command id writes nothing and answers as `get` finds the
  record now): 2,000 sequences of up to 40 steps (local
  changes, sends, lost answers, time-outs, a colleague's changes, refusals, restarts of the
  queue). After each sequence: no command applied twice, no change lost or reordered for one
  record, the server's rows equal the model's, every same-field clash shown as a conflict. A
  failing sequence prints its seed.
- **Q21.12 The view of changes not sent.** Deferred to UI_DEFERRED.md (owner, 9 December 2026);
  kept for the screens built later: `ChangesView` (design 4.1): two groups ("Needs attention",
  "Waiting to be sent"), per item type name, record label, time made (the user's locale),
  changed fields; conflicts with both values per field (`FieldValue`) and "Keep mine" / "Take
  theirs", then "Send"; refused and old items with the reason, "Send again", "Discard" (asks
  once) and the values. Buttons and lists have accessible names; everything works by keyboard;
  logical directions only.
- **Q21.13 Status and texts.** Every text of the local errors is in catalog namespace
  `offlineQueue` of `packages/i18n/locales/en.json` (plurals with `_one`, `_other`), and in the
  generated test language as `main` does for every namespace. `OfflineStatus` (design 4.1, an
  `aria-live="polite"` text for the four states) and the texts of the two views are deferred to
  UI_DEFERRED.md (owner, 9 December 2026).
- **Q21.14 Documents.** Added lines only: `docs/ARCHITECTURE.md` (section 9: the queue engine and
  what it does not do yet), `docs/HOWTO.md` ("How the offline queue decides what to send"),
  `docs/DECISIONS.md` (the defaults below, one line each).

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| Engine tests and the reference model | pass; 0 divergences in 2,000 sequences | `pnpm test packages/runtime/test/offline` |
| `pnpm verify` | exits 0 | `pnpm verify` |
| KA browser suite, KB accessibility | 100 % pass, none skipped; 0 serious or critical (unchanged: nothing is mounted yet) | `pnpm test:e2e`, `pnpm test:a11y` |
| K6 navigation and shell size | not worse than at the start (nothing is mounted) | `pnpm kpi:k6` |
| K1, K2, K3, K5, K7 | not worse than `autobuild/kpi.json` at the start (no server change) | `pnpm kpi:k1`, `pnpm kpi:k2` |

## What changes for people using the app

Nothing. The engine and its views are not mounted until track T21C.

## Frozen clauses changed

None. Expected unchanged: every test under `packages/*/test/contract/`; the hooks of
`@erp/blocks`.

## Out of scope

IndexedDB, sealing and the offline key (T21C); calling the API and the profile check before a
send (T21C); the working sets and their download (T21C); mounting the views in the app (T21C);
the server's settings and devices (T21B); editing a refused change in a form; formulas and
validation rules on the device.

## Decisions taken by default

Each is decided in the design with its reason.
- Merging a new change into an unsent command of the same record (2.11).
- One command at a time, in order; a later command of a record waits for the earlier one's
  result and takes its version (2.11).
- A command older than 13 days is not sent by itself (2.11).
- Back-off 5, 15, 30, 60, 120 seconds; 20-second time-out per send (2.12).
- A resolved conflict is sent as a new command; "send again" keeps the command id (2.12).
- Pending changes stay visible while they wait for the user's decision (Q21.9).
- The reference-model test uses an own seeded generator, no new dependency (4.1).

## Screens for later

Owner rule of 9 December 2026 (`docs/DECISIONS.md`, builder rule 16 of `autobuild/RULES.md`): no new UI
until the owner sends the mockups. The screens below were taken out of this track and are listed in
`autobuild/UI_DEFERRED.md`; the data, logic, procedures and jobs they call stay in the steps above.
Existing screens keep working and their tests stay as they are.

| Old step | What the screen must do | API procedures |
| --- | --- | --- |
| old T21AS08 | `ChangesView` (two groups "Needs attention" and "Waiting to be sent"; per item type, record label, time, changed fields; conflicts with both values and "Keep mine" / "Take theirs", then "Send"; refused and old items with reason, "Send again", "Discard") and `OfflineStatus` (four states, `aria-live`); namespace `offlineQueue` | the offline queue of `@erp/runtime` (`pending()`, resolve, send, discard); `records.create`, `records.update`, `records.remove` on replay |

Step ids were renumbered when the screens were taken out (the design may still name the old ones): T21AS09 → T21AS08, T21AS10 → T21AS09, T21AS11 → T21AS10; removed: T21AS08.

## Step outline

Tier and effort are suggestions. "Review" is the step's independent review, by an agent that did
not see the work. No step builds on Fable. Each step leaves `pnpm verify` green on its own.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| T21AS01 | Types, storage interface, memory storage | build | `packages/runtime/src/offline/types.ts`, `memory-storage.ts`, exports; `packages/runtime/test/offline/storage.test.ts`. Proven by `pnpm test packages/runtime/test/offline`, `pnpm check` | sonnet, high | opus, medium | Q21.1 |
| T21AS02 | Enqueue and merging | build | `queue.ts` (`createOfflineQueue`, `enqueue`, the two errors, limits); `queue-merge.test.ts` with every pair of 2.11. Proven by the test | opus, high | opus, high | Q21.2, Q21.3 |
| T21AS03 | Order, rebasing and outcomes | build | `next`, `markSending`, `settle`, `resolveConflict`, `discard`, `retry`, old items, restart rule, `counts`, `subscribe`; `queue-order.test.ts`. Proven by the test | opus, high | opus, high | Q21.4, Q21.5 |
| T21AS04 | Classifying answers | build | `classify.ts`; table-driven `classify.test.ts`. Proven by the test | sonnet, high | opus, medium | Q21.6 |
| T21AS05 | Connection and replayer | build | `connection.ts`, `replay.ts`; tests with a fake clock and a fake send. Proven by `pnpm test packages/runtime/test/offline` | opus, high | opus, high | Q21.7, Q21.8 |
| T21AS06 | Overlay and local answers | build | `overlay.ts`, `local.ts`; `overlay.test.ts`, `local.test.ts` (filters with vars, every sortable type, nulls, ties). Proven by the tests | opus, high | opus, high | Q21.9, Q21.10 |
| T21AS07 | The reference model | test | `model.test.ts` with the fake server and the seeded generator; repairs of what it finds in the engine, each with a unit test. Proven by `pnpm test packages/runtime/test/offline/model.test.ts` | opus, high | opus, high | Q21.11 |
| T21AS08 | Harden | harden | A read of the engine end to end against design 2.10 to 2.14; repairs with tests; the exports checked against design 4.1 names. Proven by `pnpm test packages/runtime/test/offline`, `pnpm verify` | opus, high | opus, high | Q21.2 to Q21.11 |
| T21AS09 | Acceptance: run and record | accept | `pnpm accept:run --only verify,test:e2e,test:a11y,check:selftest,frozen:reviewed,e2e-gate:reviewed --strict`; `node tools/accept/run.mjs --floor`; `pnpm kpi:k6`, `pnpm kpi:k1`, `pnpm kpi:k2` compared with the start | sonnet, medium | none | all |
| T21AS10 | Documents | docs | The added lines of Q21.14 | sonnet, medium | sonnet, medium | Q21.14 |

Order and dependencies: T21AS01 first. T21AS02 after T21AS01; T21AS03 after T21AS02. T21AS04
after T21AS01. T21AS05 after T21AS03 and T21AS04. T21AS06 after T21AS01. T21AS07 after T21AS05
and T21AS06. T21AS08 after T21AS07. T21AS09, T21AS10 last.

Planning (round 1 of the plan review): T21AS06 is built as two steps, T21AS06a (overlay,
`placeRow`, `pending()`; after T21AS01 and T21AS03) and T21AS06b (local answers; after T21AS01);
T21AS07 comes after both.
