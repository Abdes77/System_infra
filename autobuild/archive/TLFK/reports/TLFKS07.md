STATUS: DONE

# TLFKS07: the approach guard

`mayApproach` (`packages/finder/src/guard.ts`) asks the six questions in the order of TLFKS02a, "The rule", and gives the first no, or the duties of the approach. It reads the table through `lawRowOf` only and never throws.

## Done when

1. `node packages/finder/test/gate.mjs purity surface internal internal.node guard guard.node law-cases`: exit 0, `gate ok: purity surface internal internal.node guard guard.node law-cases`.
   - Every case of `LAW_CASES` against `CASES_LAW`: one test per case, whole answer, in happy-dom and in node; the case is frozen, so a guard that changed it would fail.
   - KLF2, pure half, seed 39107, 100,000 cases. Printed for `CASES_LAW`: allowed 34,778, said_no 4,966, country_unknown 3,802, country_closed 25,913, legal_form 14,045, address_kind 7,108, no_evidence 9,388. The whole answer equals `referenceAnswer` in each. Against `LAW` nothing is allowed that `referenceAnswer` refuses; the counts are the same today, because TLFKS06 closed no row. A failing case is thrown whole (case, answer, reference); a test proves that. The time limit of 60 s: see Deviations.
   - Two rows for one country and channel, one closed, in either order: `lawRowOf` gives the closed one, the answer is `country_closed`.
2. `node tools/verify.mjs --only typecheck`: exit 0. `--only lint`: exit 0 (warnings and infos only, none in the files of this step). `--only check`: exit 0 (`selftest ok: 203 fixtures of 37 checks`). `tsc --noEmit -p packages/finder`, run directly because the typecheck answered in 3 s: exit 0. The package's `tsconfig.json` does not include `test/*-run.ts` and `test/*.test.ts`; the three test files of this step were type-checked once with a temporary config in `.tmp`: exit 0.

`pnpm verify` and `pnpm test:e2e` were not run, as the track's rule says.

Also tested: duties of the row in any order, twice or missing; a new list each time; the default table is `LAW`; values not of their type (a list with a hole, `siteSaysNo: 'false'`, a day inside a list, a broken table, a getter that throws).
13 deliberate faults were put into `guard.ts` one at a time: the tests found 12. The one not found replaces `DUTIES.filter(…)` by the order of the set, which is the same answer while only one duty comes from rows.

Size: guard 65 lines, tests 228. Rule 14: nothing generic here, no search made, no dependency added.

Decisions: (already at the end of `## Final build, track TLFK` of docs/DECISIONS.md in this tree)

- TLFKS07: "anything unexpected closes": a value that is missing, not of its type or throws when read gets the no of the question that reads it (`siteSaysNo` that is not exactly `false`: `said_no`; a case that is no object too). A channel other than `call` is asked for address and evidence like a letter.
- TLFKS07: a law row that carries a duty `@erp/finder` does not know counts as closed (`country_closed`): the duty could not be handed on to the letter or the caller.
- TLFKS07: the tests of 100,000 cases have no time limit of their own (the calling session's order, against the 60 s of the brief); cases and reference answers are made while the tests are collected, so each test holds the guard's work only (0.5 to 1.3 s on the busy machine, vitest's limit 5 s).

Deviations:

- The brief gives the test of 100,000 cases a time limit of its own of 60 s; the calling session ordered that no test gets one. The order was followed: vitest's 5 s holds. Making the cases and the reference answers is outside the tests, as in `law-cases.test.ts`.

Skipped: none.
