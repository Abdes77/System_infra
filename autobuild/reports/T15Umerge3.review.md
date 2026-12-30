# Review of T15U's merges of T15I and of main (M1, M2)

Independent review by an agent that did not see the work, 25 December 2026. Read only: no test, database or server was run,
so whatever this report says of a test result is read from the code.

- M1 = `13a93bf41` (parents `f11d82b63` T15U, `757f40282` T15I with T15D and main `dc560ea14`).
- M2 = `b34139be8` (parents `13a93bf41`, `67c333883` main).

## Compared

- `git show --remerge-diff` of both merges: every conflict in `packages`, `tools`, `docs/contracts` and `docs/acceptance`.
- A script over every file both sides changed: the lines a side added since its merge base that the merge does not have.
- The four contracts word by word against T15U, T15I and main; the frozen hashes against the files (54 of 54 match).
- By reading: restore (`swap.ts`, `replay.ts`, `versions.ts`, `deleted.ts`), `links.ts`, `history.ts`, `counts.ts`, the
  export columns against the migrations, the jobs, the tax provider code, and the tests that hold these.

## Findings

### MUST 1. `tax_provider_accounts` is outside main's rule for restored versions

`packages/server-admin/src/restore/versions.ts:48-74`, `packages/server-admin/test/restore/swap-support.ts:381-401`.

The table is `restore` in the manifest, has a whole-number `version` outside its key, and its key is `(tenant_id,
legal_entity_id)`. That is exactly the kind of table KR3-1 and KR3-21 (docs/DECISIONS.md) are about. T15K's
`tax_entity_settings` and T15I's `invoicing_settings` were entered; T15U's own table was not, because its branch had no
`versions.ts` before M1. Nothing conflicted, so nothing showed it. `versionedTables` reads the catalog, so the swap does raise
its rows, but:

- **Product.** An account stored after the restore point is taken away by the restore and leaves no empty form. The next
  `finance.taxProvider.set` begins again at version 1. A page still open from before the restore, holding version 1, then
  passes `expectedVersion` (`tax-provider-accounts.ts`, `setProviderAccount`) and replaces an account its user never saw.
- **Tests.** `swap.test.ts` fills every `restore` table (`FILL_RESTORE`), so the swap's entry names `tax_provider_accounts`
  and `expectRaised` (`swap-support.ts:435`) compares it with a list that lacks it; `expectRestored` compares its `version`
  too. Both should be red. The case "every restored table with a version and a fixed key has an empty form or a reason"
  cannot see the gap, because it asks only about the tables of `VERSIONED`.

Repair: add the table to `VERSIONED` and give it an `EMPTY_FORMS` entry. `account_ref` is `not null` with a form check, so the
empty form needs an additive migration that allows null, and then `accountIn`, `getProviderAccount` and `setProviderAccount`
must read such a row as "no account, version n", and `providerAccount` (the tax engine) as null. `takeEmptySettings` and
`record-version.test.ts` need the case the two other tables have. A line in `HARMLESS_KEYS` would not be true here: the save
does carry a person's choice over one they did not see.

### SHOULD 1. The guard that let MUST 1 through

`packages/server-admin/test/restore/record-version.test.ts:755-774`. The case takes its tables from the hand-kept `VERSIONED`.
Taken from `TENANT_TABLES` (kind `restore`) through `versionedTables`, it names a forgotten table directly.

### SHOULD 2. M1 does not parse on its own

At `13a93bf41`, `packages/server/test/isolation-inputs/finance.ts` lacks the closing brace of `lockOf` and
`isolation-inputs/types.ts` the opening `/**` before `usEntityId`. M2 repairs both, and the head is right. Nothing to change;
say it in the merge's note, so that nobody bisects onto M1 or takes it as a base.

## Judged in order

