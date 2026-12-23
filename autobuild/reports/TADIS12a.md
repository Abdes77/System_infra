STATUS: DONE

Step TADIS12a: `writeReceipt` takes a receipt and ends with one record of the bound type, its origin and count, and the rest sealed; `parkReceipt` lets a receipt wait.

Verify: exit 0 (joined run of 05a, 06a, 07a, 10a, 05b, 10b, 11a, 12a)

## Done when
- `pnpm test packages/server/test/advertising/leads/write.test.ts packages/server/test/advertising/leads/write-stops.test.ts` -> `Test Files 2 passed (2)`, `Tests 157 passed (157)`.
  - `write.test.ts` (25): new, found by e-mail and by phone, two hits, a filled field that differs, `sales` finding a record it may not change, no name, a refused field, a refused name, a required field missing, a numbered name and a computed field, a gone type or field, too slow a search, a receipt of another tenant, no value in any error, outcome, log line, audit row or event.
  - `write-stops.test.ts` (132): an error and an ended connection before and after each of the five steps, for a new and for a found record; the connection ended inside each writing transaction and inside the search; two workers at nine places, eight at once; the record deleted after each step with `origins.clean` run or not; role widened, conditioned, deleted and type swapped after each step.
- 20 receipts of one person at once give one record: `role-15` (4 workers) and a second test with 20 workers.
- `node autobuild/steps/tadi-checks.mjs free` -> ok; `attacks TADIS12a` -> ok; `scope TADIS12a` -> ok with this report.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` -> each `verify: ok`.
- The suites of `advertising/leads` and `origins` were also run together, without the tests whose names contain stop, ends, at once or worker: 536 passed, 151 left out by that filter.
- Not run: the full `pnpm verify` (the track session runs it over the joined batch).

The two points of the TADIS05b review, both tested:
1. `fix` writes only while the state is still `writing`: "expired after claim / after find" runs the real `origins.keep` between two steps. With the state check taken out both tests fail.
2. A found record deleted between find and fix, then the receipt parked: it names no record and can expire. The clearing is inside `parkReceipt`, so it holds for TADIS12b's direct calls (`billing`, `unbound`) too. It clears whenever nothing was written under the ids, not only when the record is gone, because the refused role often cannot look.

Rule 14: nothing was searched for or added. Used from the repository: the record store with command ids, `claimCommand` of `@erp/db`, `principalOf`, `by-keys.ts`, `writeOrigin`, `mapLead`, the secret box, `isTimeZone`, `normalizeValue`.

Provides: (`packages/server/src/advertising/leads/write.ts`)
- `writeReceipt(db: TenantDb, receiptId: string, ctx: LeadContext, now: string, seams?: WriteSeams): Promise<WriteOutcome>`
- `parkReceipt(db: TenantDb, actor: Actor, { receiptId, reason: WaitReason, code: string | null, now }): Promise<boolean>`; false: no such open receipt
- `LeadContext { binding, roleId, country, unnamed, timeZone }`; `WaitReason = 'unbound' | 'role' | 'billing' | 'required'`
- `WriteOutcome`: `{ outcome: 'done', typeId, recordId: string | null }` (null: made, then deleted by somebody), `{ outcome: 'again', afterMs }`, `{ outcome: 'waiting', reason, code }`, `{ outcome: 'skipped' }`
- `WriteSeams { before?(step), after?(step) }`, `WriteStep`, `LeadWriteError`
- Test support in `leads/support.ts`: `writeObjects`, `writerRules`, `WRITER`, `OTHER_WRITER`, `leadBound`, `inquiryBound`, `INQUIRY`, `LEAD_MESSAGE`, `ownField`

For TADIS12b:
- Events: `advertising.lead.{writing,fixed,released,waiting,ended,received}`; only `received` is meant for others.
- An error is to be tried again. Its text is a step, a class and a code, so the cause has to be found from those.
- The receipt is locked before `writeOrigin`; `recordOrigin` takes the same place in `finish`.
- Q41.1627 wants the order of `record.created` and `advertising.lead.received` in `docs/HOWTO.md`. That file is in neither brief's "Owns", and it is not written yet.

Known limits, for the reviewer:
- A found record deleted in the moment between the finish reading it and its commit, with `origins.clean` not run before the commit: the receipt ends `done` on that record, as if the deletion had come just after the finish, and `origins.clean` then empties it. The lead goes with the old record. Closing this needs a lock on the record, which the store does not offer. With `origins.clean` run in that moment, the lead gets a new record (tested).
- "At most 10 minutes" counts from the other receipt's last write, so a run that keeps being tried again begins them anew.

Deviations:
- `packages/server/test/advertising/leads/support.ts` is changed (added lines only): what both test files need.
- A receipt that waited, or hung for 10 minutes, gives up a new id that was never written and looks for the person again; Q41.1627 step 3 says every repeat uses the ids. Otherwise two leads of one person could make two records.
- A record written before the binding moved to another type is finished there; when the role cannot read that type, all answers go to `left_box`.
- A create the store refuses for another reason than a missing field (a rule, a second refusal) waits as `required` with the store's code, the closest of the four reasons.
- `write.ts` has 845 lines against an aim of about 770 for the step. It was not cut, because TADIS12b owns and changes the same file.

Skipped: none.
