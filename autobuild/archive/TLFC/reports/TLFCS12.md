STATUS: DONE

# TLFCS12: the import, with crashes

Verify: exit 0
1434 s, one full verify shared by TLFCS07 to TLFCS16 (board order 159) on git tree 577158519ce55ea74f7d519ea7aa32663a6814be, which holds the code of all ten; this step's files are unchanged since.

## Built

- `tools/finder/lock.mjs`: `withFinderLock`, `FinderBusyError`; also `lockWatch` and `FinderLockLostError`.
- `tools/finder/import.mjs`: `runImport`, `IMPORT_POINTS` (25 points), `OPEN_COUNTRIES` (that of `measure.mjs`, passed on).
- `tools/finder/test/database.ts` (`ownDatabase`), `tools/finder/test/{lock,import,import-crash}.test.ts`, `tools/finder/test/import-support.ts`.

Changed after the draft, against the final versions of the steps before:

- `put` and `clean` run at `read committed`: `withFinderLock` sets it on the connection it hands over, and `clean.mjs` works on that connection.
- An error of the connection itself, in a statement on the row, is `FinderLockLostError` with the code alone. An error of the first connect is still the driver's; `places-import.mjs` prints only its code.
- A file over 4 MiB in the place of a right one is replaced, and at the end it is named as changed, the index too.
- The reader of the app now also gives every place back, page by page, not only the counts.

Reused: `connect`, `createFromScratchTemplate`, `migrate`, `psql`, `openRelease`, `openFinderStore`, `packCountry`, `toPlace`, `writeParquet`, `inventedRows`. No new package. Nothing generic was built, so nothing was searched for (rule 14).

## Done when

`pnpm test tools/finder/test/lock.test.ts tools/finder/test/import`: exit 0, `Tests 72 passed (72)`. `pnpm exec biome check` on the seven files: no fixes.

- **Crash at each point**: "at <point>, in the first country and again in the last, ends the same", 25 cases, 0.11 to 0.30 s each. Two kills, then a run to the end: files, hashes and row equal those of an undisturbed run. In between the row is `importing` and activating answers `CATALOGUE_NOT_READY`. At `locked` a new release has no row yet: `CATALOGUE_NOT_FOUND`. Six more cases kill the import anew of a `ready` release.
- **The second run uploads nothing that was right, and replaces a cut file**: "sends nothing that is there, and only what is cut short, other, too large or gone"; the last run of every crash case compares what it sent with what was lacking.
- **Import beside import**: "the second ends at once and has written nothing". **Lock cut**: "a run whose connection is cut stops within the country", "a run cut at entry-before / ready-before cannot write the row, also when another has begun since".
- **Memory**: "300,000 places go through a heap of 128 MB, one file at a time", 5.0 s, limit 60 s. The store counts the packed files still in memory: fewer than 10 of over 120.
- **Two of five countries, then three**: "needs every open country". **A file removed by hand**: "is refused when a square / a region part / a postal part / a city part / an index is gone or changed at the end, and names it".
- **The release in use is the same**: a hook after every case of both import files compares its files and its row. In one case the test itself switches the release in use there and back, so the row's times are taken anew.
- **Read back through `createCatalogueReader`**: "is what the reader of the app counts in the same folder".
- **Three phases and full verify**: not run by this step in this tree; they run once for all steps afterwards.

The tests also turned red when the code was broken on purpose, in the draft before the changes above: no lock watch, entry not taken out, final check ignored, files collected, row of a cleaned release believed.

## Red in `pnpm test tools/finder`, outside this step

One run: exit 1, `Test Files 1 failed | 14 passed (15)`, `Tests 1 failed | 319 passed (320)`.

- `tools/finder/test/command.test.ts` > "takes the newest release of the list of the bucket" (TLFCS13, known, repaired there): `expected undefined to be 'ready'`.

## Deviations

- `tools/finder/test/import-support.ts` is not under "Owns". The three test files share it, and those of TLFCS13 use it too.
- `runImport` has two more optional parameters: `open` (default `openRelease`), through which the tests give JSON rows, and `log`. `onPoint` also gets the country and is awaited.
- The point in the middle of a file is told while `store.put` is under way; the test's store then leaves half a file under its final name, which is worse than the real stores do.
- An incomplete release is an answer: `state: 'importing'` with `report.missing` (countries) and `report.broken` (`{ country, key, found }`).
- The store of the memory test keeps the bytes of `index.json.gz` alone, because the check before `ready` reads it back.
- The lock is also asked for with every file and every 60 s, which the brief does not name.

## Not proven

- 6 GB for the US: only that the import holds one file at a time. Real kills are TLFCS17.
- The question every 60 s has no test; the 15 s limit has one with a set clock.
- No tsconfig covers `tools/`, so the typecheck phase does not see these files.

## For the reviewer

- A run that lost its lock can never write the row. One `put` already on its way may still land after another run has begun. With the same code the bytes are the same; with other code a `ready` release could hold one old file, which the reader refuses by its hash. There is no fence against it without conditional writes.
- Lock and states belong to one database: two databases must never share one bucket.

## Skipped

- No real bucket and no hosted database (never here). The first real run is item 39.TLFC-1 of `docs/HUMAN_TODO.md`; nothing to add there.
- Decision lines: `.tmp/decisions/TLFCS12.md`.

## Not yet done

- The independent review of this step.
