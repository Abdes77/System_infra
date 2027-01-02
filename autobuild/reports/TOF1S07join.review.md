# TOF1S07, joined with main and the rest of TOF1: independent review

1 January 2027. The reviewer did not see the work. Judged: the join only (`e2364fc26c`, `2b06c12674` and the repairs up to `b15844c2e6`), not the parts.

**Verdict: changes needed.** One MUST and two SHOULD are with the coordinator (limits); the others are below. Nothing of either half was found lost, and no way was found for a company to add or change a record of a kind its offer leaves out.

## What was read

- `autobuild/reports/TOF1S07-join.md`, `TOF1S07a.md`, `TOF1S07b.md`; the entries of TOF1S06a to TOF1S07 at the end of `docs/DECISIONS.md`; the header of `packages/db/migrations/platform/4201_offers.sql`, `4202_offer_versions_fixed.sql`.
- Each file both sides changed, three ways (`git merge-file` of base, TOF1S07 and main again, compared with the result): 45 files, of which 26 are the automatic result and 19 were changed by hand. Of the 19 every line was read (`git show --cc`): `access-explain.ts`, `ai/actions.ts`, `middleware/context.ts`, `jobs/records-import.ts`, `procedures/csv-import.ts`, `inbox/{records,ingest,sweep}.ts`, `inbox/ai/reply/{generate,job}.ts`, `packages/db/src/platform-api.ts`, both contracts, the tests. A script looked for every line either side added that is gone now: only lines the other side rewrote.
- Of the automatic results, main's side of: `context.ts`, `middleware/rpc.ts`, `assistant/run.ts`, `api-keys/stage.ts`, `inbox/outbound.ts`, `procedures/portal-links.ts`, `schedule/booking-callers.ts`, `packages/records/src/store/{rights,write}.ts`.
- New in main and changed by the join: `inbox/leads/{job,jobs,merge}.ts`. New in main and not changed: `invoicing/*` (who is asked before a write), `inbox/storage.ts`, `inbox/ai/reply/{commit,unsent}.ts`, `packages/records/src/store/{documents,counts,actions}.ts`.
- `packages/server-admin/src/procedures/trials.ts` whole, and every file that writes `platform.trial_offers`.
- Every call of `createRecordStore`, of a policy builder, of an access loader, of `quotaRefusal`, `checkQuota`, `ceilingRefusal` and `limitsMode`, and every place that creates a record, before and after the join.

## What was run

| Run | Result |
|---|---|
| `node tools/checks/frozen.mjs` | exit 0, 54 frozen files match |
| `node tools/verify.mjs --only check` | exit 0 (52 checks, `quota-count` and `frozen` among them, 356 fixtures) |
| `node tools/verify.mjs --only typecheck` | exit 0, 65 tasks |
| `node tools/verify.mjs --only lint` | exit 0 |
| `pnpm test packages/server/test/offers/` with `limits/{import-job,exact-count}.test.ts` | 7 files, 85 tests passed |
| `pnpm test packages/db/test/platform/{limits-zero,limits-text,offer-fixed,offer-versions}.test.ts packages/server/test/inbox/ai/reply.test.ts` | 5 files, 120 tests passed |
| Scratch test 1 (deleted): as the administrator of a company whose offer names `contact` and `task`, through the API: `invoicing.documents.post`, `invoicing.documents.credit`, `invoicing.payments.record`, and `records.update` of a line | 403 each, the draft and the paid amount unchanged; off the offer the same three calls answer 200 |
| Scratch tests 2 and 3 (deleted): for the two SHOULD that are with the coordinator | each showed what the finding says |

The join's own report names no run of `typecheck`, `lint` or `check`; they pass. Not run here: `pnpm verify`, the six parts of the long gate, browser suites, the KPIs.

## The questions

