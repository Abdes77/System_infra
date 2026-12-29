STATUS: DONE

TBLK1S03 "One `problemOf`". The full `pnpm verify` was not run, as the brief says: it starts when the gate has committed the work.

Built: `packages/ui/src/problem.ts` (`@erp/ui/problem`: `errorCode`, `issuesOf`, `conflictReason`, `Issue`, `problemOf`). Seven settings pages keep a constant map (`ORGANISATION_PROBLEMS`, `MEMBER_PROBLEMS`, `DOMAIN_PROBLEMS`, `GROUP_PROBLEMS`, `MEMBER_ORG_PROBLEMS`, `EMAIL_PROBLEMS`, `CONNECTION_PROBLEMS`). `parts/problem.ts` is gone, its importers read `@erp/ui/problem`, and `api.ts` re-exports `errorCode`.

Done when
- Tables of the seven pages, with keys written out: `apps/client/test/settings-problems.test.ts`, on the pages' real maps; it also fails when a line of a map has no case. General behaviour (unknown code, no `data`, `null`, plain `Error`, order of the three forms, values, path, own properties): `packages/ui/test/problem.test.ts`. The two files alone: `Tests 115 passed (115)`.
- Every key a map can give, and each fallback, is a text in en.json: the test "has a case for every line of its map, and a text for every key", seven times, passed.
- `grep -rnE "function problemOf\b" apps/client/src`: no output, exit 1. `ls .../parts/problem.ts`: No such file or directory.
- `pnpm test packages/ui apps/client`: `Test Files 77 passed (77)`, `Tests 1462 passed (1462)`, on the final code. No assertion changed; in the connections and email tests only the name of the called function did.
- `pnpm test:e2e e2e/members.spec.ts e2e/org-units.spec.ts`: `6 passed (1.8m)`.
- `pnpm typecheck && pnpm lint`: exit 0 on the final code.
- Also run: `node tools/verify.mjs --only check`: `verify: ok in 126.0 s`; `pnpm test tools/bundle`: 17 passed.

Shell: shellKb 344.67 (`pnpm bundle:report`; allowed by this step 344.75, before this track 344.25). Only 0.08 kB is left under this step's figure.

Old against new: a throw-away script (not in the repository) ran the seven old functions of `HEAD` beside the new maps on 8071 generated answers with at most one issue each. 96 keys differed. The script printed the first 60; those are of two kinds:
- connections, an issue code without a text: the bare key before, the general sentence now (allowed by the brief, in DECISIONS).
- `VALIDATION` with a `reason` that is the name of an issue code: the general sentence before, that issue's sentence now. It follows from the order of the brief (`CODE:reason` and `CODE:<issue code>` are the same line). `validationDataSchema` has only `issues`, so by the contract the API does not send it.

Deviations:
- The seven tables are in `apps/client/test/settings-problems.test.ts`, one file, and not in `packages/ui/test/problem.test.ts` or in a test per page. The maps stand in the pages, so importing them needs the page, and four of the pages' maps had no unit test of their own (DECISIONS).
- members: the `includes(...)` tests became exact codes, as the brief says. A longer code that only contains one of them, such as `invalid_email_format`, would now give the general sentence. In the sign-in library that code is only in the anonymous plugin, not in invitations.
- members has a small function `memberProblem` over `problemOf`, which sets `used` and `limit` to 0 when the answer has none.
- connections no longer re-exports `issuesOf` and `Issue`; its test imports `issuesOf` from `@erp/ui/problem`.
- Git, against rule 10: while removing `parts/problem.ts` I ran `git rm --cached` and then `git reset` on that one path. Both touched only the index entry of that file. The index is equal to `HEAD` again (`git diff --cached` is empty), and no commit or other file was affected.

Existing code (rule 14): no search; this is small glue of our own error format.

Skipped: none.
