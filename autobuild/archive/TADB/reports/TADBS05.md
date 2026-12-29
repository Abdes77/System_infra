STATUS: DONE

# TADBS05: Accounts, structure, finding by marker, manager account

Built in `packages/ads-wire-microsoft`: `src/accounts.ts`, `src/objects.ts`, `src/manager.ts`, `src/vendor/markets.json` (207 countries,
taken by script from "Market language of a country") and a test file for each source file.

## Done when

- **`runFixtures` passes for every operation of this step, with `accountOf`.** The eight calls stand at the top of `accounts.test.ts`,
  `objects.test.ts` and `manager.test.ts`. No fixture was changed.
  `node autobuild/checks/tadb-checks.mjs tests accounts.test.ts:12 objects.test.ts:25 manager.test.ts:8`: `1611 tests passed`,
  `tadb tests ok` (62, 137 and 73 tests in the three files).
- **Every status and review word of Q41.809 and an invented one.** `objects.test.ts`, "statuses" (the words of each kind, `Frozen`, and no
  word at all, through `listObjects` and `getObject` alike) and "reviews" (`Pondering` is the invented one).
- **A budget that cannot be read is null.** "budgets": no amount, words, below 0, too large, unknown or missing type, a shared id that is no id.
- **A parent that is needed and missing is refused.** `throws-*-without-parent.json` of `listObjects`, `getObject` and `findByMarker`.
- **Every member of the `createAccount` input is sent, refused or named in the note.** `manager.test.ts`, "every member of the input": it
  changes one member at a time; the list is typed by `CreateAccountInput`, so a new member does not compile without a line.
- **A lost, an empty and a half answer to it give outcome `unknown`.** `manager.test.ts`, "never two accounts": ten answers.
- `fixtures` (the eight operations), `changed`, `wire`, `scope`: each `ok`.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0.
- Full `pnpm verify`, second run: 1415 test files and 52352 tests passed, 0 failed; 26 files and 46 tests skipped, none of them in this package.

Verify: exit 0
Verify time: 1601 s

Earlier run of `pnpm verify`, on the same code:

1. Red (exit 1, 1433 s), two tests outside this package. Run alone right after, both files passed (62 of 62), and both passed in the second
   run. I did not look for the causes and changed nothing for them.
   - `tools/db/prune-test-tenants.test.ts`, "touches no tenant inside a cutoff, and the long cutoffs differ from the short one (d)": timed
     out after 120 s.
   - `packages/server/test/isolation/oauth.test.ts`, "TOAU attack 1": the snapshot of tenant B differed in `tenant.file_objects` and
     `tenant.integration_connections`. **This is a tenant isolation test**, so somebody should find out why it can fail, even if the
     cause turns out to be another test that writes at the same time.

## Rule 14:

Nothing was copied and no dependency added. The step used what the package has (`request`, `errors`, `money`, `time-zones`). I did not search
npm: the brief forbids a vendor SDK, the country table is Microsoft's own, and splitting a street into lines is a few lines of glue.

## Deviations:

- **A fault in an earlier file, repaired there:** `idFrom` in `src/request.ts` took the text `"0"` for an id, though not the number 0.
  `createAccount` would have reported an account "0". Text of zeros is now no id; the test is in `request.test.ts`. `accountOf` uses the same
  reader, so it now refuses a request that names account "0".
- `src/vendor/words.json` got no words: none of the three files needs one that the check refuses.
- Stricter than the brief, each with a line in `docs/DECISIONS.md`:
  - A search by marker is `unreadable` when the name of a row, or the landing address of an ad, cannot be read. That row may be ours, and
    "none" would lead to a second one. `listObjects` still lists such a row with the careful readings.
  - A `BudgetId` that is there but is no id makes the budget null.
  - `getObject` is `unreadable` for an object with another id than the one asked for, and for more than one entry.
  - `findAccounts` and `createAccount` check the marker like `findByMarker` (`bad_marker`).
  - White space around a part of the address falls away, and white space alone counts as empty.
- `createAccount` refuses a name that does not hold its marker. A name that holds it somewhere else than at the end passes, because it can
  still be found.

## Skipped:

No live check belongs to this step; it needs no account. These readings are unconfirmed, and the notes of the operations say so: that only `[]`
means "none"; the code for an unknown id; whether a search by our customer id finds the accounts of the customers under us; whether the
Aggregator role is needed. No `docs/HUMAN_TODO.md` entry was added, because the brief names none.
