VERDICT: PASS

# Review of TLFCS22: the import with little power, and removals honoured

Two findings were repaired; none that is open stops the step.

## Run, with results (after the repairs unless it says otherwise)

- `pnpm test tools/finder tools/kpi/test/finder-catalogue.test.ts`: 415 passed before the repairs, 418 passed (20 files) after.
- biome on `tools/finder` and the KPI child: no fixes. `env-example`: ok. `pnpm check:licences`: ok, 814 packages.
- `node tools/verify.mjs --only typecheck`, `lint`, `check`: exit 0 each; `check` once more after the last document change. The full verify was not run (the track session does).
- `tools/kpi/finder-catalogue.mjs`, part `kill`, 2,000 places, readings into a scratch folder: 0 of 67 files differ after 20 kills, 0 times ready too early.
- Own scripts, removed afterwards:
  - **The policy of docs/HUMAN_TODO.md, read out of the document and evaluated for every command sent**, through the whole command signed in as `erp_finder_import`, with a missing file answered 404 and then 403: first import into an empty bucket, second release, activation, clean. All end with 0; the only refusals are the probe's own and, in the 403 case, missing files of the catalogue. The canary, a tenant's file and the marker stay.
  - Six other policies (`StringLikeIfExists`, an empty prefix, the whole list, reading everything, no list, no rights): each ends with 1, no file and no row written.
  - The owner's address with `role`, `session_authorization` and `options=-c ...`: the server refuses (42501). A superuser's address with the last two still shows its own `session_user`, so the command refuses it.
  - The real `httpfs` fetched, compared and loaded: the path hashed is the path loaded, in the run's own folder; the only extension not built in.
  - A hostile release (300 rows of 4,000 sources with names of their own) with removed places that are also closed, unsure, unknown, wrongly licensed or twice: the sums hold, 50 names shown, report 3.8 KB, 2.0 GB peak with the writing of the file, 31 s. `Meta`, `meta` and `META` are one dataset.
  - 400,000 random texts through `cleanName`: about 21,000 to 25,000 bad before the repair (by a slightly wider test), 0 after.
  - The lookup query of the RUNBOOK on a local file, with the package's engine: it runs.

## Read

The brief, the database part of TLFCS21 with migration 3902, the whole diff of this step and its new files, `lock.mjs`, `env.ts` and `migrate.ts` (connection), the driver's parsing of an address, items 2.11 to 3.2 of HUMAN_TODO. Of AWS: GetObject (404 with `s3:ListBucket`, 403 without), conditional writes (`If-None-Match` needs `s3:PutObject` only; 412; a delete marker counts as absent; 409 may be tried again), IAM condition operators (a key that is absent does not match, with `IfExists` it does), the S3 example policies and walkthrough. The builder's report last.

## Findings

1. **Medium, repaired. A key that may list with an empty prefix passed the probe** (`tools/finder/store.mjs`, `proveLimits`). AWS treats `prefix=` as a condition key that is there and empty, unlike no prefix, and its own example policies allow `s3:prefix` `""`; without a condition on the delimiter that lists every tenant's file name. A fourth question asks it. Tests: the new case for import and clean, and the exact list of questions. HUMAN_TODO's hand check, RUNBOOK and the decision line say it too. The recommended policy is refused there as it must be.
2. **Low, repaired. `cleanName` could make an address** (`tools/finder/names.mjs`): `http:://host` or a hidden character inside `https://` came out as a working address, and a second cleaning gave another text than the first, against its comment. Addresses are now taken out after the cleaning as well. Tests: two hostile names, and no address in any line.
3. **Low, repaired. HUMAN_TODO 39.TLFC-1** said "after item 2.11", but its first step needs the key of 2.12.
4. **Low, open. The probe cannot tell that the canary is missing**: a key that may read tenants' files but not list then gets 403 and passes. Documented; the hand check of 39.TLFC-1 has the same blind spot, so the canary must really be put there first.
5. **Low, open. Rights the probe does not see**: writing and deleting (TLFC-F6), old versions, single tenants' folders, a list allowed only with a delimiter. Now named in the RUNBOOK.
6. **Low, open.** A 409 on the marker's conditional write is not tried again; the run ends, and the next one goes on. An import (not a clean) at a wrong but empty bucket puts its marker there. Where S3 answers 403 for a missing file each missing file costs one more list.
7. **Low, open.** An address without a scheme (`user:password@host`) in an error without a code would be shown. No such error was found: the driver's errors carry a code, and then only the code is told; a setting without a scheme is refused by name.
8. **Low, open.** With more than 1,000 different hostile names, which of them are counted by name depends on the order of DuckDB's threads. Only `measured` and the report differ, never a file.

For TLFCS21: nothing needed.

## Callers followed

- `proveLimits`, `openFinderStore`: `places-import.mjs` (import and clean ask before the lock, the row and any file; a resumed run takes the same way; `--if-new` with nothing new and both dry runs touch no bucket). The KPI child opens a folder only. `probe.mjs` and `measure.mjs` open no store.
- `runImport`, `cleanReleases`, `checkOwner`: `places-import.mjs`, the KPI child, tests. Neither asks the probe itself: a new caller with a bucket would have to.
- `openRelease`, `loadHttpfs`, `NO_EXTENSIONS`: `places-import.mjs`, `import.mjs`, `probe.mjs`, `measure.mjs`. `fixtures/sample.mjs` opens DuckDB without them, but reads local files only.
- `toPlace`, `readRemovals`, `removalsOf`: `release.mjs`, `import.mjs`, the dry run, `invented/catalogue.mjs`, a reader's test. `cleanName`, `countName`: `release.mjs`, `places-import.mjs`.
- `t/finder-canary`: `packages/server/src/adapters/object-store.ts` lists and removes under `t/<uuid>/` only.

## Not verified

- No real bucket, hosted database or run of the workflow: S3's answers are from its documentation and a stand-in of mine. AWS does not say whether a missing file is 404 or 403 under a list right limited by prefix; both work.
- The three commit ids of the actions against their tags: this session has no access to those repositories. Only their form is tested.
- The hashes of `httpfs` besides linux_amd64; the publisher's licence spellings and the figures of `docs/research/finder-places.md`; an import of the whole real release with its memory and time.
- The files of TLFCS21 were read only where this step uses them.
