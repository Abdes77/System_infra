STATUS: DONE

Verify: exit 0
1429 seconds (`.tmp/tlfc/verify-TLFCS01.log`: `VERIFY-END exit 0 in 1429 s`), one run, every file final before it.

The release 2026-12-16.0 was read in full: 16 of 16 files, 99,022,406 places. No stand-in was needed.

| Country | Places | Website | Telephone | Confidence >= 0.6 | Kept by all three rules | Packed, MB (estimate) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| SE | 648,740 | 55.9% | 69.5% | 69.2% | 440,638 | 36.9 |
| FI | 365,805 | 60.0% | 71.6% | 65.6% | 214,747 | 18.3 |
| NO | 403,924 | 58.0% | 77.7% | 60.2% | 235,666 | 20.4 |
| FR | 4,456,557 | 53.2% | 85.1% | 58.7% | 2,462,647 | 236.5 |
| IE | 167,675 | 60.9% | 82.3% | 74.0% | 120,935 | 10.6 |
| GB | 4,817,918 | 61.6% | 85.0% | 73.0% | 3,353,206 | 325.8 |
| US | 21,194,968 | 69.0% | 85.3% | 82.3% | 16,733,797 | 1660.8 |
| CA | 1,997,434 | 66.6% | 86.9% | 82.8% | 1,623,219 | 152.4 |

## Done when

1. **`pnpm test tools/finder` passes, the counting is checked by hand-worked figures, nothing under `packages/` or `apps/` names `@duckdb/`.**
   `pnpm test tools/finder`: `Test Files 2 passed (2)`, `Tests 17 passed (17)`. `measure.test.ts` counts 18 rule rows (no website, two datasets,
   a dataset left out, an unknown one, closed, confidence exactly 0.6, 0.5999, none, no country, no address) against figures in the test with the reason beside each. The
   2,000 sample rows are counted a second time in JavaScript, and in one file and in two. `duckdb-only-tools.test.ts` scans
   the repository and proves on a temporary folder that it would find one.
2. **`docs/research/finder-places.md`** has the six headings, all eight countries and `- Kind: release`. A test compares the page's tables with `measured/places.json`.
3. **`pins`, `licences`, self-test.** `node tools/checks/pins.mjs`: `pins ok: 96 catalog entries, 42 manifests`. `pnpm check:licences`: `licences ok: 814 packages`.
   In `--only check`: `selftest ok: 205 fixtures of 37 checks`. The two new fixtures have an `expect.txt`; run alone they say
   `catalog @duckdb/node-api: "^2.0.1-r.1" is not an exact version` and `catalog react: "19.3.1-r.1" is not an exact version`.
4. **No raw row in the repository, `.tmp/tlfc/overture` empty.** `ls -A .tmp/tlfc/overture | wc -l`: `0`. The result files hold counts, the schema and taxonomy values. The rows were only in DuckDB's memory and its temporary
   folder, which the program removes.
5. **Three phases and the full verify.** `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each. After them one comment, one unneeded helper with its test and
   text of the page changed; the full verify ran after that and covers all phases.

## How far the figures can be trusted

- Command: `node tools/finder/measure.mjs --release 2026-12-16.0`, then `pnpm exec biome check --write tools/finder/measured`. About 4 minutes. It ran to the end twice. Between the runs two
  columns were added (status unknown, places that come from a dataset); all per-country figures and the whole taxonomy were the same in both.
- The program was changed after the second run only in a comment and in how the result file is written (changed and changed back).
- Compared with the publisher: the guide <https://docs.overturemaps.org/guides/places/> gives a number of places for 12 datasets in December 2026. All 12 are equal to
  what the program counted for all countries (for example meta 62,973,408, Foursquare 10,301,987).
- The packed size is an estimate from 25,000 kept places per country, probably high, and has not been compared with real files.
- One statement on the page is from a separate query, not from the command, and says so: what the second hierarchies of three taxonomy values are.

Deviations:

- The way by `curl` and disk is not built: `httpfs` read every file at the first attempt. `--source <folder>` reads a folder of Parquet files; its figures are always labelled a sample, also when the files are real.
- The measured fields include `bbox`, which the brief does not list, for the length of a position in the size estimate.
- `places.json` has members beyond the brief: `files`, `filesMissing`, `rows`, `withoutCountry`, `schema`, and per country `notClosed`, `withoutStatus`, `datasetsTaken`, `kept`, `keptWithWebsite`, `keptWithPhone`, `packedRows`,
  `packedBytes`. `taxonomy.json` is an object with the same head and the list under `values`.
- `measured/taxonomy.json` is 15,000 lines, because Biome puts each member on its own line. It is not small to read: later steps should read it with a program.
- An extra option `--max-minutes` (90) for the time limit of the brief.

Skipped: none. No entry in `docs/HUMAN_TODO.md` is needed.

Rule 14: the search was short, because the brief names the package. Used: `@duckdb/node-api` 2.0.1-r.1 (MIT) for Parquet, https and the counting; Node's `zlib` for gzip.
Reused from the repository: `sourceFiles`, `read`, `repoRoot` of `tools/checks/lib.mjs`, `isMain` of `tools/kpi/lib.mjs`. The six lines of the seeded generator are the `mulberry32` that several test folders already hold; those are TypeScript test
files of packages. No file was copied from outside.

For the chain session:

- No country has a website for fewer than a fifth of its places. The lowest is FR with 53.2%.
- **`Overture` must stay `take: true` in `datasets.json`** (TLFCS04, TLFCS10). Every row of the release names it, for its confidence, and `toPlace` drops a place when any named dataset is not taken. The attribution page does
  not name it, nor `Overture-signals`; their licence is from the rows and the publisher's guide. See docs/DECISIONS.md.
- **The United States keep 16.7 million places** (TLFCS03, TLFCS10, TLFCS12). TLFCS03 plans for "ten million places in 2 GB". At 5,000 a square that is at least 3,347 squares in one `index.json.gz`, which
  may not unpack to more than 4 MiB, else `finish` throws and the release never becomes `ready`. Nobody has checked that it fits.
- **The position is `geometry`, not `bbox`** (TLFCS10). `bbox` is rounded to about the fifth decimal. `ST_X` needs the extension `spatial`; `geometry::VARCHAR` gives `POINT (lng lat)` without it.
- `operating_status` is missing for 98.0% of the places in IE and 97.4% in CA, so closed places there mostly stay in.
- 1,276,597 places (3.7%) have no taxonomy value, and none of them has a `basic_category` (TLFCS02): they will all be `other`.
