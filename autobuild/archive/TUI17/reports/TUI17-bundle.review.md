Reviewer: an independent Claude session that did not see the work (docs/REQUIREMENTS.md section 12).

# Review of the joins of the TUI17 bundle

Read first at c37075a6f, then at 41b18dd80 (adds dbf084aa4, a records-only commit of keeper-repairs-2 and keeper-repairs-6 458f41bda).

## Verdict: not sound, for one reason (F1)

The merges are whole: no line of main and no part's change is lost. The hand-written repair of the restore is right for `tax_entity_settings` but not sufficient for `tax_registrations`: after an earlier restore, the version of a removed registration is counted too low. The repair is small. With F1 repaired and reviewed, I see nothing else in the joins that stops the merge.

## Findings

**F1, medium, must be repaired: a removed registration is counted too low once the tenant was restored before.**
`packages/server-admin/src/restore/versions.ts:37` and the query `unnamed` in `liveVersions`; cause in `packages/server/src/finance/registrations.ts` (`removeRegistration`, `audit: heldBy`).
The count takes "a row has at most as many versions as audit entries". That holds only while versions rise by one from 1. A restore lifts every row to one number N without an entry per version. A row at N that is changed k times and removed had version N+k. `liveVersions` answers max(N, number of its entries), which is below N+k when its entries are fewer than that. The next restore can give the row a version a client already held with other content, so a stale `finance.tax.registrations.update` is accepted: the fault KR3-1 and KR3-18 exist to stop.
- Shown by a throwaway test (since deleted), run at c37075a6f; `versions.ts` and `registrations.ts` are the same at 41b18dd80. It wrote an applied entry with `versions.tax_registrations = 9` and a row at 9, made two updates and called the product's `removeRegistration`. `liveVersions` gave 9; the last version was 11. The restore entry was written by the test, not by a real restore.
- The three older tables are not hit: their removal names `detail.version`. Sources removed before KR3-18 were removed before restores lifted versions.
- The new test in `record-version.test.ts` covers only a tenant's first restore, so it stays green.
- `finance.tax` is off everywhere, so nobody is exposed today.
- Repair A, as `docs/HOWTO.md` ("its audit entry names the row's last `version`") already demands: add `version: row.version` to the audit of `removeRegistration`. Tried: the throwaway test turns green, and exactly one of the 24 cases in `packages/server/test/finance/registrations.test.ts` turns red ("create, update and remove: the audit member by member, the event, and no VAT number"), because it lists the members exactly. It needs the new member: an addition, not a weakening. A reader without `customize` still gets `{}` for this kind.
- Repair B, not tried: in `liveVersions`, count a row's entries after the tenant's last applied restore and add that restore's number.
- Either way add a case with two restores.

**F2, low: the text contradicts itself.** `docs/HOWTO.md` says the removal's entry names the version; the new line in `docs/DECISIONS.md` and the comment at `versions.ts:28-32` say this one does not and that counting is enough. Repair A removes the contradiction.

Nothing else was found in the joins.

## The repair, the other questions

- **The row of pack `zz`** harms no reader or writer found. The table's check allows it; there is no foreign key, so a row of an entity the restore took away is harmless. All three users (`settingsFrom`, `setSettings`, the applier `packs/tax.ts`) go through `rowOfPack`, which takes it as none: pack defaults, version 0. A save with 0 is accepted and `writeTaxSettings` counts the stored version on; a save with an old real version is refused.
- **`tax_vat_checks`** is `keep` and has no `version`: rightly in no list.
- **dbf084aa4** (`swap-support.ts`): `takeEmptySettings` takes out only rows the snapshot lacks, and requires every content column at its default. It does not hide a filled row. Read, not run.

## Files changed by more than one side

"Whole" means that every added line of each side is in HEAD and every line it removed is gone, compared by script. No line occurs more often than in the tip that has it most (that second check at c37075a6f only).

| File | Result |
|---|---|
| autobuild/FINDINGS.md, autobuild/FABLE_OWED.md | whole |
| docs/DECISIONS.md, docs/KPI_LOG.md, docs/BUILD_REPORT.md | whole; DECISIONS has the one new line of the join |
| docs/ARCHITECTURE.md, docs/HOWTO.md, docs/RUNBOOK.md, docs/THREAT_MODEL.md | whole |
| docs/OPEN_QUESTIONS.md | whole; the count is rightly 52 (50 in main, plus C59-1 and CACC-1) |
| autobuild/kpi.json | valid; K1's text replaced by the bundle's own reading (3,900 cases, 133 tables, 316 procedures) |
| docs/acceptance/suites.json | valid, whole |
| packages/builder/test/forms/settings-form.test.tsx, .../page-editor.test.tsx | whole; 58 tests green |
| packages/server/src/procedures/audit.ts and its test | whole: `versions` (restore) and the two tax kinds (T15K) |
| packages/server/test/billing-stage/matrix.test.ts | whole: `replyOptions` and the four finance reads |
| packages/server/test/isolation/world.ts | whole: the registration (T15K) and the wider fingerprint |
| packages/server/test/inbox/ai/kpi.test.ts | whole: the new reading of runs (repairs 2) and the month's quota in force (repairs 6) |
| packages/i18n/locales/en.json, ar-XB.json | whole |
| pnpm-lock.yaml | whole: `@erp/tax`, `@erp/formula`, `lucide-react` |
| tools/contract-frozen.json | whole; `check:frozen` ok |

