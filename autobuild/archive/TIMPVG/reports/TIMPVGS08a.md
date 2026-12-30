STATUS: DONE

`cleanData` in `packages/server/src/connectors/call.ts` has exactly the lines of the brief; nothing else of that file changed.

## Done when

1. **The tests, in the describe `a cut mark` of `call.test.ts`** (8 tests, all passed):
   - Two tests of 5,000 calls each through `callConnector`, for a named value of one private-use character and for one that ends with one:
     none rejects, every output equals the cleaning text by text. They take about 5 s each; their time limit is 120 s.
   - Three tests with a planted mark, one for a value that is, ends with or starts with such a character. They show that the mark was cut,
     so the rare case does not depend on chance.
   - The connector `calltest_cut`, which names U+E000 to U+F8FF: `{ one: 'text', two: 'texts' }` and `{}` unchanged, a real secret beside them cleaned.
   - The detail of an error (`readError`) and the data of `body.read` in the same case: cleaned data.
   - The mark differs between two calls, and no number is drawn before the texts are read.

   Figures, from a throwaway run of the same two tests with 40,000 calls each:

   | Named value | Calls | Mark cut | Rejected or wrong |
   |---|---|---|---|
   | one private-use character | 40,000 | 58 (0.145 %) | 0 |
   | ends with one (`k` and the character) | 40,000 | 3 | 0 |

   At 5,000 calls a cut is therefore likely for the first value (about 6) but not certain for the second (about 0.4 expected): there the
   planted mark is the proof.

   Planted faults, each red, the file put back after each (compared byte by byte):

   | Fault | Red of the 8 | What it says |
   |---|---|---|
   | `joined` always taken | 6 | `calltest_cut`: `{ one: 'text', two: 'texts' }` not equal; 7 wrong of the 5,000 calls |
   | the mark a fixed string | 6 | "the mark is another one for each call": 0 numbers drawn instead of 8 |
   | the old throw put back | 6 | `the cleaned texts do not fit`; 6 of the 5,000 calls rejected |
   | the mark drawn before the texts are known | 1 | 8 numbers drawn at the first read instead of 0 |

2. **The gate's test command** (`packages/server/test/connectors` and `run.test.ts`): exit 0, 16 files, 481 passed, 0 failed, 0 skipped.
   `output cleaned at once` 4 passed, `a cut mark` 8 passed.
3. **Type check of `call.test.ts`**: 0. **Phases**: `--only typecheck` 0, `--only lint` 0, `--only check` 0.
4. No full `pnpm verify` was run (gate note).

`docs/DECISIONS.md` has four `TIMPVGS08a` lines, and the two `TIMPVGS07` lines about the throw are corrected in place. `autobuild/FINDINGS.md`: F2 is marked
repaired, F3 names the causes that are left. No text of ours says that `cleanCall` uses `cleanData` (searched), so nothing was corrected there.

## For the reviewer

- "The count fits and a text still moved", by reasoning only, not run: a cut can only take marks away, since `[secret]` holds no private-use
  character. So the count fits only if the answer's own texts complete a mark they cannot foresee. The old code had the same limit.
- I did not run the old, the main and the new function side by side; the brief gives that to the review.

Deviations:

- The 10,000 calls run without writes: the connection's row is read once, a stand-in gate answers at once and `commitChange` is turned off. Only the
  lookup of the platform's own hosts still reads the database. Reason: the brief asks to keep the database out of the way of other tests. The
  tests of `calltest_cut` and of the drawn mark use the real database and the local server.
- `call.test.ts` now mocks `node:crypto`, `@erp/egress` and `@erp/db` with pass-through versions, so it runs in the project `node-isolated`.
- `TIMPVG-F1` in FINDINGS still names "when the cleaned texts do not fit" as a second cause. That entry is not this step's; F2 now says that this cause is gone.
- No package was searched for: this is the platform's own code.

Skipped: none.
