# Review of TLFCS01

One problem found and fixed. The figures are honest and can be repeated.

## Found and changed

1. **Minor: an incomplete release run replaced the committed full figures.** `measure.mjs --release` wrote to `tools/finder/measured/` also when
   files could not be read, and when `--countries` named more than the open countries. `docs/DECISIONS.md` says that a run that is not a full
   reading never replaces them. Now only a run that read every file, over exactly the open countries, writes there by itself (`defaultOut`);
   every other run needs `--out` and says that nothing was written. New test: `only a full reading of a release replaces the committed
   figures`. One line added to `docs/DECISIONS.md`.

   Files changed: `tools/finder/measure.mjs`, `tools/finder/test/measure.test.ts`, `docs/DECISIONS.md`. No result file, figure or page changed.

## Checked, no change needed

- **The figures.** I ran the command of the page on the real release, before my change (which does not touch the counting), into a scratch
  folder: 16 of 16 files, 3.5 minutes. `places.json` and `taxonomy.json` hold the same data as the committed files, apart from `readAt`,
  which I left out of the comparison.
- **The statements beside the tables**, with my own queries: the other hierarchies of `restaurant`, `health_care` and `insurance_agency` are 1 to 3
  places each; in the eight countries `Overture` stands only on the confidence and `Overture-signals` only on the operating status;
  `geometry::VARCHAR` gives the point without `spatial`, and `bbox` is a little larger (two rows looked at). The shares under
  `## Categories` were computed again from the result file.
- **Comparison with the publisher.** The guide's table has the numbers the page claims for the rows I read (among them Foursquare, BrightQuery,
  Microsoft, AllThePlaces, Krick); I did not compare all 12.
- **`pins.mjs`.** Only `@duckdb/node-api` has a form of its own, and it is anchored at both ends. Every other package goes through the same
  pattern as before. Both new fixtures fail with the expected line.
- **Licences.** All 12 datasets the attribution page names for places are in `datasets.json` with the page's licence. `Overture` and
  `Overture-signals` are not on the page, as the file says.
- **Tests.** The hand-worked figures of the rule rows agree with the rows. The slowest case took 0.24 s alone.
- **Raw rows.** None in the repository; `.tmp/tlfc/overture` is empty.
- **Frozen contract files:** none changed. **`THIRD_PARTY.md`:** no code was copied; the row for the taxonomy values is planned in TLFCS16.

## Commands run after the change

- `pnpm test tools/finder`: 2 files, 18 tests passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each (`selftest ok: 205 fixtures of 37 checks`).
- `node tools/checks/pins.mjs` and `pnpm check:licences`: ok.
- The full `pnpm verify` was not run again, as the brief says; TLFCS17 runs it. The builder's log ends with `VERIFY-END exit 0 in 1429 s`,
  from before my change.

## For the chain session

- **One slow read, cause unknown (TLFCS10, TLFCS12).** A query of mine over all 16 files at once through `httpfs` gave no answer in 500 seconds and
  was stopped. Nearly the same reading, one file after another, took 11 to 20 seconds a file. The import should read file by file, or be
  tried early on the real release.
- `--max-minutes` is looked at only between files and attempts, so it does not end a read that hangs. None hung in my run of the program.
