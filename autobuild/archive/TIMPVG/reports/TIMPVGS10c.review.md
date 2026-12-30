# Review of TIMPVGS10c

One problem fixed, one wrong sentence corrected. No secret was found that comes out. No path of the list the builder may not change was changed, and no frozen contract file.

## Problems found

1. **Medium, fixed: a short token renamed the declared outputs.** `packages/server/src/connectors/call.ts`. Real `http` connector, bearer token `t`, one declared output `note`: the output was `{"s[secret]a[secret]us":200,"no[secret]e":…}`, before the track `{"status":200,"note":…}`. With the token `e` it was `not[secret]`. A workflow step then finds its declared output empty. It came with TIMPVGS10a (the output is cleaned of the sent secrets too, its names as well); this step's tests did not see it, because they read whole answers and never a declared output.
   - Now `cleanOutput` cleans the names the operation or the caller declared, and `status` of an operation with declared outputs, only of what they were cleaned of before the track. Every other name is cleaned of everything.
   - Test: `the token %s renames no declared output, and is cleaned from a name of the answer` (`e`, `t`, `note`, `status`). For it, the operation `say` of the test connectors declares an output `note`. Red with the repair taken out (4 tests), with declared names not cleaned at all (4), and with the vendor's names not cleaned of the sent secrets (3).
   - Not changed: a named value or a caller's `clean` value that is part of a declared name still renames it, as it did before the track.
2. **Low, corrected in words: DECISIONS and the head comment said too much about the placeholder.** "`[secret]x` with the secret `t]x` is `[secret]`" holds for the cleaning in `call.ts` only, not for a token the gate cleans (see b). A line in docs/DECISIONS.md and one in the head comment say so.

## Point 6

"Old" is 06cb95d67, "before" is 33989b319. For a to c a temporary test ran the three versions of `callConnector` side by side, with the real gate and a local HTTPS server; it is removed.

- **a. Holds after the repair of problem 1.** Tokens `e`, `secret`, `t`, `]`: 24 answers read whole and 8 through the `http` connector, all equal to old. Before the repair 4 of the 8 `http` answers differed (tokens `e` and `t`), in the names only. `body.read` gives the same as one cleaning in all 24.
- **b. Holds in part: no secret left, never longer than before the step, but half a placeholder can be left.** 140 answers with the sent tokens `t]x`, `x[s`, `]x`, `x[`, `][`, `[secret]` and `x[secret]y`, as sent and in JSON escapes.
  - Half a placeholder: when the vendor itself wrote a placeholder that the sent token reaches into, `a [secret]x b` with `t]x` gives `a [secre[secret] b`, and `a x[secret] b` with `x[s` gives `a [secret]ecret] b`. The gate does this in the bytes, before `call.ts` sees them, and old gave the same. What is left is the vendor's own text. I left it: a repair belongs in `packages/egress/src`, which the brief freezes, and would make the output differ from old, against a. Values cleaned only in `call.ts` (named, caller's `clean`) leave no half; the step's tests hold that.
  - After a cleaning, the end of a placeholder and the text behind it can spell such a token (`[secret]x` holds `t]x`). Those letters are the placeholder's, as the builder's report says.
- **c. Holds.** `x [secret] y[secret][secret]` and the name `[secret]` come out unchanged when read whole; the text also through `http`.
- **d. Red**, as it should be: 1 test, `sent in the URL: what was read, as sent and in JSON escapes`.
- **e. Holds.** 82,500 generated answers (three seeds of 27,500; 267,254 single texts), with placeholders and pieces of them in the texts.
  - 6,285 texts differ. In each, a form of a secret overlaps a placeholder that stood in the text. No answer differs without such a text in it.
  - 258,147 texts under 400 characters equal a slow reference that joins overlapping stretches. No text is longer than old, none grows when cleaned again, and no secret is left (checked for secrets that share no character with the placeholder).
  - In 6 comparisons the old code threw on its cut mark (TIMPVG-F2) and the new one did not.
  - The functions were cut out of both files. My repair does not touch them.
- **f. One of the two should be seen by a test, and is.**
  - `record` without its cleaning: red, 3 tests. It is the only cleaning of a refused or failed call's record.
  - `cleanResponse` without cleaning the record: green, 85 of 85. No test should see it: `record` cleans the same values again, and `callConnector` uses `res.call` only there. An operation's `read` is also handed it, but what it returns is cleaned. It is a second layer, so I left the code and added no test.

Each fault was planted in `call.ts` and the file put back byte for byte (sha256 compared).

## Checks

- `pnpm vitest run packages/server/test/connectors packages/server/test/intake/sources packages/egress/test`: exit 0; 50 files passed, 1 skipped (live egress); 2,608 tests passed, 3 skipped.
- `tsc` of call.test.ts: exit 0. Typecheck beside lint: both exit 0. `node tools/verify.mjs --only check`: exit 0.
- No full `pnpm verify`, as the brief says.
- Read, not run again: the figures of MUST-1, the builder's 25 faults, and the sentences of THREAT_MODEL, which the builder tried through `callConnector`.
- Nothing was copied from elsewhere, so `THIRD_PARTY.md` needs no row.
- PostgreSQL was running when I began and still runs. I left no server of my own.

Changed: `packages/server/src/connectors/call.ts`, `packages/server/test/connectors/call.test.ts`, `docs/DECISIONS.md` (two lines at its end).
