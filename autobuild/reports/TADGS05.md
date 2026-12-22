STATUS: DONE

# TADGS05 · Accounts and targets

One item holds only in part: a cut or changed cursor throws when its form is broken, not when whole numbers are left. See item 3.

## Done when

`pnpm test packages/ads-wire-google`: `Test Files 16 passed (16)`, `Tests 1090 passed (1090)`. The two new files are `test/accounts.test.ts` and `test/targets.test.ts`.

1. **The three folders of fixtures pass; a whole walk ends and names each client once per manager.** Every `build*` fixture goes through `expectRequest`, every `answer*` and
   `error*` through `parse` with `toEqual`, and `unknownNames` is empty for every request built. The walk runs against a small invented Google that checks address, login and query:
   two managers with the same two clients give `7001/5001, 7001/5002, 7002/5001, 7002/5002` and end. Also walked: a client reached directly too, closed accounts in between,
   1,000 clients (two full pages, then an empty one), nothing reached.
2. **`accountOf` gives null for the first turn and the asked account for the others; `findTargets` names `ctx.accountId`.** The walk compares the list of asked accounts
   (`[null, '7001', '7001', '7002', '7002']`); every `findTargets` request, the harmless read included, is checked against `ctx.accountId`.
3. **Foreign, cut and changed cursors throw a `TypeError`: partly.** 23 such cursors throw in `build` and give class `unknown` in `parse` (foreign, of another list, cut in the stage,
   between bytes or behind a comma, changed in version or stage, wrong ids, a condition inside).
   **Not caught:** a cursor cut or changed so that whole numbers are left. Of the 43 possible cuts of the cursor for `9876543210,1234567890`, 13 are such, and it then reads as
   another or shorter list of ids; accounts could be missing without an error. The cursor has no check sum, `src/cursor.ts` is not owned by this step, and its form
   `g1.<stage>.<token>` is fixed by TADGS04a and its test. Such a cursor still asks only for well-formed account ids, each with itself as login (test "cut anywhere it throws or
   asks for no more than before"). To close it: a check sum inside `writeCursor`/`readCursor`; the fixtures use `writeCursor`, so only the test of the text's form would change.
4. **`pnpm verify` ran to its end**, once; after it nothing changed but this report. `Test Files 1398 passed | 26 skipped (1424)`, `Tests 51528 passed | 46 skipped (51574)`.
   This step skips no test.

Verify: exit 0 in 1566 s

- That is over the 1,000 to 1,400 s the brief calls normal. No limit was raised.
- `packages/server/test/limits/import-start.test.ts`, run alone before verify, passed (9 tests).

## For later steps and `WIRE_NOTES`

- An account reached directly and through a manager, or through two managers, is listed for each, with another `managerId`. The caller has to join them.
- An account whose error has class `permission` or `notFound` is left out without a word, as Q41.610 says. That class also holds errors that are not about one account
  (`MISSING_TOS`, `CLOUD_PROJECT_NOT_APPROVED_FOR_PRODUCTION`): if Google gives one of these for every account, the list ends empty and without an error.
- If a later page of a manager's clients fails that way, the clients already given stay and the rest of that manager is left out.
- `accountOfClient(row, managerId)` takes one element of `results` (`{ customerClient: { … } }`), not the object inside it.
- One client row without currency or time zone makes the whole page unreadable (class `unknown`); it is not left out silently.
- `findTargets` gives places by their English name only.

Fixture corrections: none.

Deviations:

- Cursors: item 3.
- A blank search text gives an empty list through the harmless read, as "From earlier reviews" says, not the `TypeError` of "Interfaces". An error of Google on that read is given as it is.
- Beyond the brief, class `unknown` when Google answers about another account than the asked one, when a name of the first turn is not `customers/<number>`, and when client ids
  do not rise (that page could repeat for ever). A client with two rows on one page is given once.
- Three lines in `docs/DECISIONS.md` under "Final build, track TADG".

Existing code: the package's own helpers only. The fixtures and section 6 left no request shape open, so no package was searched or opened, no page of Google was read, nothing was
copied and no dependency was added.

Skipped: none. No live check belongs to this step; no screen was left out.