- **Swap and guard tables.** The order is right and both checks are needed. `guardsChanged` compares with the snapshot under
  the exclusive records lock, which stops every writer of the app. `lockedGuardPrints` then waits for a writer that takes no
  records lock (the migrator, a raw connection) and `guardTableRewound` compares what it found with the staged rows; a row
  inserted after the prints shows in the count of deleted rows. No change falls between them: one that commits after the first
  look is in the prints or in the count. The rows are locked after the records lock and by id, so no app writer can be the
  other side of a deadlock; the migrator can, and `swapOnce` tries again on 40P01.
- **After the comparison.** `keepDeleted` writes `records` or `records_v2`, `record_versions`, `record_links`,
  `record_unique_keys`, `search_index`, `file_objects` and `computed_fields`; `keepComments` writes `comments`. None is a
  `guard` table. `raiseVersions` gets the `restore` kind only (`versionedNow`).
- **`planOf`.** The result is T15D's order with main's `target.cascade`. With no holding field `cascade` is false, so the
  prune branch is reached as in main. A record outside the list is emptied, never deleted. A line's parent field is still never
  emptied, and posted documents are still not found (`notFixed`).
- **Typed document tables in `deleted.ts`.** `countDeleted`, `deletedToKeep` and `rulesUnderWay` read the json record table
  only, so they miss `rt_invoice*`. It does not matter for deletions and changes: any difference in those tables since the point
  refuses the restore. One narrow case is left: a draft that points at a kept deletion through a tenant's own `cascade` field
  while the rules' job still waits is emptied instead of deleted. That is the safe side, and no shipped field does it (the only
  cascades of the template are line and tax row to invoice). A link of a posted invoice to a kept deletion queues a job that
  finds nothing to do. `fieldsWithValues` handles typed tables (`tableOf`, `extra`).
- **`history.ts`, `index.ts`.** `lastDeletes`, `carryDeletes` and `writeVersions` are whole; the exports are the union.
- **Export columns.** The nine tables' lists have every column of their migrations (1511, 1512, 1514, 1516, 1520, 1521, 1541,
  1542), and none needs leaving out: `account_ref` is a public id, `content_hash` and `sha256` are hashes of plain data,
  `command_id` is kept for other tables too, and the `_by` columns are member ids as everywhere in the list. `EXPORT_RULE`
  stays, since nothing was taken out.
- **`invoicing.recalc` as `records`.** Right: a derived value like `formula.recalc`; it spends nothing and asks nobody outside.
- **Manifest and counts.** 149 tables, none twice: 63 `restore`, 71 `keep`, 8 `guard`, 5 `transient`, 2 `counter`. The test
  says the same (66 `keep` beside the feed's two and the three of payments).
- **Other unions.** `client-role.extras.json` (257 lines, none twice, none of a parent missing), `schema/tenant.ts`,
  `features.ts` (103 keys, in the order of the contract's test), `testing.ts` and `billing/support.ts` (all three part 15 keys
  left out of the helper plans), `isolation/world.ts`, the api-contract and `matrix.test.ts` are whole.
- **Main's new rules in this track's code.** No stored limit is read (the run and attempt limits are constants), so "0 means
  none" has nothing to apply to. The track registers no job yet (`runDueWaits` has no caller); the job of a later step must
  name its account. `finance.taxProvider.get` is `read`, `set` is `change`, and neither is `lockExempt`, so an unpaid account
  is refused the change. That is right.

## Frozen contracts

Each file was compared with both parents of M2, and `tenancy.md` with both of M1 too. Every replaced passage is one side's
newer text with the other side's addition kept.

- `docs/contracts/configuration.md`: approved. Main's text whole (branches with `action`, the turn of writers, `lastFields`,
  rollback rules); T15D's `invalid_storage` for `mapAll` tables is the only addition to it.
- `docs/contracts/permissions.md`: approved. Main's text whole (branch actions, the six role variables, `covers`, "a whole
  number of 0 or more"); §6.2 says eleven importers, and `system-importers.allow.json` has eleven.
- `docs/contracts/records.md`: approved. Main's `action` and `beforeWrite` stand beside T15D's registry of typed tables, the
  new causes of `invalid_storage`, `invalid_column` and `invalid_options`, and the system writes.
