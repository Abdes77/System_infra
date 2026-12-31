STATUS: DONE

# TLFCS16: the monthly workflow, the notices, and the owner's lines

Verify: exit 0
1434 s, one full verify shared by TLFCS07 to TLFCS16 (board order 159) on git tree 577158519ce55ea74f7d519ea7aa32663a6814be, which holds the code of all ten; this step's files are unchanged since.

## Built

- `.github/workflows/finder-catalogue.yml`: by hand and on the 24th at 03:17 UTC. A first step names each missing secret, and every later step is skipped with a green end.
- `tools/finder/test/workflow.test.ts`: 11 cases.
- `tools/finder/licences/`: `CDLA-Permissive-2.0.txt`, `Apache-2.0.txt`, `NLOD-2.0.txt`.
- `THIRD_PARTY.md`: five rows and the section `## Open data` (38 lines added, none changed).
- `docs/HUMAN_TODO.md`: the last section, items 39.TLFC-1, -1b, -2, -3, -4 (19 lines added, none changed). No -5: TLFCS01 measured the whole release, not a sample.

Checked against the finished steps: the workflow's arguments against `tools/finder/places-import.mjs` (flags, `--clean` alone, no report file when no import began, so the summary step allows a missing one), the curl lines of 39.TLFC-3 against `register.ts` (50 hits, the `Accept` header) and the `Not confirmed:` of TLFCS14, the staff procedures against TLFCS15.

## Done when

- **`workflow.test.ts` passes; each rule broken once fails it.** `pnpm test tools/finder/test/workflow.test.ts`: `Test Files 1 passed (1)`, `Tests 11 passed (11)`. 23 changes of the workflow by hand, one at a time, each gave exit 1: a `push` and a `pull_request` trigger, another cron, another release default, `contents: write`, a cancelled run, another time limit, a step without the guard, a step before it, a name the guard forgets, a guard that ends red, an input and an event inside `run:`, an unquoted input, two ways of printing a secret, an activation, another tenant address, a `FILES_S3_` variable, a secret on the install step, another action version, an unknown flag, `--release` beside `--clean`. The file was restored (same SHA-256 before and after).
- **The guard's shell text with no variable set** (`env -i PATH=/usr/bin:/bin bash -e`):

  ```
  FINDER_S3_BUCKET is not set
  FINDER_S3_ACCESS_KEY_ID is not set
  FINDER_S3_SECRET_ACCESS_KEY is not set
  MIGRATOR_PLATFORM_DATABASE_URL is not set
  The import of the catalogue is skipped
  guard exit 0
  ```

  The workflow itself was not started.
- **Licences.** `pnpm check:licences`: `licences ok: 814 packages`. SHA-256 of each file, equal to the download from `spdx/license-list-data` v3.27.0:
  - Apache-2.0 `074e6e32c86a4c0ef8b3ed25b721ca23aca83df277cd88106ef7177c354615ff`
  - CDLA-Permissive-2.0 `4531a67d443284d93ffed0803df5b10634aff21c3d77e381f2d48af01d875868`
  - NLOD-2.0 `b1b06f8f7771ed8d4ee958d984ffe269f48ce18ff6719e4a8ca59e3c6ae84361`
- **`docs/HUMAN_TODO.md`** has the section; its commands are `pnpm finder:import` (in `package.json`), `gh workflow run`, `gh secret set`, `curl`, `aws s3api put-object` and `pnpm test:live files`; no key and no address of a real bucket.
- **Also run:** `node tools/checks/ci-workflow.mjs`: ok. `pnpm exec biome check --write` on the workflow and the test: no fixes.
- **The three phases and the full verify.** Not run for this step alone: they run once for all steps (board order 159).

## Deviations:

- `clean: yes` runs `pnpm finder:import --clean` instead of the import; the command has the two as separate forms.
- `FINDER_S3_REGION` is passed too, default `eu-central-1` (an optional fifth secret).
- The test also runs the two shell scripts with a stand-in `pnpm`, and hands what they pass to `placesImport`, which stops before it opens a database.
- The decision lines are in `.tmp/decisions/TLFCS16.md`, not in `docs/DECISIONS.md`.
- **For the orchestrator, not changed:** the brief gives the app's key only `GetObject` on `p/finder/*` (39.TLFC-1b). Without `ListBucket` on that prefix the storage answers a missing file with 403, which `readShared` reports as `store_failed` and not as null, so the reader would not say `catalogue_missing` for it. If that difference matters to a caller, the line needs `ListBucket` limited to `p/finder/*` for the app's key as well.

## Not proven

- The workflow on a GitHub runner, also the 6 GB of memory and 12 GB of disk that the largest country may take.
- `https://data.norge.no/nlod/en/2.0` (in `THIRD_PARTY.md`) was not opened. Foursquare's `NOTICE.txt` was not fetched: only the copyright line of `datasets.json` is quoted.
- The number 974760673 (the register's own agency) in 39.TLFC-3 is from the builder's knowledge, not looked up.

## Reuse and search

The secret gate and the action versions of `ci.yml`; `placesImport` of TLFCS13 in the test. No package added, nothing searched: nothing generic to write; the licence texts are the ones the brief names.

Skipped: every live run (bucket, hosted database, Norway's register): `docs/HUMAN_TODO.md`, 39.TLFC-1 and 39.TLFC-3.
