STATUS: DONE

The documents of track TLFC are written, as added lines only. `lint`, `check` and `findings --report` exit 0.

## Done when

**1. Sections under the headings, at the end of their files.**
`grep '^## ' docs/<file>.md | tail -2` shows as the last headings:

- `docs/ARCHITECTURE.md`: `## The catalogue of businesses (track TLFC)`, 60 lines
- `docs/HOWTO.md`: `## Read the catalogue of businesses`, `## Add a change that staff can undo`
- `docs/RUNBOOK.md`: `## The catalogue of businesses`
- `docs/BUILD_REPORT.md`: `## Final build, track TLFC`

Also: two rows under "Commands" in `docs/HOWTO.md` (`pnpm finder:import`, `node tools/kpi/finder-catalogue.mjs`) and the `readShared` row in `docs/THREAT_MODEL.md`.

**2. Paths and commands.** A script (`.tmp/tlfcs18-paths.py`, not kept in the repository) read the added lines of `git diff -U0 HEAD -- docs`:

```
51 paths; not found: ['@erp/server', 'finder-report.md', 'github/workflows/finder-catalogue.yml', 'p/finder/', 'p/finder/*', 'p/finder/places/<release>/<country>/<file>.json.gz', 'tmp/finder-import']
pnpm: {'finder:import': True, 'test:e2e': True, 'verify': True}
```

None of the seven is a missing file: a package name; an example output file of the runbook; two paths whose leading dot the script cut off (`.github/workflows/finder-catalogue.yml`, `.tmp/finder-import`, a folder the import makes); three object keys in the file store.

**3. Figures.** KLF13 398, 451, 881 and 822 ms, KLF13b 0 of 69, K1 (2,527 cases), K2 (13,003 of 13,003) and K4 (0 of 5,115) equal `autobuild/kpi.json`. 190 passed equals the `test:e2e` entry of `docs/acceptance/suites.json`. 381, 365, 766 and 772 ms are the earlier run of TLFCS17's report and are named as earlier. The fill rates equal both.

**4. Commands.**

- `node tools/verify.mjs --only lint`: `verify: pnpm lint ok`, exit 0
- `node tools/verify.mjs --only check`: `verify: pnpm check ok in 95.4 s`, exit 0
- `node tools/checks/findings.mjs --report`: `findings ok`, exit 0
- `git diff --numstat HEAD -- docs`: second column 0 in all six files (ARCHITECTURE 64, BUILD_REPORT 78, DECISIONS 1, HOWTO 41, RUNBOOK 53, THREAT_MODEL 2)

No full `pnpm verify`, as the brief says: no code changed. The documents name the full verify of TLFCS17 (exit 0, 1,474 s), proven by its log, not the older `verify` entry of `docs/acceptance/suites.json`.

**5. For the chain session.** See below.

Deviations:

1. Three `finder.*` rows are added to the table of staff procedures in `docs/ARCHITECTURE.md`, which the brief does not name. Decision line written.
2. `docs/THREAT_MODEL.md` has a second row, for the import workflow's secrets, from the review of isolation and permissions. Same decision line. The `readShared` row also names the two cases left on the local stand-in.
3. `docs/BUILD_REPORT.md` gives the gate's readings of K1, K2, K4 and the browser suite, and adds what the review of TLFCS17 found missing: the small squares of the US-size index, the reviewer's timing of paging through a country, the reader's memory not measured, the 8 kills before a file is written.
4. `docs/README.md` is unchanged: it lists `research/` as a folder only.
5. TLFCS17's report lists no missing decision, so none was added for it.

Skipped: none. Nothing live belongs to this step.

Reused: no code written for the product; nothing searched.

For the chain session:

- Line for `autobuild/UI_DEFERRED.md`:
  `| TLFC | TLFCS15 | Staff page of the catalogue of businesses and of the changes: releases with state, places and fill per country; put one into use with a reason; the changes newest first, with undo and a reason | `finder.catalogue.list`, `finder.catalogue.activate`, `finder.changes.list`, `finder.changes.undo` |`
- Deploy: a merge runs the migrations 3900 and 3901 on the hosted database, by the `migrate` job of CI. No hosted app needs a new variable. There is no start-up check. The monthly workflow does nothing until its secrets are set (39.TLFC-1).
