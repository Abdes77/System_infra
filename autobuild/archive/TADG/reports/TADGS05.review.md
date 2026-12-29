No changes needed.

## Open, not fixed here

- **Low: one "Done when" item holds only in part, though the report's first line is `STATUS: DONE`.** "Foreign, cut and changed cursors throw a `TypeError`": foreign and
  malformed ones do; one cut or changed so that whole numbers are left is read as another or shorter list of ids, and accounts could then be missing without an error. The builder says this
  openly in item 3 and in `docs/DECISIONS.md`. It cannot be closed inside this step: the token and the use of `writeCursor` are fixed by the fixtures, and `src/cursor.ts` with its test of the
  text's form belongs to TADGS04a. No request gets a wrong login by it: each id is checked with `digits` and is asked with itself as login. To close it: a check sum in
  `writeCursor`/`readCursor`, in a step that owns that file.
- **Low, for the caller and `WIRE_NOTES`:** Q41.610 leaves out every account with class `permission`, also when the cause is not that account (a missing right of our own project). The list then
  ends empty and without an error. The code does what the spec says; the builder's report names it.
- **Low, for the caller and `WIRE_NOTES`:** one client row without currency or time zone gives class `unknown` for its whole page, so the list stops there each time. The contract has no value for a
  missing currency, and an error is better than an account left out silently.

## What was checked

- `src/accounts.ts` and `src/targets.ts` against the brief, Q41.606, Q41.610, Q41.612, section 6 (C6) and the operation pages of the research document, the contract, and fixtures of the
  three folders (all of `findTargets`, a selection of the other two; the tests compare every one).
- A turn that repeats for ever: a full page must end on a higher id than it began, else class `unknown`; the ids left only get fewer.
- An account lost when one fails: `permission` and `notFound` go on with the ids left, in both later stages; other errors, and any error of the first turn, are given. A client whose two rows fall on
  two pages is not given twice.
- A closed account shown as usable: only `ENABLED` and no manager is usable, also for a missing or unknown status.
- A login of another customer: account and login are both the id of the turn; nothing of the context is used in `listAccounts`.
- Input in a query: the search text goes through `contains`, the country through its form and `quoted`, ids through `digits`. No error message quotes a value.
- Honest tests: seven faults put into the code one at a time, and taken out again, each made tests fail (manager usable, login of the manager left out, full page not followed, `notFound` not skipped, errors of
  the first turn skipped, more than 25 interests, `ALL_CHANNELS` not taken).
- No fixture, frozen contract file or helper was changed by the step; nothing was copied and no dependency added, so `THIRD_PARTY.md` needs no row.

## Commands

- `pnpm test packages/ads-wire-google`: 16 files, 1090 tests passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- Full `pnpm verify` was not run again, as the brief says. The builder's log ends with `exit 0 in 1566 s`, and the four code and test files and `docs/DECISIONS.md` are older than its end by more than those
  1,566 s, so nothing changed during or after that run.
