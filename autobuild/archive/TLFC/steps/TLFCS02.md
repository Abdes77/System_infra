# TLFCS02 · The list of categories and its mapping

## Outcome

One list of at most 400 categories of businesses, with names in five languages and a parent, that a plan can search by, and a
file that maps the release's `taxonomy` to it. The list is data of the server package, so the plan check (track TLFK, which gets
the list handed in) and the planner's prompt (TLFP) can use it; the mapping stays with the import.

## Read

- autobuild/SPEC.md Q39.204; docs/research/finder-places.md "Categories"; tools/finder/measured/taxonomy.json (from TLFCS01)
- packages/server/src/activity/text.ts (how this package imports a JSON file)

## What to build

1. `packages/server/src/finder/catalogue/categories.json`: a list of `{ "key", "parent", "names": { "en", "sv", "fi", "nb", "fr" } }`.
   `key` matches `^[a-z][a-z0-9_]{1,39}$`; `parent` is a key or null, at most two levels above an entry; 1 to 400 entries; no two entries have the same
   name in one language. It covers what businesses are and what they sell to others (trades, health, food, shops, offices, industry, transport, lodging, care,
   education, public bodies). The key `other` exists, for what is not mapped. Take the most frequent taxonomy values first.
   The layout is what Biome makes of it (several lines an entry); the two data files do not count towards the 770 lines of a step.
2. `packages/server/src/finder/catalogue/categories.ts`: `CATALOGUE_CATEGORIES` (read-only list), `isCatalogueCategory(key)`,
   `withChildren(keys: readonly string[]): ReadonlySet<string>` (the keys and everything beneath them; unknown keys are left out),
   `categoryNames(language)` (list of `{ key, name, parent }`; an unknown language gives `en`). Pure, no `node:` module.
3. `tools/finder/categories.json`: `{ "<taxonomy value>": "<key>" }`, and `tools/finder/categories.mjs`: `categoryOf({ primary, hierarchy, basic })` → `{ key, mapped }`. It takes the value
   itself, else its nearest mapped ancestor, else `basic_category`, else `other` with `mapped: false`.
4. The share of places mapped, computed from `measured/taxonomy.json`, printed by the test and written into
   `docs/research/finder-places.md` under a new heading `## Mapped` (with the same word `release` or `sample` as its source).

Decisions (they stand in docs/DECISIONS.md): a place that is not mapped keeps the category `other` and is counted, it is not dropped; a search for a key finds the
keys beneath it.

## Owns

- packages/server/src/finder/catalogue/categories.{ts,json}, packages/server/test/finder/catalogue/categories.test.ts
- tools/finder/categories.{mjs,json}, tools/finder/test/categories.test.ts
- docs/research/finder-places.md: the heading `## Mapped` only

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

- Consumes `tools/finder/measured/taxonomy.json`. Provides the four exports above (TLFCS04, TLFCS08, TLFCS10; later TLFP, TLFS) and `categoryOf` (TLFCS04, TLFCS10).

## Commands

First `pg_ctlcluster 16 main start` (already running is fine), then
`pnpm test tools/finder packages/server/test/finder`,
`pnpm exec biome check --write <your files>`, then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`.
Last, when every file is final, one full verify to its end, in the background, with the container to itself and nothing
edited meanwhile (15 to 25 minutes here):

```sh
mkdir -p .tmp/tlfc; cat > .tmp/tlfc/verify.sh <<'SH'
L=.tmp/tlfc/verify-$1.log; s=$(date +%s); pnpm verify > $L 2>&1; c=$?
echo "VERIFY-END exit $c in $(( $(date +%s) - s )) s" >> $L
SH
nohup setsid bash .tmp/tlfc/verify.sh TLFCS02 > /dev/null 2>&1 &
timeout 580 bash -c 'until grep -q "^VERIFY-END" .tmp/tlfc/verify-TLFCS02.log 2>/dev/null; do sleep 10; done'; tail -n 3 .tmp/tlfc/verify-TLFCS02.log
```

Repeat the last line until `VERIFY-END` shows (delete the log before a new run). Only after `VERIFY-END exit 0` the report
gets the line `Verify: exit 0`, alone on its line; the next line gives the seconds. The gate refuses a log that is older than a
changed file outside `autobuild/` and `docs/`: edit after the run means run again. A red test outside this step: write it
to the report (file, test, that it passes alone) and run the full verify again; never close on a red run, never touch that
test.

## Done when

- tests prove: shape of every entry, 1 to 400, all five names present and not empty, unique per language, parents exist, no circle, at most two levels above
- every target of the mapping is a key of the list, and every key but `other` and pure parents is the target of at least one value
- `categoryOf` is tested for: value mapped, only its parent mapped, only `basic` mapped, nothing mapped, everything null
- `withChildren` is tested for a leaf, a parent, an unknown key and an empty list
- the mapped share is printed and stands under `## Mapped` with its source
- the three phases exit 0, the full verify ran, the report has `Verify: exit 0`

## For the reviewer

You did not see the work. Read the names of 40 entries in each language: are they what a person of that country calls the trade? Look for values that are frequent in `taxonomy.json` and land in `other` or in a wrong key.
If you changed a file, run the step's tests and the three `--only` phases again; the full verify is run again by TLFCS17
(this replaces "keep pnpm verify passing" of your prompt).

## Out of scope

- Which trades are refused (TLFK), any reading of files (TLFCS08), the import.
