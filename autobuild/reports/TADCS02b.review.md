# Review of TADCS02b

No answer in the three tables is wrong by the spec. Five definitions or notes in `place.json` were incomplete and are mended.

Changed after the full run: packages/server/test/advertising/results/oracle/place.json,
packages/server/test/advertising/results/oracle.ts, packages/server/test/advertising/results/oracle.test.ts

## Found and changed

All in `oracle/place.json`. Later steps sort real rows by the sentences in `means`, and the file is frozen after this step.

1. **Medium. LinkedIn without a pair to tie (default 33) had no fitting target value.** An origin without an ad group, or with one
   still not ours after 7 days, is sent untied. Read by the old words it was `not_ready` and would wait for ever. It is now
   `own_kind`; an unknown ad group younger than 7 days is `not_ready`.
2. **Medium. Rows that no measured run can hit.** TADCS16b wants no row of the oracle at 0 hits, but P07, P31 and P32 contradict
   their own facts (P31, P32: Meta and TikTok have one target for both kinds, so a `qualified` cannot wait for people while it is
   there). They stay, because every combination needs a row, and now say why in `unreachable`, an optional member of `OracleRow`.
   A new test pins the list to these three.
3. **Low. Closed and connected again, but the new row cannot be used now**, fitted no account value. It is `unusable`: it waits
   (Q41.1714, 1 and 2).
4. **Low. Exactly 24 hours of default 38** had no value, and the report lists it as open. Default 38 and the brief of TADCS11
   ("24 hours have passed") settle it: `won` goes at 24 hours. The line in the builder's report is overtaken.
5. **Low. A `qualified` that ended `skipped` by an answer of the platform** (`too_old`, `in_future`, `no_match_key`) fitted
   `won_after_sent` by the sentence and `won_after_unsent` by its bracket. A request went out: `won_after_sent`, as for `refused`.

Items 1, 3, 4 and 5 change definitions only, no answer. No test can prove them; they were compared with the text.

## For the track session

- TADCS16b, "none of them 0": except the rows with `unreachable` (P07, P31, P32).
- For `docs/DECISIONS.md`, beside the builder's lines: `- TADCS02b (review): place.json marks P07, P31 and P32 as unreachable: they
  complete the table, and TADCS16b may leave them at 0 hits.`

## Checked, without a finding

- 23 combinations worked out from Q41.1710, Q41.1714 and the defaults before the data was opened, 15 for consent and 8 for place;
  the five the brief names are among them. All agree with the tables.
- Every row of `consent.json` (25), `place.json` (51) and `doubt.json` (34) read against the spec and the defaults; `decidedBy`
  against what `mayRepeat` is given (TADCS04) and what the claim sees (TADCS12a); the readings under "Not settled by the spec".
- `planted.json`: 16, `send_untied` and 13; each `file` against the step that owns it, each `foundBy` against the counts of
  Q41.1729 and Q41.1730. TADCS16a and 16b have to use these count names.
- `oracle.ts` imports only `node:`, holds no rule, and throws for none, two, missing and unknown facts.
- `wire-shape.ts` against `wire.ts.txt`: the test compares whole declarations with their comments.
- No attack case, contract file or file of another step was touched; nothing was copied from elsewhere, so `THIRD_PARTY.md` needs no row.

## Run after the changes

- `tadc-checks.mjs tests` on both files: 87 passed; `free`: ok; `scope TADCS02b`: ok.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each. The test files were also checked once with
  `tsc`, which the repository's typecheck does not do for them: no error.
- The full `pnpm verify` was not run (TADC-common section 1).
