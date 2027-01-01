# TIMPD1S02 · Review

No changes needed.

## What was checked

- **`matchRows`** against C4, C7.2 to C7.5, D7 and point 2 of the design review: holders are counted before the taken ones are left out, a later unclear field counts, rows with another answer still count for `several_rows`, sorting, order of the map, a short `keys` list, one id twice under a key. No mistake found.
- **The tests catch broken rules:** ten variants of `candidates.ts`, each with one rule broken (on copies, removed again), made 1 to 11 tests fail each. Two of them, both about when a shared key counts for several rows, are caught only by the step's own test in 3,000 small worlds, so that test must stay.
- **`matchKey`, `isMatchType`, `keyHash`** against C4 and D3, also with odd web addresses and telephone numbers: as the contract words them; the doc comments say what the brief asks for.
- **Scope, copies, secrets:** nothing outside "Owns" but the build's own files; no frozen contract file changed; nothing copied from elsewhere; no secret; the `DECISIONS.md` line is in its section.
- **Commands:** all checks of the plan for this step exit 0 (215 tests without a database; 150 in the two files of the step; type check of the test folder; typecheck, lint, check).
- **Full verify:** not run again, as C1 says for a review that changes no file under `intake/decide`. The copy (exit 0) is newer than every file of the track.
- **Speed**, 100,000 rows and records, 5 readings each on a machine that may not have been idle: 1 field 164 to 341 ms, 2 fields 267 to 481 ms, 3 fields 351 to 718 ms. That is slower than the step's report and, with 3 fields, not always under the brief's half second; Q40.614 allows 2 s.

## Open points, for the chain session and TIMPD2

None is a mistake of this step: the code follows the contract, and a change belongs there.

1. **Memory and time with two shared keys (medium).** C4 asks for all candidate ids per row. When n rows share two keys that n records have, the work grows with n squared: 1,000 took 0.16 s, 2,000 0.7 s, 4,000 3.0 s. Tens of thousands (a town and "unknown" as match fields) could stop the job. The same growth is expected, not measured, for one shared key plus a key of the row's own. TIMPD2 needs a limit in the contract, for example the first 20 ids and a count.
2. **Telephone extensions (medium).** Confirmed: `+1 212 555 0123 ext. 5` and `+12125550123;ext=6` have one key, so two colleagues at one switchboard can be `one`. `normalizePhoneKey` may not be changed here. C7.5 holds such a match in an unseen run only.
3. **Fragments of web addresses (low).** Confirmed: `https://example.com/#/p/1` has the key `example.com`, as C4 says. It is the risk C7.12 settled for queries.
