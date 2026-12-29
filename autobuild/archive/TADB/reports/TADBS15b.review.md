# TADBS15b: review

## Found and changed (added lines only, or lines this step had added)

1. **Medium: `docs/HUMAN_TODO.md`, TADB-1 promised more than the check can give.** The script makes a paused campaign and
   spends nothing, but the day of a report row can only be read where ads have run. The line now says that this and the
   matching of hashed addresses are read later, in an account whose ads have run, before anyone relies on them.
2. **Low: `docs/HOWTO.md` left out two things a version change runs into.** A changed fixture needs its row in
   `test/fixtures/CORRECTIONS.md` (the rule in that file), and three test files besides the fixtures name `v13` in an
   address, `conformance.test.ts` as the version. Both added to step 3.
3. **Low: the research document and `WIRE_NOTES` disagree on six operations** ("yes" there, `confirmed: false` in the notes),
   and "Found while building" did not say so. A line says why, and that the notes count (TADBS12b).
4. **Low: `docs/ARCHITECTURE.md` section 1 had no row for the package**, though `ads-wire-meta` has one. Added.

No code changed, so no test was added.

## Checked, no fault found

- The 31 operations, the 9 confirmed and the 22 unconfirmed names, the exports, `maxResults` 350 and the hosts: against
  `src/index.ts` and `WIRE_NOTES`, printed by running the package.
- The 17 decisions: against the notes, `errors.ts`, `change.ts`, `hash.ts`, `accounts.ts`, `autobuild/SPEC.md` and the
  track's earlier decisions. `src/wire.ts` equals `wire.ts.txt` byte for byte.
- The build report: K6 against `autobuild/kpi.json`; main's K6, KAD14, the plain-data count, licences and the verify
  figures against `TADBS14b.md`; step states against `autobuild/state.json`; the old `verify` entry (21 December, timed out)
  against `docs/acceptance/suites.json`.
- `autobuild/FABLE_OWED.md`: six lines; every commit exists and is of the step named.
- Copied files: the `Rule 14:` lines say none, and no file in `src` has a source header; `THIRD_PARTY.md` needs no row.
- No frozen contract file changed.

## Run after the changes

- `tadb-checks.mjs added` (the eight documents), `research all`, `scope`: ok.
- `node tools/checks/findings.mjs --report`: ok. `pnpm check`: exit 0.
- `pnpm test packages/ads-wire-microsoft`: 26 files, 4116 tests passed.
- Full `pnpm verify` was not run: the brief leaves it out, because no code changed.
