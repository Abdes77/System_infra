APPROVED: the join (9e5bc430b6) loses no protection of either parent; two statements were untrue and three gaps in the tests are closed.

Independent review (docs/REQUIREMENTS.md section 12) by an agent that did not see the work. `call.ts` was read whole in the join and compared with both parents.

## Found

| # | Severity | What | Done |
| --- | --- | --- | --- |
| 1 | low | "Equal names lose nothing" holds only for names cleaned after the parsing. Two secrets sent back as names, as they are, are made equal in the bytes; the JSON parser keeps the last (both parents: the same). Nothing leaks | THREAT_MODEL, DECISIONS, JOIN2.md and the comment say it; a test shows both cases |
| 2 | low (tests) | Three planted faults turned nothing red: `clean` forgotten in the second try of a read (also on main); `clean` not taken from a declared name after a second try; a declared name spared a token below the outermost names | a test for each, each planted again: red |
| 3 | low | TIMPVM-F3 is repaired in main (`saidNo`, `OUR_FAULTS`, `pauseRefresh`), the row was open | row closed; both codes are tested for the three connectors; HUMAN_TODO 12.TIMPVM-6, BUILD_REPORT and the hand-over of TIMPVM say so. `features.ts` had no such sentence |
| 4 | note | The merge doubled a block of call.test.ts (`resetModules`, `closeConnections`) and a `/**` in call.ts | removed |
| 5 | low, open, as on main | A value `deriveSecrets` made that the request does not carry is not cleaned from the first answer. Seen by reading and by a planted fault (`known` without the derived values: green) | none; the vendor never got such a value |

## Judged

1. **Attacks through `callConnector`.** Random secrets of 1 to 5 characters (letters of the placeholder, digits, regex signs, quotes, backslash, U+0000, private use, half surrogates), three at once, in escapes, beside whole and cut placeholders: 91 readable rounds in output, `body.read` and detail, none left standing (a smaller one is kept in call.test.ts). A platform value beside every second cut of a typed text, right and wrong guesses, plain, escaped and percent-encoded: answers equal, no piece left. The numbering adds only ` (n)`, writes over no real name, `__proto__` stays a plain name.
2. **Text by text.** Main's mark stood between the texts, so its joined search never found a secret split over two. Nothing is lost; THREAT_MODEL names the split.
3. **Time**, whole call with `body.read`, CPU, one run each, other work on the machine. 5 MiB: names 2.7 to 3.7 s (main 4.6 to 4.8), one-letter texts of a secret 1.9 (main 1.4), all else under 1.6 s. 239,342 names made equal: 0.7, 1.4 and 2.4 s for 1.25, 2.5 and 5 MiB, so by the length. With a platform value at most 3.6 s (names).
4. **Second try, own client, account hosts, retry-after**: the code is main's, line for line; only `cleanDeclared` is added.
5. **`sources`**: every operation of google.ts and microsoft.ts gets `['import']` or `['test']` from one line; `mayCall` runs before the refresh and the secrets. Data sources and scheduled imports need `rows`, which none of them has. The import runner and the connection test work (positive controls).
6. **Merge**: no file of either parent is lost; packages/db, permissions, sign-in, middleware, procedures and workflows equal main. No test name of main is gone but the title that lists the feature keys. No frozen contract file changed. No doubled entry in the lists or catalogs.

## Planted faults (14, one at a time, restored)

Red: tokens of the first try not cleaned (6); record cleaned with the first search (1); numbering writes over a real name (1); wire forms (2), percent forms (3), `\/` form (1) left out; headers not cleaned (9); body handed on as received (6); `check_access` open to workflows (3); and the three of row 2 since their tests.
Green, accepted: declared names after a second try without the platform values (the caller typed that name itself); derived values (row 5).

## Tests

`ERP_TEST_ENV=split`, on the final code: packages/egress/test, packages/server/test/connectors and packages/server/test/intake/sources: 98 files passed, 1 skipped; 6,648 tests passed, 0 failed, 3 skipped. `typecheck`, `check` and `frozen --reviewed` 0; biome on the changed files 0.

## Not checked

Full verify, browser suites, K1, K6, the count baseline (six new cases are not in it), anything against Google or Microsoft.
