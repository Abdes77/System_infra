# Review: T14F, merge of main b97228fce (23 December 2026)

**Approved.** Merge commit 4d0c750e9 keeps the work of both sides. I found no hole in tenant isolation, permissions, hidden or locked fields. One branch had no test; I added one. No product code was changed.

Frozen files, both reviewed:

- `docs/contracts/configuration.md`: **approved**. §2.3 holds main's text (field tags) and T14F's words (`type` may be `legalEntity`).
- `docs/contracts/records.md`: **approved**. All 10 edits of T14F and all 10 of main are in it.

## Read and run

- Read: the merge's own decisions (`--cc`, `--remerge-diff`), the import and export code, the job, `imports/start.ts`, the scheduled-import code, the record history, the audit details, the print code, the schedule test.
- Run: 150 test files around the type (contract, matrix, print, blocks, builder, config, AI: 3,255 passed, 1 skipped) and 48 around imports, jobs, csv, money, audit and isolation (756 passed). `typecheck`, `lint` and `check` pass. The full verify, the browser suite and the KPIs were not run, as asked.

## What was checked

1. **Nothing dropped.** For each of the 20 files both sides changed, every added or removed line of each side was looked for in the merge. In the code, only lines the merge rewrote on purpose differ, and each still does its work. `docs/acceptance/k3-vs-base.json` is T14F's reading, as each acceptance overwrites it.
2. **Export.** The codes are read with the handle of the rows. A hidden company field has no column and no value.
3. **Import by a match field.** Cells become ids before the lookup and the comparison. A foreign company, by code or id, is `unknown_entity`, as a random value is. A company as match field is `match_unusable` in the definition, at the start and in the job.
   - `storedBefore` reads the history through the importer's own store: the record must be readable, hidden fields are removed, and the tenant is the store's. It only decides between `archived_entity` and no error, so it tells nothing new. Cost: only after a crash, only for an overtaken row with an archived company, one page a row, so at most one slice of rows a run.
   - Dry run and job use the same check (`dryRowOf`, `dryCheck`).
4. **Other ways in.** Scheduled imports go through the same job. Audit details and the audit export cut values with the reader's access. Server PDFs load company names only for rows the export store gave. Generated tables, AI builder help, inbox and schedule have no list of field types that misses this one, and write through the store.
5. **Contracts.** The manifest matches. The hashes in the two merge lines are those of the two parents. The rewritten line of 22 December for `docs/contracts/configuration.md` is true: that file was main's bc12d6c5… plus T14F's words only, and TS10A's merge line names the same parent. HOWTO allows it: a hash can be a merge parent once, anything else is a change with its own record and review. This is that review.

## Sabotage (12 faults, each restored)

- Caught (10): codes read from the request's database; a company allowed as match field; an overtaken row checked without companies; history ignored; every archived company taken as held; cells not resolved in the job; unknown ids let through; hidden fields exported; no overtaken check; default formulas left out.
- Not caught, no fault: a locked cell kept by `resolveEntities`. The store and the dry check drop it again.
- Not caught, a gap: the job reading companies only when the file has a company column. See finding 1.

The new tests build their own data. No skip, retry or longer limit for a test was added, and none was weakened; the two new files give only their set-up hooks 120 and 180 seconds.

## Findings

1. **Low, repaired: missing test.** For a file without a company column, a required company field the importer may not write, and a run that starts over, nothing proved that the default company is known. Without it the row is wrongly `forbidden`. New case "knows it also for a file without a company column" in `packages/server/test/import-schedules/match-legal-entity.test.ts`; it fails with the fault and passes without.
2. **Low, left: a missing message.** `storedBefore` accepts any of the record's newest 25 visible changes. If the record gave the archived company up before this import, a run that starts over after a crash does not repeat the `archived_entity` error of that row, and `failed` is one lower. Nothing wrong is written. Read in the code, not tested. An exact answer needs the version before the later row's write.

## "TSCH attack 10" (`packages/server/test/isolation/schedule.test.ts`, line 820)

Older, not from this merge, so not repaired. The test world books the first free slot, which starts at the next full or half hour. `schedule.bookings.upcoming` gives only bookings that start from now on. When a full or half hour passes between the making of the world and this case, the booking has begun and is missing. With the clock of `upcoming` moved half an hour ahead, the case fails at the same line with an empty list. The booking of the world and the assertion were the same before the two sides parted (869ea4c4d). The merge takes main's copies of the test and of `world.ts` unchanged; main's world makes more data, which can only make the time between a little longer. I did not see the time of the one failure. A repair would book a slot of a later day in `seedSchedule` (`packages/server/test/isolation/world.ts`).