1. **Files both sides changed.** Nothing lost and nothing doubled. §2.17 of `permissions.md` is §2.15 of TOF1S07a byte for byte but for its number; main's §2.15 and §2.16 are whole; every line of `tenancy.md` is a line of one side. `platform-api.ts` is that of `9b974dbcc4` less that track's own functions. Weakened in one place that git joined with no conflict: one finding is with the coordinator (MUST 1).
2. **Permissions.** No new path found. Every store of main is built from a narrowed policy or only reads; the three stores of `invoicing/` are listed truly. The member's own narrowed store is asked before every invoicing write (`post.ts:629`, `:1344`, `:1437`; `credit.ts:50`; `payments.ts:260`, `:356`, `:457`), and a named action that a narrowed policy lacks allows nothing (`packages/records/src/store/actions.ts:38`). Scratch test 1 holds it end to end. What the system derives from a saved document is written whatever the offer says, as the list says (`invoicing/recalc.ts`): after a delete of a line, which stays allowed, the figures of its draft are written again. See SHOULD 3.
3. **Amounts.** One finding is with the coordinator (SHOULD 2). Nothing else was found.
4. **Inbox.** Nothing found that is lost for good, tried for ever or said without a record. No model is asked for an assessment (`leads/job.ts:137`), a merge ends its run and stays `merging` with what was decided (`leads/merge.ts:541`), the sweep starts neither (`sweep.ts:427`). Without room the search for an emergency still runs where the business stays silent and for mails of strangers alone (`generate.ts:590`, `job.ts:654`), and every text is taken off before the commit (`withRoom`, `job.ts:363`). With the after-hours message set, a person is told of every message at once and the model is not asked: as `docs/DECISIONS.md` says.
5. **Import.** The counts and the end are right in every case read: a repeated run, rows already written, a crash before the progress. Under a small limit each record asks. One exception: one finding is with the coordinator (SHOULD 1).
6. **Order of locks.** `save`, `reoffer` and `end` take the family (`lockOffer`, `trials.ts:142`) before any row of the offer, and the plan and the two advisory locks before that where they take them. A new offer takes no lock but the trigger's. No other writer was found outside the order but those the header of 4201 names itself.
7. **Tests.** None weakened. `78463e979a` moves a switch the migration never knew from the keys whose 0 goes to those whose 0 stays: right. `reply.test.ts` now expects one call of the model after hours: main's rule. See SHOULD 4 and the notes.

## Findings

**MUST**

1. One finding is with the coordinator (question 1, amounts).

**SHOULD**

1. One finding is with the coordinator (question 5).
2. One finding is with the coordinator (question 3).
3. `packages/server/test/offers/store-callers.test.ts:88` counts calls of `createRecordStore` only. Main brought a second way to write records, the system writes of `@erp/records/system` (`insertSystemRows`, `replaceSystemRows`, `writeSystemRows`, `writeSystemColumns` in `invoicing/{post,recalc,payments}.ts`), which no test of the offers lists, and no test holds invoicing for a company whose offer leaves its kinds out. Add the importers of that module to the list with their reasons, and a case like scratch test 1.
4. `packages/db/test/platform/limits-zero.test.ts:71` and `limits-text.test.ts:20`: `alter table … disable trigger` locks the whole table `platform.trial_offers` until the rollback. It waits for every open change of an offer in another test file, and every later one waits behind it. What the two tests assert is unchanged. The one failure of the join's own run (`billing-meter.test.ts`, past its 5 seconds, passes alone) may come from this; not shown here. Worth one run of part 4 of the gate, twice.
5. `autobuild/reports/TOF1S07-join.md`: name the runs of `typecheck`, `lint` and `check` on the joined state.

**NOTE**

- `packages/server-admin/src/procedures/trials.ts:358`: a save with `recordTypes` is still refused `not_yet`, so staff can give no offer kinds yet. `autobuild/handoff/TOF1/second/s09a/changes.md:28` gives the removal to TOF1S09ab.
- `packages/server/test/inbox/ai/reply.test.ts`, "past the AI limit after hours: staff are told, and no notice is tried": it asserts that nothing is sent, not that staff are told.
- `packages/server/test/offers/inbox-leads.test.ts:176`: the merge that stays is one the system began; none a member decided. The code path is the same (`merge.ts:541`).
- `InboxRecords.offered` asks for all three kinds, so an offer with leads but without messages stops assessments and merges too. The safe side.
- An assessment asked for while the kinds are left out is dropped, not kept: the next stored message asks again, as the decision says.
- `tools/kpi/plans.mjs`: `--only` takes one id, no list and no lower case, and a wrong one throws instead of exit 2. Every caller in `autobuild/plan.json` fits. Each KPI now makes and drops its own database.
- `docs/DECISIONS.md`: the entry of TOF1S07a still says §2.15; the join's entry below it says §2.17.