Joins without a shared file:
- The restore's 429 `TENANT_BUSY` meets TUI17's "no answer, keep the id" rule (`attempts.ts`, `refusals.ts`): they fit.
- Repairs 6 and TUI17 both change `packages/server/src/inbox/ai`, in different files. The reply gate (`replyModeOf`) and the quota (`refuseAiCall` in `model.ts`) do not touch. With the month used up, `replyOptions` still says the AI is `on`, as it already does for the daily limit.
- Both tax tables are in `VERSIONED`; the tax suite `part-15.test.ts` is green under the new K2 configuration (24 tests, at c37075a6f).

## Main, tools/accept, deletions

- Every line of main that is gone was removed by a part (script, both heads).
- `tools/accept`: only minPassed 191 to 199 and 29 to 30.
- Two deletions, no rename: `autobuild/wip/restore-version.test.patch` and `.output.txt`. Repairs 3 deleted them; `record-version.test.ts` now stands in their place.

## Planted faults (at c37075a6f, all restored)

1. `SettingsForm.tsx`, the emptied optional value passed on as before: `settings-form.test.tsx` red, 4 cases, e.g. "an optional operand emptied again is no setting, and the other kind can still be chosen": `expected { …(4) } to not have property "recordId"`.
2. `procedures/audit.ts`, one line of each side taken out: `audit.test.ts` red, 2 cases. "shows a reader without customize nothing of them, in the list and the export": `finance.tax.registration.update: expected { region: null, scheme: 'vat', …(3) } to deeply equal {}`. "the counts of all record types together, for who reads all of every type": `expected { runId: 'r', versions: { …(2) } } to deeply equal { runId: 'r' }`.
3. `restore/versions.ts`, both tax entries taken out: `record-version.test.ts` red, 5 cases, e.g. "every table whose rows the product deletes for good is in `REMOVALS`" and "every restored table with a version and a fixed key has an empty form or a reason why not". Without the fault: 16 green.

A fourth, for repairs 6 (`refuseAiCall` misspelt in `workflows/steps/ai.ts`, meant for `model-callers.test.ts`), was planted and restored, but the test never ran: the database lock was not free.

## Checks run

At 41b18dd80: typecheck of `packages/server` and `packages/server-admin` without errors; `frozen`, `contract`, `imports`, `literal-text`, `quota-sites` ok. At c37075a6f also `migrations`, `db-access`, `record-tables`, `log-tables`, `no-eval`.

Two slips of mine: `tools/checks/run.mjs --help` started the whole check run instead of a help text, and `vitest list` ran once without the database lock. I did not see whether the latter touched the database.

## Not checked

- No test of any kind was run at 41b18dd80; nothing was tested of repairs 6 or of dbf084aa4.
- The inside of the parts, by order. Repairs 6 was read as a diff of its source, not of all its tests.
- No whole suite, browser test, K1, K2 or restore rehearsal.
- F1 was not shown end to end with two real restores and a stale save.

## Second reading: the repair of F1 (ec56f2b4a) and dbf084aa4


# Second reading: ec56f2b4a and dbf084aa4

## Verdict: sound

F1 and F2 are settled. No new finding that must be repaired. Together with the first report (`TUI17-bundle.review.md`), nothing I found in the joins stops the merge.

## F1: settled

`removeRegistration` now writes `version: row.version` beside the identity and the days (`packages/server/src/finance/registrations.ts`). `row` is the row read again under the tenant's entity lock, so it is the last version. It is a JSON number, which is what `liveVersions` asks for, so the exact version is counted, also after an earlier restore. This is the change I tried in the first reading, where my throwaway test turned green.

Entries written before this commit name no version; the count of entries still serves them, with the old weakness after a restore. `finance.tax` is off everywhere, so there should be none.

## F2: settled

The comment in `versions.ts`, `docs/DECISIONS.md` and `docs/HOWTO.md` now say the same.

## The changed tests

- `record-version.test.ts`: stronger. The registration is no longer an exception: like the other tables it is raised by 2 with no audit entry, then removed by the product. It has one entry and version 3, so counting entries gives 1 and the expected 4 is reached only through the named version. Without the new member this case must turn red (by reading).
- `registrations.test.ts`: stronger. The exact list of members has one more, `version: 4`; none was taken away.
- `swap-support.ts` (dbf084aa4): not weaker. Only rows the snapshot lacks are taken out, and each must be of pack `zz` with every content column at its default and no `updated_by`; a filled row fails. `version` and `updated_at` are not compared there; the version is held by `record-version.test.ts`.

## Who sees the new member

Nobody who should not. The rows have the kind `tax_registration`, whose set in `MONEY_SHOWN` is empty. `shownChanges` answers only members under `changes`; `version` stands beside it, so a reader without `customize` gets `{}`. `audit.list` and the export both go through `auditDetails`. A reader with `customize` reads the version in `finance.tax.registrations.list` anyway. The event of the removal is unchanged.
Low, optional: the case in `packages/server/test/procedures/audit.test.ts` holds create and update rows, no removal. The cut goes by kind, not by action, so the removal takes the same path.

## Records

`docs/DECISIONS.md` says the repair was "not read again by them". That was true when written; it is now read. The same line says rightly that no test makes two real restores with a removal between them; that stays open, low.

## Checks

Typecheck of `packages/server` and `packages/server-admin`: no errors. Biome on the changed code and the restore tests: clean. No test was run in this reading, as asked: the changed tests all need the database, so their result must come from the coordinator's run.
