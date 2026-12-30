# TADSS14 · Reading structure

- Mark: needs TADK and TADH. Exactly: `itemAfter` of `@erp/ads`; `readWire` over the door; the feature key `advertising.core` for
  the job. Read what TADSS01 wrote in docs/DECISIONS.md ("TADS: names that differ from the specs") first; the merged code wins over
  this brief.
- Requirements: Q41.1160, Q41.1180. Print them in full: `node autobuild/steps/tads-checks.mjs req Q41.1160 Q41.1180`

## Outcome

The mirror follows what exists at the platform, a half list never says that something is gone, and what differs from our own last
word is handed on.

## Read

- autobuild/steps/TADS-contract.md (gate, database, rules of the track: all of it)
- autobuild/steps/TADS-part-a.md, A, point 1; C, Q41.1590, 3
- packages/server/src/advertising/core/{send,objects,owned}.ts, sync/{pages,figures-store}.ts, accounts/life.ts
- docs/HOWTO.md: "Add a job", "Do bulk work in slices"; packages/server/src/jobs/index.ts

## Owns

- packages/server/src/advertising/sync/structure.ts, jobs.ts
- packages/server/test/advertising/sync/structure.test.ts
- packages/server/src/jobs/index.ts: one line; packages/server/test/isolation-jobs/advertising-tads.ts: this job

## Do not change

- What section 3 of the contract file lists; every file of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

- Job `advertising.read-structure` (`bulk`), resumable by `ads_reads.cursor` under a lease; its first act is `ads_due_begin` for
  `structure`, its last `ads_due_done` (TADSS05a); `jobs.ts` registers it with `advertising.core`;
  `packages/server/src/jobs/index.ts` gets the one line.
- Each page is written in a transaction that first takes the row lock on `ads_settings`, then reads what is in flight: so it cannot
  write over a change claimed a moment before.
- The rules of Q41.1160. The first reading of a TikTok answer without a known budget leaves it unknown; it is never guessed.
- An object found by marker without a journal row is not `ours`. A list that ends in `too_large` raises that alarm and marks nothing
  as gone.
- `readPages`: after a throw you have the last cursor but no new count of pages. Keep the count in `ads_reads.cursor` with the
  page's own transaction, or the end at 5,000 pages does not hold over failed runs.
- A page hands what differs from the journal's last confirmed state to one function `onDifference(tx, …)`, here a list that is
  returned and counted; TADSS14b treats it in the page's own transaction.
- **Rows of kind `conversion` are never read, changed or removed here** (`noteConversion`, TADSS10a). The id a read gives for an
  object of ours is stored as its id (Google's swapped budget, by `sameId`), so `sourcesOf` finds it.
- After a complete read: `structure_read_at` = the instant before its first request, and `wakeWaiting` for `stale` (TADSS15a). An
  account that was never read comes before the others.
- From TADSS04: a swapped id is an update of `external_id`, and `ads_objects_external_key` refuses it when the new id already has a
  row. So, under the tenant's lock, look for the object by `sameId` **before** a new row is written, and no second row arises. If
  one is there all the same: the page is not written, `last_error` `id_conflict`, alarm `our_mistake`; no row is deleted. `name` of
  an object goes into `data`, where the report reads it.
- **A long or empty text from outside never fails a page** (review of TADSS04): `final_url` takes 1 to 8,192 characters and
  `review_reasons` 64 KiB. The reader writes null for an empty or too long address and shortens the reasons before it writes.

**From the finished steps (23 December 2026, chain C):**

- **Two runs of the same tenant and kind never overlap** (review of TADSS05a): `woken` is one mark per tenant and kind, so an overlap can lose a wake-up. Key the job by tenant and kind, end the run well inside its own limits, and test that a second run beside a first does nothing.
- `noteAccessWorked(db, actor, { accountId, now, namedAs })` wants the `namedAs` of the binding (review of TADSS11a).
- Every new "for update" goes into LISTED of test/advertising/locks.test.ts, a new table into its ORDER, and every new path that locks or writes two of the tables gets a case there, also when it locks by an update alone. (Review of TADSS00.)
- Every statement over many rows gets a case in test/advertising/linear.test.ts. It joins nothing row by row: what it needs is read into an array or a hashed "in". (Review of TADSS00.)

**Replan of 25 December 2026** (it wins over the lines above):

- **A read that fails is no reading** (TADT2, point 6; wrong digits never leave, TADSS10d, and Google answers them with class `unknown`): class `invalid`, wrong currency digits among them, ends the page with nothing
  written; the row keeps its budget, status and `structure_read_at`. Only an answer that was read and shows no budget leads to
  "unknown".
- A campaign of a person that is seen for the first time gets a row of `ads_budget_days` for every day since `from` on which it may have
  run, with its present budget (TADK, point 17; Q41.1135, 5).
- `defineJob` names `account: 'records'` for `advertising.read-structure` (contract section 8; the check `job-account` refuses a job without it).

## Done when

- wrong digits, an unknown currency and a lost answer while an active campaign has a known budget: budget, status and `structure_read_at` are as before; then an answer without a budget word: the budget is null and `onDifference` hands it on
- an object with an empty address, one of 9,000 characters and reasons of 70 KiB: the page is stored, the other objects too
- a waiting `stale` change is taken up right after the read; a `conversion` row stays as it is
- on all five simulated platforms: a full read, stopped at every page and resumed, an object gone in one list and in two, a value
  newer than ours, a change in flight, Google's budget swapped, a copy made by a person
- a claim before, during and after a page
- `node autobuild/steps/tads-checks.mjs tests packages/server/test/advertising/sync/structure.test.ts` passes, and so do the other
  commands of the plan for this step: `pnpm kpi:k1 --gate`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tads-checks.mjs scope`, `attacks
  --step TADSS14` exit 0; last, the full run of this step (contract section 1), which **the session** makes after the builder, ends with exit 0; the builder's report has the line `Full run: left to the session`, and the session's command puts `Verify: exit 0 in <s> s` in its place; the report has the lines `Rule 14:`,
  `Provides:`

## Out of scope

- What a difference means (TADSS14b). Stops themselves (TADSS19c), figures (TADSS22b).

## Review

By an agent that did not see the work, on Fable at high effort. Interleave a claim, a record and a page of structure in every order.
A reviewer does not run the full `pnpm verify` (contract section 1).

**On `fable`/`high`** (contract section 2). Look first at: the mirror (what the guard believes). The review report has the line `Review model:`. Only when it ran
on Opus, it adds this line at the end of autobuild/FABLE_OWED.md:

```
| TADS | TADSS14 | second look at the mirror (what the guard believes) (independent review done on Opus at high) | `git log --oneline --grep '^TADSS14'` |
```
