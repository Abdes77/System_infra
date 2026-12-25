Verdict: APPROVED, by reading only: no MUST; two SHOULD that no user can reach yet, because nothing in the app calls the assistant's run or card path so far.

Independent review of two merges on `claude/final-build-t15d-f`. No test, typecheck, lint, check or database query was run and no tracked
file was changed. The only thing executed was a small script that loads `packages/db/src/tenant-tables.ts` and counts it.

# Reviewed commits

- `9bb3cf5b6207a03254e6b17b04af39a5054326d9`: chain F's repairs 23 and 25. Parents `f3ee2cbbb6516cebf7a51652edd8cbde720da343` and
  `9ad63bf89d41d2f252a04671b5441a3a82f712e1`.
- `6b29a845dc22316a233f936e0a13c58349382d3d`: TAS8 and the period rows. Parents `9bb3cf5b6207a03254e6b17b04af39a5054326d9` and
  `4cfe39f737d03c533742275f7ff6642811c2a940`.
- Merge base of both: `67c333883bac64b821d6bb8af80b5030eb5450c0`.

HEAD moved during the review to `51884b8fe16c4b0a60b49a3293e57bf500c01123` (merge of main). Its tree is identical to that of `6b29a845d`
(`c0aaab41e18f48042598c4887154fc42ae513cd3`), so the verdict holds for it too. The uncommitted new case in
`packages/server/test/assistant/run.test.ts` is not part of the verdict; I read it and it asserts the right thing.

# MUST

None.

# SHOULD

S1. `packages/server/src/assistant/rules/records.ts:83` (`recordCard`): the card shows a value for a system column of a document, which the
save then drops.
- The card is hidden for a field that is read-only for the caller or numbered by the store, because "the save drops the value ... so a card
  of it would promise too much". The system columns of `packages/records/src/model/typed-tables/invoicing.ts` (`status`, `total`,
  `posted_at`, `paid_amount` and others) are dropped the same way (`dropSystem`, `packages/records/src/store/write.ts:590`), but the card
  does not know them.
- Scenario: "set the status of this draft invoice to posted". The card says "Status: posted", the person confirms, the store drops the
  value, writes an empty patch with a new version and answers success. With a permit the same happens unasked. The invoice stays a draft and
  nothing is posted, so no guard is broken; the person is told something untrue about a financial document.
- `checkWrite` would refuse it (`read_only_field`), but only the older proposals path (`packages/server/src/ai/actions.ts`) asks it.
- Smallest repair: mark such fields in `type()` of `packages/server/src/assistant/names.ts:130` (with `isSystemField` on the type of
  `ctx.schema`; it needs an export in `packages/records/src/index.ts`), hide the card for a marked field as for `autoNumber`, and keep
  marked fields out of what a permit can name. One case in `card.test.ts`. Do it before the chat calls `runAction`. Computed fields are
  dropped the same way (`dropComputed`) and have the same gap.

S2. `packages/server/src/assistant/rules/finance.ts:15-30`, `card.area` and `card.through` in both catalogs: the lock card does not say what
the lock does, and shows the area as an internal word.
- The person reads: "Lock a period: Legal entity ..., Area all, Closed up to and including 2026-01-31". The company and the day are there.
  That nothing dated up to that day can be posted stands only in `about`, which the model reads and the person does not. `all`, `ledger`
  and `inventory` are stored codes, in English in every language; "Area all" does not say that sales, purchases, inventory and ledger all
  close. The day is shown as raw text because the row has no `type: 'date'`.
- Scenario: a person asked to "lock January for sales", the model sends `all`, the person confirms "Area all", and purchase invoices of
  January can no longer be posted. It can be undone with `reopen`.
- Smallest repair: a `card` of its own for the two rows: the area by a catalog word ("All areas"), the day with `type: 'date'`, and for
  `lock` one line such as "Nothing dated up to this day can be posted". An area without a word is shown as it is.

# MAY

- M1. `finance.periods.reopen`: the card shows the new day but not the day the books are closed to now, so it does not say which months
  open. `old` on the day's row would say it (`periodLocks`).
