# TLFCS01 · Measure the release, and the report

## Outcome

Before anything is built we know what the open data holds: per open country (SE, FI, NO, FR, IE, GB, US, CA) the places, the
share with a website, with a telephone number and with a confidence of 0.6 and more, and the size of the packed files. The
program that counted is in the repository, DuckDB is an allowed tool, and two small count files feed the next steps.

## Read

- docs/design/part-39.md sections 1.4 and 17; autobuild/SPEC.md Q39.201, Q39.202 (first ten lines)
- tools/checks/pins.mjs, tools/checks/fixtures/pins/range/ (how a fixture proves a check), tools/checks/selftest.mjs
- pnpm-workspace.yaml (catalog and its comments), package.json (`devDependencies`); tools/fx/load.ts (the shape of a tool)
- docs/research/advertising-market.md, first 30 lines (the tone of a research document)

## Facts checked on 23 December 2026

- **The bucket is reachable from this machine.** One list request answered 200:
  `https://overturemaps-us-west-2.s3.us-west-2.amazonaws.com/?list-type=2&prefix=release/2026-12-16.0/theme=places/&max-keys=3`.
  It names `release/2026-12-16.0/theme=places/type=place/part-00000-…-c000.zstd.parquet`. (The line "Network" in the rules'
  environment is older.) Nothing more was read: that all 16 files can be read is not known. Reading is anonymous.
- `@duckdb/node-api` 2.0.1-r.1 (MIT, DuckDB 2.0.1) installs without an install script and runs here. `parquet`, `json` and `icu` are
  built in. **`httpfs` is not:** `install httpfs; load httpfs` fetches it from `extensions.duckdb.org`; that worked here.
  Reading the bucket through it, behind this machine's proxy, was not tried. Use `https://` addresses, not `s3://`: the
  environment holds placeholder AWS keys that DuckDB would sign with.
- Every version of the package is named `<x.y.z>-r.<n>`, and `pins.mjs` accepts only `x.y.z`.

## What to build

1. **The package.** Catalog line `"@duckdb/node-api": 2.0.1-r.1`, root `devDependencies` `"catalog:"`, lockfile by
   `pnpm install`, a line in `allowedMajor` of `pins.mjs` (`'2'`, with a comment: monthly import, `tools/` only, MIT). For the
   suffix add a small table in `pins.mjs`, `exactForms = { '@duckdb/node-api': /^\d+\.\d+\.\d+-r\.\d+$/ }`: this one package must
   match its own form, every other one `x.y.z` as before. Two fixtures prove that the check did not get weaker: a range on this package fails, and
   a suffix on another package fails. (Recorded in docs/DECISIONS.md already.) A test in `tools/finder/test/duckdb-only-tools.test.ts` fails when
   a file under `packages/` or `apps/` names `@duckdb/`.
2. **`tools/finder/measure.mjs`** `--release <r> | --source <folder of parquet files> [--countries SE,FI,…] [--out <folder>]`, aggregates only. First
   `DESCRIBE` on one file; the real schema goes into the report. Fields expected: `id`, `names`, `addresses`, `websites`, `phones`,
   `emails`, `taxonomy`, `basic_category`, `sources`, `confidence`, `operating_status`. The country is that of the first address.
   Counted per country: places; with a website; with a telephone; confidence >= 0.6; all three rules of the import together (confidence,
   not closed, datasets); packed size, estimated by gzip over the fields of a catalogue place in lots of 5,000 on at most 200,000 rows
   and scaled up (say so). Also the counts per dataset of `sources`, and per `taxonomy` value with its hierarchy.
3. **The reading.** Try the real release: through `httpfs`; else file by file with `curl` into `.tmp/tlfc/overture` (16 files, about 815 MB
   each, 59 GB free: aggregate, delete, next). In the background, at most 90 minutes in all, only the columns needed, `memory_limit`
   8 GB. If a part of the files could not be read, the figures are of the files read, and the report says which.
   If nothing can be read: the documented sample, `tools/finder/fixtures/sample.mjs` (invented rows, seeded, at most 2,000), and every
   figure of it is labelled `sample, not a measurement of the release`. Never mix the two. Raw rows are never committed.
4. **Results.** `tools/finder/measured/places.json` (`{ release, source: 'release' | 'sample', filesRead, readAt, countries, datasets }`),
   `tools/finder/measured/taxonomy.json` (value, hierarchy, places in the eight countries), and `docs/research/finder-places.md`: headings
   `## Source`, `## Per country` (table), `## Datasets`, `## Categories`, `## Schema as found`, `## Not measured`. `## Source` has a line
   `- Kind: release` or `- Kind: sample`. A country with a website for fewer than a fifth of its places gets the sentence
   `Fewer than a fifth have a website: <cc>` and a line under `For the chain session:` in the step report; the track goes on.
5. **`tools/finder/datasets.json`**: `[{ "dataset", "licence", "take": true|false, "note" }]` for every dataset found and every one the page names for places, licences from
   `https://docs.overturemaps.org/attribution/` (it answered 200) with the day read. AllThePlaces is `take: false`. A dataset
   whose licence cannot be established is `take: false`.

