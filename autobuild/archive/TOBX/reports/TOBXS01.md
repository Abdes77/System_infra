STATUS: DONE

Done when:
- `pnpm verify`: exit 0 (889 test files passed, 17 skipped; 32437 tests passed; "verify: ok in 837.1 s").
- `pnpm test packages/server/test/adapters/scrub.test.ts packages/server/test/security/F-12-scrub.test.ts packages/server-admin/test/security/F-12-reporter.test.ts packages/server/test/request-path/sentry-envelope.test.ts`: the new file, the staff reporter test and the envelope test pass. The F-12 "failed cron job" case fails when `F-12-scrub.test.ts` runs alone on a database with no active tenant (the cron route walks tenants). It passes in the same run with `packages/server/test/security` and the other three files (14 files, 71 tests passed) and in the full `pnpm verify`. See the DECISIONS line.
- Check 2 of the step in `autobuild/plan.json` (the `tsx --eval` over `scrubSecrets`, `scrubError` and `cleanText`): exit 0.
- Check 3: `git status --porcelain -uall -- packages apps tools templates` lists only `packages/server/src/adapters/scrub.ts` and `packages/server/test/adapters/scrub.test.ts`.
- Check 4: `THIRD_PARTY.md` has both rows with commit `5e75fe36b576617e6b0c1c77781239d5c18196c1`; `pnpm check:licences`: "licences ok: 770 packages".

Built:
- `scrubSecrets` keeps the four existing replacements first and unchanged, then adds:
  - `[phone]` for INTL_PHONE and NANP_PHONE, which includes bare runs of 10 and 11 digits.
  - `<scheme> [secret]` for BEARER.
  - `<name><separator>[secret]` for KEY_VALUE.
  - `[secret]` for LONG_OPAQUE with `looksLikeSecret`.
- All the new patterns start only at the start of a run, through look-behinds, or use bounded quantifiers. The 2 MiB linear-time cases pass in under 2 s through `scrubSecrets` and `scrubError`.
- LONG_OPAQUE is narrowed to the planner's rule: a run of 24 or more characters is a key only when a `_`/`-` part has 16 or more characters with a digit and a letter outside a-f. The 32-hex id, the pnpm frame path, the hashed chunk name and UUIDs stay unchanged through `scrubSecrets` and `cleanText`. `hsrb_...` and `wpk_...` become `[secret]`.
- `packages/server/test/adapters/scrub.test.ts` has the three ported cases (the query part proved through `cleanText`), one case per new pattern, the hex case, the must-stay cases and the linear-time cases with `{ timeout: 30_000 }`.
- `docs/DECISIONS.md` has two TOBXS01 lines at the end, and `THIRD_PARTY.md` has two rows.

Deviations:
- `looksLikeSecret` also leaves a part readable when it is letters followed by a 32-character hex id (`jobreport.t01a2...`). The job-failure report tests (`packages/server/test/background/job-report.test.ts`, `packages/server-admin/test/report/jobs-report.test.ts`) name jobs that way and expect the name unchanged. This is recorded in `docs/DECISIONS.md`.
- Searched: no outside package was searched. The patterns are the owner's own code (rule 15), ported from `packages/observability/src/scrub.ts` at the pinned commit.

Skipped: none.