- M2. `packages/server/test/assistant/grounds.test.ts:279` seeds a lock only, so `reason` is always empty in the output that case looks at.
  A reopened lock beside it would cover the one free text of the answer.

# The four questions

**1. The three rows.** Right, apart from S2.
- `periods.list`: `read`. Any member with the feature `finance.periods` may call it; it has no grant
  (`packages/api-contract/src/contract/finance.ts:48`). The output is the company's id, area, day, reason, version and the list of areas. A
  legal entity is no record of the record store, and no value is read from a record. `reason` is free text an admin typed for the lock; it
  could quote a record, but every member with the feature reads it through the same procedure. `none` agrees with the rule in
  `docs/HOWTO.md` and with the tax rows beside it.
- `periods.lock`: `always`, `once`. Right: `expectedVersion` is optional, so a repeat after a reopening would lock again.
- `periods.reopen`: `always`, `safe`. Right: the version is required, so a repeat is a conflict.
- `ids`: `legalEntityId` is the only id. Its name comes from `money.context` (feature `core`, any member), which also lists archived
  companies, so locking one has a card. A foreign company hides the card. `expectedVersion` is left off the card on purpose.
- `about`: true, and each under 160 characters. Labels and titles exist in both catalogs; `actions`, `card` and `statement` are equal in
  the two files.

**2. The counts.** Counted from the file: 72 keep, 60 restore, 2 counter, 5 transient, 7 guard, 146 in all. 72 less the change log and feed
epoch (2) and the payment tables (3) is 67. The seven guard tables are the ones the test names, in that order. The test is right.

**3. The silent merges.** Nothing is lost. For each of the seven files, every line either parent added since the base stands in the result,
and no line either parent removed came back.
- `packages/server/src/billing/events.ts` was changed by chain F only and is byte for byte theirs; `tenant.ts`, `tenant-tables.ts`,
  `export-columns.ts` and `features.ts` hold the additions of both.
- `packages/server/src/testing.ts`: TAS8's `assistant.` prefix rule and the track's exclusion of `finance.periods` both stand.
- The other files both sides changed were checked for lost additions too, with none found: the contract test, `client-role.extras.json`,
  `tenant-rows.ts`, both catalogs of `packages/i18n`, `i18n.test.ts`, the billing matrix, `docs/DECISIONS.md`, `docs/KPI_LOG.md` and
  `autobuild/FINDINGS.md`.
- `tools/contract-frozen.json`: the four hashes of `docs/contracts` equal the sha256 of the files in the merge.

**4. A write without a question.** Not on a posted document, its lines or the tax rows.
- `records.create` and `records.update` can run unasked with a permit, on a typed document table too. What gets through is what the user
  may do by hand: create or change a draft and its lines.
- The path goes through the store: `runAction`, `callAsUser`, the gate, the ordinary handler (`packages/server/src/procedures/records.ts`),
  then `store.create` or `store.update`. It does not call `checkWrite`, and need not for safety: the store refuses on the locked row in the
  same transaction. `refuseSystemRows` refuses types only the system writes (`write.ts:342`, `587`), `refuseFixed` a document that is not a
  draft and a line of one (`write.ts:535`), `checkParents` a new or moved line (`write.ts:403`, `541`), `dropSystem` the system columns. The
  guard triggers of migrations 1510 and 1515 hold the same in the database.
- `records.remove`, `periods.lock` and `periods.reopen` are `always` without `covers`: `decide` answers `ask`, and `runAction` refuses them
  with approval `permit`.

# Not checked

- Whether typecheck, `pnpm verify`, the assistant tests, the check `assistant-actions` and the restore and export tests pass on this tree.
- The insides of TAS8 and of repairs 23 and 25 (sentence reading, permits, reactions, payments, connectors): only what the merge touches.
- The live database: the counts are the manifest's; that the catalog has the same tables is what `tenant-tables.test.ts` proves.
- The order in which migration 4600 and the 151x migrations are applied on an existing database.
- The quality of the test-language file `ar-XB.json`, beyond the lines being there.
