# TLFCS04 · The rule for one place, and the invented catalogue

## Outcome

An invented release of 20,000 places in five countries (SE, NO, FR, GB, US), always the same, that this track and every later track of
part 39 tests against; and the one function that decides whether a row of the release becomes a place and how.

## Read

- The format is `format.ts` (TLFCS03a), squares are `tools/finder/squares.mjs` (TLFCS03b), `indexBuilder` and `packCountry` are in `tools/finder/country-index.mjs` (TLFCS03c); where this brief says only TLFCS03, it means these three
- autobuild/SPEC.md Q39.202 and "Decisions taken by default" 3; docs/research/finder-places.md "Schema as found"
- tools/finder/datasets.json, tools/finder/categories.mjs, tools/finder/squares.mjs, packages/server/src/finder/catalogue/format.ts

## What to build

1. `tools/finder/place.mjs`: `toPlace(row, { countries, datasets })` → `{ place }` or `{ dropped: '<why>', dataset? }`, pure. `row` has the release's own fields
   (`id`, `names`, `addresses`, `websites`, `phones`, `emails`, `taxonomy`, `basic_category`, `sources`, `confidence`, `operating_status`, and longitude and latitude). In this order:
   - `country`: the first address's country is not among `countries`; `closed`: `operating_status` is present and not `open`; `confidence`: under 0.6 or missing;
   - `dataset`: any dataset named in `sources` is not on the list with `take: true` (an unknown one is reported by name; AllThePlaces is always out);
   - `name`: no primary name after trimming, or `position`: no finite coordinates.
   The place: `name` at most 200 characters, control characters removed; `category` from `categoryOf`, `otherCategories` from the alternates, without repeats and without the category; `region`
   without the leading `<country>-`; `site` the first `http(s)` website as `https?://host/path` without query, fragment and user name, else null; `phone` the first number as
   given, digits and a leading `+`; `confidence` in thousandths, rounded down; a place without a `taxonomy` value (3.7 % of the release, none of them with a `basic_category`) is kept as `other`; `source: 'overture'`. **An e-mail address is never copied**, not even one that stands in a website or name field.
   The street stays: design 9.2 names it (the "address" of the spec's decision 3 is the e-mail address; settled, docs/DECISIONS.md).
2. `tools/finder/invented/rows.mjs`: `inventedRows({ seed = 3900, places = 20000 })`, a generator of rows in the release's shape. Names of places are made of
   invented syllables and `.example` sites; cities are real names with real middles, so that places by name can be tested: per country 8 to 15 cities, one
   dense city per country (over 5,000 places in GB, so that a square is cut to zoom 9 and more), two cities of one name in different regions of the US with different sizes, British codes of the form `E1 6AN` beside `E16 4AA`, Swedish ones with and without the space, places without a city, region or
   postal code, telephone numbers from ranges reserved for fiction where the country has them. About 5 % of the rows are to be dropped, some for each reason, each marked in a second output `expected`;
   among them rows with two faults (closed and a confidence under 0.6: the first reason in the order above counts, `closed`).
   As in the release, every row's `sources` names the dataset `Overture` (for its confidence) beside its own; `datasets.json` has it as `take: true`, and it must stay so: with `false` nothing would be kept. Some rows have no taxonomy.
   All 20,000 that count are kept ones; the dropped rows come on top.
3. `tools/finder/invented/catalogue.mjs`: `writeInventedCatalogue(dir, options?)` → `{ release: '2000-01-01.0', countries, places }`: rows → `toPlace` → `packCountry` → every `{ key, bytes }` it returns (squares, region, postal and city parts, index) as files
   under `<dir>/<key>`, the layout of the local file store (`FILES_DIR`). No DuckDB. **At most 1.5 seconds for the 20,000 places, measured alone**
   (many test files call it, and a full verify is two to three times slower); option `places`, and the README says that a test takes about 2,000 places unless it needs the dense city. A call for the same folder writes the same bytes. `tools/finder/invented/README.md`, 15 lines: how a test of another track uses it.

## Owns

- tools/finder/place.mjs, tools/finder/invented/**, tools/finder/test/{place,invented}.test.ts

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

- `toPlace` is the import's rule (TLFCS10). `writeInventedCatalogue` and `inventedRows` are used by TLFCS08, TLFCS09, TLFCS10, TLFCS12, TLFCS13, TLFCS17 and later tracks.

## Commands

First `pg_ctlcluster 16 main start` (already running is fine), then
`pnpm test tools/finder`,
`pnpm exec biome check --write <your files>`, then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`.
Last, when every file is final, one full verify to its end, in the background, with the container to itself and nothing
edited meanwhile (15 to 25 minutes here):

```sh
mkdir -p .tmp/tlfc; cat > .tmp/tlfc/verify.sh <<'SH'
L=.tmp/tlfc/verify-$1.log; s=$(date +%s); pnpm verify > $L 2>&1; c=$?
echo "VERIFY-END exit $c in $(( $(date +%s) - s )) s" >> $L
SH
nohup setsid bash .tmp/tlfc/verify.sh TLFCS04 > /dev/null 2>&1 &
timeout 580 bash -c 'until grep -q "^VERIFY-END" .tmp/tlfc/verify-TLFCS04.log 2>/dev/null; do sleep 10; done'; tail -n 3 .tmp/tlfc/verify-TLFCS04.log
```

Repeat the last line until `VERIFY-END` shows (delete the log before a new run). Only after `VERIFY-END exit 0` the report
gets the line `Verify: exit 0`, alone on its line; the next line gives the seconds. The gate refuses a log that is older than a
changed file outside `autobuild/` and `docs/`: edit after the run means run again. A red test outside this step: write it
to the report (file, test, that it passes alone) and run the full verify again; never close on a red run, never touch that
test.

## Done when

- one test per reason of dropping, with the edge (0.6 kept, 0.5999 dropped; one bad dataset among two; status missing is kept)
- a test searches every string of every packed file for `@` and finds none, with rows whose name and website hold an e-mail address
- `inventedRows` gives the same rows for the same seed (hash in the test) and exactly 20,000 kept places; the counts per reason equal `expected`
- `writeInventedCatalogue` twice (2,000 places) gives identical files; with all 20,000 the dense city is cut; the time alone is in the report
- the three phases exit 0, the full verify ran, the report has `Verify: exit 0`

## For the reviewer

You did not see the work. Try rows the builder did not think of: empty lists, null structs, a website without a scheme, a name of spaces, two addresses. Check that no invented telephone number or site can belong to somebody.
If you changed a file, run the step's tests and the three `--only` phases again; the full verify is run again by TLFCS17
(this replaces "keep pnpm verify passing" of your prompt).

## Out of scope

- Reading Parquet (TLFCS10), a store in the cloud (TLFCS11), reading back (TLFCS08).
