STATUS: DONE

# TIMPD1S05 · Harden: independent review

Second attempt: the first was refused only for the form of this report (`Examined:` and `Findings:` stood in headings, so no line began with the word); code, tests, trials and the full verify are those of the first attempt, unchanged.

No report, review report or commit body of S01 to S04 was opened, before or after the findings were written. (Seen without looking for it: the subject lines in `git log`, and the `- TIMPD1S0x:` lines of `docs/DECISIONS.md`, which the brief lists.)

Verify: exit 0

Verify time: 1708 s, 1442 files passed (26 skipped), 52421 tests passed (48 skipped). This is the reviewer's full run, made after the repairs in `autobuild/reports/TIMPD1S05.review.md`; the builder's run before them took 1674 s and exited 0 too. Q40.614 in the reviewer's run: 1164 ms of CPU. The copy `.tmp/timpd1/verify-TIMPD1S05.json` and `.exit` (11:16:55) are newer than every file of the track.

## Done when

- `pnpm test packages/server/test/intake/decide`: 9 files, 531 tests passed (run again in the second attempt). The plan's count without a database: "531 tests passed without a database", exit 0, with every title and least number of S01 to S04.
- The 7 items examined and the findings are below. `autobuild/reports/TIMPD1S05.trials.json`: 42 different changes (keys 10, candidates 9, fields 11, gate 7, compare 5), each with failing tests that exist; the plan's check exits 0.
- Each repaired finding has a test in `packages/server/test/intake/decide/review.test.ts` (10 tests). With the three old source files in place 9 of 9 failed (afterwards one input was exchanged and one, a very long text, added); the tenth is for the trial nothing caught (finding 7) and fails when that rule is broken.
- Type check of the test folder (the plan's `tsc --noEmit -p .tmp/timpd1/tsconfig.json`): exit 0. The plan's ground check: exit 0. `git status` shows only "Owns" and `autobuild/state.json`, which was changed before this step began.
- `pnpm typecheck`, `pnpm lint`, `pnpm check`: exit 0 each (the same phases as `node tools/verify.mjs --only …`, contract C1; used so that the full verify's files in `.tmp/verify` were not emptied).
- Full `pnpm verify`: exit 0, with the commands of contract C1.

## The examination

Examined: the 7 items of the brief, one after another:

1. **D5, line by line.** The table was written anew from the design in a throw-away script and compared with `decideField` for every combination of 5 source states, 4 values here, 5 bases, `required` and 4 `wins`: 800 of 800 equal, base and flags included. Every line is met (160, 160, 60, 84, 84, 168, 12, 24, 48 times). Cases that hold each line: `Q40.609 D5 line 1` to `line 9` in `cases/fields.ts`. Branch in `fields.ts`: the comment `// D5 line n` stands at each. Inputs a neighbouring line would answer (source / here / base):

   | Line | Input | Right | With the order changed, or the line gone |
   | --- | --- | --- | --- |
   | 1 | unread / empty / unknown | keep, was | 8 would take |
   | 2 | empty / empty / unknown, required | same | 3: keep with an issue |
   | 3 | empty / A / empty value, required | keep, src, issue | 4: keep, was, no issue |
   | 4 | empty / A / empty value | keep, was | 6 would ask |
   | 5 | empty / A / A | take | 6 would ask |
   | 6 | empty / A / B | ask, was | 7 would keep and move the base |
   | 7 | empty / A / unknown, `wins: source` | keep | 9 would take |
   | 8 | A / empty / unknown | take | 9 would keep |
   | 9 | A / B / unknown | keep, differs | it is the last line |

   The pairs 1/2, 4/5 and 7/8 exclude each other (source = here = base is line 2), so their order cannot matter; removing any of these lines does change answers.
2. **A person's value lost.** No repair needed in `fields.ts`. A base that equals the value here by chance, and one left by an earlier `ask`: point 1 for the chain session. Line 3 and then a filled source: asks, or takes only with `wins: source`. A lost base: 7 and 9 keep, 8 fills only an empty field (known, S03). An edit after a decision: `decideField` cannot see it; D15 closes it with `record_version`. An emptied field that comes back: with a known base line 6 asks. Two stored forms: money members in either order and `-0` are one value; NFC and NFD text are two, which without `wins: source` can only keep or ask; a list in another order is two, point 2 for the chain session. Ids: a line end inside a project or field id lets two hashes meet (`a`, `b⏎c` and `a⏎b`, `c`); ids come from `newId()`, and canonical JSON has no bare line end, so it cannot happen with real ones.
3. **Two people as one.** Read and tried: a record that is also a candidate of an undecided row, taken and free holders in the first and in a later field, one key in two rows of which one is undecided, holders that are all taken, one record by two fields, equal keys of different fields: right, held by cases and by the comparison with the rule in words. `www.`, ports, upper case in a path, a query: right. Turkish: `IŞIL` and `Işıl` have different keys, which misses a match and joins nobody. Arabic with and without vowel signs: the same. Repaired: extensions, `#/…`, `http://www.`, texts of marks only, hidden characters (findings 1 to 4). The extension rule was compared with `libphonenumber-js` over generated spellings: 10,518 texts in which it reads an extension, 0 with a key, and no key lost for a text without one. Growth: finding 5; after the repair 5,000, 10,000, 20,000 and 40,000 rows and records with two shared keys take 30, 40, 63 and 182 ms.
4. **The gate.** Every number and share of D13 and correction 1 has a case at, and one past, its edge, per object, and for the sum where the sum is judged; the trials with `>=` for `>` are caught. An object without links stops from 201 changed and 501 new on. Many small objects: point 3 for the chain session. Numbers that are not whole, negative or `NaN`: finding 6.
5. **The comparison.** Nothing to repair. The groups are one `if … else if` in the order of correction 3, so no row counts twice; one in no group stays in `unexplained`, which is signed. Equality is decided on `bigint` (rounding tried as a trial, caught). A currency on one side only is a difference. `read: NaN` does not agree; an amount that is not whole is a `RangeError`.
6. **The tests.** 42 trials, one change at a time, the file restored after each. One was caught by nothing at first (NFKC for NFC in `textKey`): finding 7. All trials ran after the repairs; the ones for finding 7 and for the extension rule ran again after the last edit of what they break. The whole list took 5 minutes, not one, because each run plays the 10,000 histories.
7. **Purity.** Imports are those the contract allows (`pure.test.ts`). `leads-resolve.ts` itself imports `newId` of `@erp/db/id` and `libphonenumber-js`, which D3 accepts. Nothing given to a function is changed; the suites hand over frozen input. `matchRows` no longer keeps a reference to a caller's list either.

## What was found

Findings: 7, all repaired; files are in `packages/server/src/intake/decide/`, tests in `review.test.ts`.

| # | Severity | Where | Input that shows it | Repair | Test |
| --- | --- | --- | --- | --- | --- |
| 1 | high | `keys.ts:63`, phone | `+1 212 555 0123 ext. 12` and `… ext. 34` had one key: everybody behind a switchboard is one person | no key when the text shows an extension | "a telephone number with an extension has none" |
| 2 | high | `keys.ts:81`, `webAddressKey` | `https://app.example.com/#/people/17` and `/18` had one key | no key for a page after `#/` or `#!` | "a web address with a page after its # has none" |
| 3 | medium | `keys.ts:83`, `webAddressKey` | `http://www.`, what a form shows before anybody types, had the empty text as key, so all such rows were one | no key | "a web address without a name after www. has none" |
| 4 | medium | `keys.ts:96`, `textKey` | `---`, `...` or three zero-width spaces were a name | no key without a letter or digit; hidden characters do not count towards 3 and stay in the key | "a text without a letter or a digit has none", "hidden characters do not make a text long enough, and stay in the key" |
| 5 | high | `candidates.ts:112`, list of `several_records` | thousands of rows and records with a shared key and a second field: a list per row, rows times records (4,000 rows and twice 4,000 records: 3.5 s, 32 million ids) | the list is made when it is read, and the last one is kept; values and type unchanged | "one key each that all rows share", "one shared key and one of its own per row" |
| 6 | high | `gate.ts:38`, `judgeRun` | `cleared: NaN` answered `go`; `cleared: -10` in one object hid 60 emptied values of the others | `RangeError` for a count that is not a whole number from 0 on | "a count that is no whole number from 0 on", "a negative count of one object cannot hide what the others empty" |
| 7 | low | tests of `textKey` | NFKC for NFC (`Unit ²` = `Unit 2`) was caught by no test | test added, code was right | "texts whose signs only look alike have different keys" |

No case, assertion, floor or number of S01 to S04 was changed.

For the chain session:

1. **D5, line 5, after an `ask`.** The base is still the old value A while a person looks at "B there, C here". If they type A instead of answering, the next run finds the base here and takes B without asking. The model of KIMP51 does not count this as a loss (the value equals the last one agreed on). Closing it needs a change of D5, or a hold that remembers the question.
2. **Lists have an order (TIMPD2).** `multiChoice` is stored in the order of the field's options. When somebody reorders the options here, an unchanged source value gets another hash and counts as changed there; with `wins: 'source'` it then overwrites a person's edit. `FieldFacts` has no field type, so the caller must bring both sides and the base to one order, or drop the base.
3. **The gate per object.** Ten objects with 200 of 200 records changed, or 500 new ones each, go unseen (2,000 and 5,000 records): D13 ties both to the object's links, and cases of S01b say so. A limit for the run would need a line in D13.
4. **D3's table** needs the lines for extensions and for `#/…`, `#!…` (as C7.12 for a query). `https://example.com/team#anna` and `#peter` still share a key: D3 leaves a fragment out, and a case of S01 holds it.
5. **TIMPD2 reading `recordIds`.** Where several fields name records, a list is built at each read. Read it once per row and cut it; reading the whole list of every row still costs rows times records when each row also has a key of its own.
6. **`matchRows` answers by `rowNo`.** Two rows with one number in a call would share an answer. The primary key of `tenant.intake_rows` rules that out within an object.

Deviations:

- Findings 1 and 2 go beyond the letter of D3's table, as C7.12 already does for a query. They were repaired and not only reported because they make two people one, and no key is the safe side; a `- TIMPD1S05:` line records it and point 4 above passes it on.
- The trials took 5 minutes instead of about one (42 instead of 12).

Existing code (rule 14): nothing generic was written, so nothing was searched for; the reading of telephone numbers stays with the installed `libphonenumber-js`.

Skipped: none.