- `docs/contracts/tenancy.md`: approved. §1.4 names both `tenant.invoicing_payments` (T15I) and `tenant.invoicing_tax_waits`
  (T15U); main's changes to the network policy, company sign-on and `close_tenant_writes` are whole.

**The record lines in docs/DECISIONS.md.** The five new merge lines name the hashes the parents really have. The four rewritten
ones are right: configuration `f3148995` and `5f679dee`, records `e257a7f4`, tenancy `936b80cc`. The texts of all four and of
their parents were found in git; each is the union of the two files it names, with no clause of its own. The merge line of main
that each reason gives does name the shared parent.

## Documents

Nothing of main is lost. The only line of main missing from the seven large documents is the count sentence of
`docs/OPEN_QUESTIONS.md`, rightly 102 now (main's 96, C15I-1 and C15U-1 to C15U-5). The rest that differs is T15D's own: its spec moved to
the archive, its K3 reading, and `legalEntity` in design part 40. `autobuild/kpi.json` and `docs/acceptance/suites.json` keep
main's readings; the count of tenant tables in them is main's until K1 runs again on this head. M1 left out T15I's working files
under `autobuild/side` and kept T15U's plan, spec and state, as a track's merge should.

## Not proven here

The restore suites (`packages/server-admin/test/restore`), K1 and `pnpm verify` must run on the repaired head.

Verdict of the first reading, at `b34139be8`: changes needed (MUST 1). The verdict that counts is at the end.

## Second reading: the repair (`28879402a`)

Read against `b34139be8` by the same reviewer: the code, the tests and the last lines of docs/DECISIONS.md. Nothing was run.

- **MUST 1 is repaired.** Migration `1543` only drops `not null` from `account_ref`; the check of its form still holds for a
  value. `EMPTY_FORMS` has the table with its key and the one column that has no default (`provider`), so the insert of
  `leaveEmptyForms` is complete, and the step that follows raises the row above the version held. The Drizzle schema agrees.
- **Readers of `account_ref`.** `accountIn` is the only SQL that reads it. `providerAccount`, for the tax engine, answers null
  for the empty form; `getProviderAccount` answers a null account with the row's version; `setProviderAccount` refuses 0 and
  the old version, writes over the empty form, counts on, and its audit row says null before. The contract's answer was
  nullable already. `tax-transaction.ts` takes the account from the invoice's facts and refuses a null one. The export names
  the column and writes a null as it is.
- **SHOULD 1 is repaired.** The case takes the `restore` tables from the manifest and asks the catalog which have a version,
  in both record layouts, so a forgotten table is red. By the column lists of `export-columns.ts` the result equals `VERSIONED`
  (`config_versions` and `record_versions` have theirs in the key).
- **SHOULD 2 is noted** in docs/DECISIONS.md.
- **Tests.** The restore case shows the row gone empty at version 2 where 1 was held; `tax-provider.test.ts` shows both old
  versions refused and the next save at 3. `takeEmptySettings` fails for a row that holds an account.
- **`export-secrets.test.ts`.** `invoicing_tax_waits.content_hash` in the list of harmless names is right: a hash of a draft
  that is in the archive. The first reading judged the column and missed that this list had to name it.
- No frozen contract or frozen test changed.

### SHOULD 3. Three texts still say that the version is 0 while no account is stored

`packages/api-contract/src/schemas/finance.ts` (`taxProviderAccountSchema.version`), `ProviderAccountSetting.version` in
`packages/server/src/finance/tax-provider-accounts.ts`, and the row of `taxProvider.get` in docs/ARCHITECTURE.md. After a
restore the account can be null at a version above 0. A screen that sends 0 whenever `accountRef` is null would be refused for
ever, so the texts should say: send the version that was read. `docs/design/part-15.md` still has `account_ref` as `not null`.
Text only; it does not hold the merge up.

Still to run on this head: the restore suites, `tax-provider.test.ts`, `export-secrets.test.ts`, K1 and `pnpm verify`.

VERDICT: approved