## Owns

- tools/finder/measure.mjs, tools/finder/fixtures/sample.mjs, tools/finder/datasets.json, tools/finder/measured/**, tools/finder/test/{measure,duckdb-only-tools}.test.ts,
  docs/research/finder-places.md, tools/checks/fixtures/pins/{duckdb-range,suffix-elsewhere}/**
- Shared files: package.json (one `devDependencies` line; TLFCS13 later adds one script line), and only this step in the whole track: pnpm-lock.yaml,
  pnpm-workspace.yaml (one line), tools/checks/pins.mjs

## Rules of this track

- What wins: design section 9 (quoted here), then `autobuild/SPEC.md`, then this brief. If the code differs from what this
  brief says about it, do the closest correct thing and write it under `Deviations:`.
- Tests use stand-ins only. Never run: the import against a real bucket or a hosted database, a hosted migration, a call to
  Norway's register. Such a command goes to docs/HUMAN_TODO.md. No key is printed or committed.
- `pnpm check` refuses the words company, companies, contact and deal in code and strings of `packages/*/src` (JSON files
  are not read): write `business`, `legal_person`, `approach`.
- The database `erp_test` is shared by every test file. A test that commits a row in `platform.finder_catalogues` or
  `platform.finder_changes` there holds the lock of `packages/db/test/finder-catalogue.ts` (made in TLFCS05) for that one case,
  at most 1 second; better is a transaction that is rolled back. Tests of the import use a database of their own.
- Test limits are vitest's own: 5 s a case, 10 s a hook. Everything runs two to three times slower in a full verify, so plan for
  at most 2 s; only the creation of a database may set its hook's timeout (180 s, as `tools/perf/test/resplit.test.ts` does).
- Decisions: lines `- <step id>: ...` at the end of the section `## Final build, track TLFC` of docs/DECISIONS.md. The section is
  there and holds what was settled while planning: read it, do not repeat it. No other line of that file changes.
- No screen, no browser test, no new package beyond what this brief names, no limit raised, no test loosened. Use code of
  the repository before writing your own (builder rules 14 and 15); the report says what was reused.

## Interfaces

- TLFCS02 reads `measured/taxonomy.json`; TLFCS04 and TLFCS10 read `datasets.json`; TLFCS17 copies the fill rates of `measured/places.json`.

## Commands

First `pg_ctlcluster 16 main start` (already running is fine), then
`pnpm test tools/finder`, `pnpm check:licences`, `node tools/checks/pins.mjs`,
`pnpm exec biome check --write <your files>`, then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`.
Last, when every file is final, one full verify to its end, in the background, with the container to itself and nothing
edited meanwhile (15 to 25 minutes here):

```sh
mkdir -p .tmp/tlfc; cat > .tmp/tlfc/verify.sh <<'SH'
L=.tmp/tlfc/verify-$1.log; s=$(date +%s); pnpm verify > $L 2>&1; c=$?
echo "VERIFY-END exit $c in $(( $(date +%s) - s )) s" >> $L
SH
nohup setsid bash .tmp/tlfc/verify.sh TLFCS01 > /dev/null 2>&1 &
timeout 580 bash -c 'until grep -q "^VERIFY-END" .tmp/tlfc/verify-TLFCS01.log 2>/dev/null; do sleep 10; done'; tail -n 3 .tmp/tlfc/verify-TLFCS01.log
```

Repeat the last line until `VERIFY-END` shows (delete the log before a new run). Only after `VERIFY-END exit 0` the report
gets the line `Verify: exit 0`, alone on its line; the next line gives the seconds. The gate refuses a log that is older than a
changed file outside `autobuild/` and `docs/`: edit after the run means run again. A red test outside this step: write it
to the report (file, test, that it passes alone) and run the full verify again; never close on a red run, never touch that
test.

## Done when

- `pnpm test tools/finder` passes: the counting on the sample gives figures worked out by hand (one row per rule: no website, two
  datasets, closed, confidence exactly 0.6, no country), and nothing under `packages/` or `apps/` names `@duckdb/`
- `docs/research/finder-places.md` has the six headings, all eight countries, and says `Kind: release` or `Kind: sample` truthfully
- `pins`, `licences` and the self-test of the checks pass, with the two new fixtures failing as they should
- no raw row of the release is in the repository, and `.tmp/tlfc/overture` is empty
- the three phases exit 0, the full verify ran, the report has `Verify: exit 0`, `Rule 14:` and `For the chain session:`

## For the reviewer

You did not see the work. Look first at the honesty of the figures: does the report say what was read, and would the command give them again? Then at `pins.mjs`: is any other package treated more loosely than before? Then compare two licences of `datasets.json` with the page.
If you changed a file, run the step's tests and the three `--only` phases again; the full verify is run again by TLFCS17
(this replaces "keep pnpm verify passing" of your prompt).

## Out of scope

- The list of categories (TLFCS02), the import (TLFCS10 to TLFCS13), any database.