## Frozen files the join changed

Against `1d9d4475fa`. A hash of its own (both sides joined), recorded in `docs/DECISIONS.md`:

- `docs/contracts/permissions.md`
- `docs/contracts/tenancy.md`

Main's file and main's hash, taken as they are:

- `docs/contracts/configuration.md`
- `docs/contracts/records.md`
- `packages/blocks/test/contract/define.test.ts`
- `packages/blocks/test/contract/hooks.test.tsx`
- `packages/config/test/contract/resolve-cases.json`
- `packages/db/test/contract/client-role.allow.json`
- `packages/db/test/contract/platform-api.test.ts`
- `packages/permissions/test/contract/system-importers.allow.json`
- `packages/permissions/test/contract/system-importers.test.ts`

## Not looked at

- The parts themselves beyond what the questions name: the whole of main's invoicing, inbox and assistant, and the pages of `apps/`.
- `invoicing.payments.void` end to end (read only: `payments.ts:457`).
- Two imports or two uploads at the same moment, in a run; deadlocks of the offer locks, in a run.
- The migrations on a database that has data; `pnpm db:migrate` from an older state.
- `autobuild/{plan,state,kpi}.json`, `PLAN_REVIEW.md`, `docs/KPI_LOG.md`, `docs/THREAT_MODEL.md` and `docs/HOWTO.md` beyond that they are the automatic result.

## Second look

1 January 2027, on the repairs that lie uncommitted over `b15844c2e6`. Judged: MUST 1, SHOULD 1, 3, 4 and 5, and the two notes on tests. SHOULD 2 is not repaired here and stays open with the coordinator.

**Verdict: the repairs hold, and nothing was found that they break.**

- **MUST 1:** repaired (`packages/server/src/inbox/storage.ts:61`), and its case now runs in both modes (`inbox/inbound-storage.test.ts`).
- **SHOULD 1:** repaired (`jobs/records-import.ts`, `beforeCreate` and the catch). A row before one that is written is asked for under a small limit and left out alone; one that is still faulty keeps its own reason, by a dry run that writes nothing. The place and the counts of the import stay right (the new case and the old one beside it in `limits/import-job.test.ts`). Under a limit above 5,000 such a row is not asked, as in main before the join.
- **SHOULD 3:** `offers/store-callers.test.ts` lists every write of the system on documents by file and number; `offers/invoicing.test.ts` holds line, posting, payment and credit note through the request path, on the offer and off it, and that nothing is written.
- **SHOULD 4:** `packages/db/test/platform/before-4202.ts` waits for the table in tries of 200 ms, so nobody queues behind a waiting test. While the test runs (some tens of milliseconds) the table is still held.
- **SHOULD 5** and the two notes: the report names its runs; `reply.test.ts` asserts that staff are told; `inbox-leads.test.ts` has a merge a member decided, with `decided_by` and the kept lead.
- `docs/DECISIONS.md` (two lines) and `docs/ARCHITECTURE.md` (one line) say what the code does.

| Run, one at a time | Result |
|---|---|
| `pnpm test packages/server/test/limits/import-job.test.ts` | 30 passed |
| `pnpm test packages/server/test/inbox/inbound-storage.test.ts` | 45 passed |
| `pnpm test packages/server/test/offers/` | 6 files, 39 passed |
| `pnpm test packages/db/test/platform/{limits-zero,limits-text}.test.ts` | 9 passed |
| `pnpm test packages/server/test/inbox/ai/reply.test.ts` | 42 passed |
| `pnpm test packages/server/test/limits/exact-count.test.ts` | 20 passed |
| `node tools/verify.mjs --only typecheck`, `--only lint` | exit 0 each |

Not run: `--only check`, the long gate, `pnpm verify`.
