# TLFCS09 · Pages of places

## Outcome

`CatalogueReader` is complete: a tenant's lead finding walks through all places of a search in pages, in an order that is fixed for one release and salt and differs between tenants, so that two tenants do not start with the
same businesses.

## Read

- packages/server/src/finder/catalogue/{format,files,area,reader,categories,index}.ts and packages/server/test/finder/catalogue/support.ts (not `categories.json`: 400 entries in five languages); autobuild/SPEC.md Q39.206

## Contract

`page(search, salt, cursor)` of design 9.2: "At most 500 places a page, always in the same order for one release and salt."

- The squares of the area, as `areaOf` of TLFCS08 names them (from the entry of the region, code or city; for a radius from the keys in the index; none when that entry holds none of the categories), are ordered by SHA-256 of salt, a line break and the square's name; ties by name. Within a square, by `id`. A part `-1`, `-2` is a square of its own.
- From each square come the places that pass the exact test: area by the place's own fields (radius by great-circle distance, 6,371 km), categories with children, own or other category. A place that two areas share comes once.
- A page ends at 500 places or when the call has asked for 8 files, **the index and its parts counted**, whichever is first, and reads at least one square: then index, parts and squares of one page stay in memory together, and the next page does not read the index anew. So a page may hold few places, or none, and still have a `next`. `next` is null exactly when nothing is left. This stands in the doc comment, because a caller must not stop at an empty page.
- `cursor`: base64url of JSON `{ v, release, search, square, after, sum }`, where `search` is a short hash of search and salt, `square` the name of the square reached `after` the last `id` given, and `sum` the first 16 hex digits of the SHA-256
  of the other members in this order. At most 1,000 characters. `sum` is checked first: it finds damage, it is no secret. So `square` must also be one of the squares of this very search before any file key is built from it. Anything unreadable, or of another search or salt:
  `cursor_invalid`. **A cursor of another release starts the walk of the release in use from the front**: files of the old one may be gone, and lead finding knows a business it has seen (settled, docs/DECISIONS.md). The release is read once per call.
- `salt`: 1 to 200 characters, else `search_invalid`; it is never stored, logged or put into the cursor.
- `reader.ts` now offers `createCatalogueReader(...)` and `catalogueReader()` as a full `CatalogueReader`; `index.ts` exports them with the types, `CatalogueError`, `describePlace` and the category functions. `CatalogueCounter` goes.

## Owns

- packages/server/src/finder/catalogue/{page,reader,index}.ts, packages/server/test/finder/catalogue/page.test.ts, packages/server/test/isolation/finder-catalogue.test.ts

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

- `catalogueReader()` and `createCatalogueReader()` are what TLFS, TLFP and TLFCS17 use, from `packages/server/src/finder/catalogue/index.ts`.

## Commands

First `pg_ctlcluster 16 main start` (already running is fine), then
`pnpm test packages/server/test/finder packages/server/test/isolation/finder-catalogue.test.ts`,
`pnpm exec biome check --write <your files>`, then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`.
Last, when every file is final, one full verify to its end, in the background, with the container to itself and nothing
edited meanwhile (15 to 25 minutes here):

```sh
mkdir -p .tmp/tlfc; cat > .tmp/tlfc/verify.sh <<'SH'
L=.tmp/tlfc/verify-$1.log; s=$(date +%s); pnpm verify > $L 2>&1; c=$?
echo "VERIFY-END exit $c in $(( $(date +%s) - s )) s" >> $L
SH
nohup setsid bash .tmp/tlfc/verify.sh TLFCS09 > /dev/null 2>&1 &
timeout 580 bash -c 'until grep -q "^VERIFY-END" .tmp/tlfc/verify-TLFCS09.log 2>/dev/null; do sleep 10; done'; tail -n 3 .tmp/tlfc/verify-TLFCS09.log
```

Repeat the last line until `VERIFY-END` shows (delete the log before a new run). Only after `VERIFY-END exit 0` the report
gets the line `Verify: exit 0`, alone on its line; the next line gives the seconds. The gate refuses a log that is older than a
changed file outside `autobuild/` and `docs/`: edit after the run means run again. A red test outside this step: write it
to the report (file, test, that it passes alone) and run the full verify again; never close on a red run, never touch that
test.

## Done when

- 200 seeded searches on 2,000 places (seed printed; every kind of area: country, region, code, code in a region, city, code in a city, radius): all pages together give exactly the places a plain loop over the catalogue finds, each once, and never more than `count` said
- the same release, search and salt give the same pages, also in a fresh process state and with another cache; 50 salts give at least 40 different first places in a city of several squares
- a country-wide search for a rare category ends, asks for at most 8 files a page, index and parts included, and a second page asks the store for squares only, and returns empty pages with a `next` on the way
- the cursor: torn, changed by one character, of another salt, of another search, of 5,000 characters: `cursor_invalid`; a `square` of another search with a correct `sum`: `cursor_invalid` and no file read; of the old release with a correct `sum`: starts anew
- a square that is missing in the middle: `catalogue_missing`, no page with a gap
- `finder-catalogue.test.ts` (K1): what two tenants ask changes nothing for each other (same answers with and without the other's calls, in either order), and neither answer, error nor cursor holds the salt
- the three phases exit 0, the full verify ran, the report has `Verify: exit 0`

## For the reviewer

You did not see the work. Look for a place given twice or never: at a page end, at a part end, with overlapping areas, with a cut after 8 files. Then for a cursor that a caller can bend to make the server read a file it should not.
If you changed a file, run the step's tests and the three `--only` phases again; the full verify is run again by TLFCS17
(this replaces "keep pnpm verify passing" of your prompt).

## Out of scope

- Choosing prospects (TLFS), timing (TLFCS17).
