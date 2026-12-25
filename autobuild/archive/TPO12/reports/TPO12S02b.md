STATUS: DONE

# TPO12S02b: What an answer that is no success means

New: `packages/posts-wire-google/src/errors.ts` (`CODES`, `Code`, `failed`, `errorOf`, `readAnswer`), `test/errors.test.ts`; one line in `docs/DECISIONS.md`.

## Done when

- `test/errors.test.ts` (each row; each rule; 400, 401, 403, 404, 409, 429 with `''`, HTML, `{}`, `[]`, wrong `code`, wrong `status`; 500 to 599 with every word of the table; 2,000 generated answers, seed 20261225; planted token, signed address and words in message, details and headers): `pnpm test packages/posts-wire-google` gives `Test Files 6 passed (6)`, `Tests 476 passed (476)`.
- Every code of `CODES` has the contract's form and stands once: the `CODES` tests in the same run.
- Gate commands: `node autobuild/steps/tpo12-checks.mjs step TPO12S02b` gives `tpo12 step TPO12S02b: ok`; `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` each exit 0 (lint's warnings and infos do not fail it).
- Rows that differ from the research page: none.
- Rule 14: nothing generic in this step.

The full `pnpm verify` is the session's (TPO12-COMMON section 4); I did not run it, nor `verified TPO12S02`.

Deviations: none. Choices the brief left open are in the `TPO12S02b` line of `docs/DECISIONS.md`.

Skipped: no live check in this step. The quota member `quota_limit_value` stays an assumption of the research page (live check `not_approved`).
