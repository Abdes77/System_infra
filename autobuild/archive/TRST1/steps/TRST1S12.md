# TRST1S12 · Independent review of the whole track against design section 5

## Outcome

You saw none of this track's work. You are the independent review the owner's rules require
before a merge for a change to tenant isolation, sign-in and permissions (`docs/REQUIREMENTS.md`
section 12; Fable reviews wait for the owner, so this review runs on Opus at high). Read the
track's whole diff and find what the tests do not: a statement that can reach another tenant, a
path without the permission or the feature check, an outcome without its audit rows, a URL, key
or record value that leaks. Fix each finding in the code with a test that fails before the fix;
never loosen a test.

Keep your context small. Start with
`base=$(git log --reverse --format=%H --grep="^autobuild: plan for erp-final-TRST1" | head -1); git diff --stat ${base}~1..HEAD`,
then read the source diff
`git diff ${base}~1..HEAD -- packages tools ':!**/test/**' ':!**/fixtures/**' ':!tools/contract-frozen.json'`,
and open a test only when an item below needs to know whether it is proven. Review, in this
order, the list of design section 5:
1. **Tenant boundary:** no statement of the engine, the owner functions, the snapshot reads, the
   auth phase or the job can read, write or lock a row of another tenant (the functions' checks,
   `app.tenant_id` set and put back, the forced policy, every `where` clause of
   `auth/tenant-restore.ts`, the job's `id and tenant_id` read).
2. **Never-rewound tables:** `audit_log`, `audit_*`, `outbox`, `outbox_*`, `jobs_done`,
   `staff_access`, `restore_stage` cannot be emptied or replaced by any input; `keep` tables stay.
3. **Secrets and URLs:** the snapshot credential and URL never reach a log line, an error, the
   run row (`source_ref`, `report`, `error_code`), an audit detail or an answer; the Neon key goes
   only to the Neon host.
4. **Access narrowing:** access is only narrowed unless `restoreRemovedAccess`; erased users
   (excluded-users providers) and deleted accounts never come back; `no_owner_after` holds.
5. **Permission and feature:** `tenants.restore` on `preview`, `start`, `cancel`; `tenants.read`
   on `get`, `list`; the feature `tenant_restore` checked on every path (procedures, job,
   command); the command checks the staff member and the permission.
6. **Audit:** every run, dry or real, done, failed or cancelled, leaves its tenant entries and its
   staff rows (design 4.4); tenant entries never carry the staff reason.
Also check the frozen-contract change of TRST1S01 (each changed frozen file has its record line)
and that the step reports' `Fable owed:` lines exist for TRST1S01, TRST1S03, TRST1S04, TRST1S06,
TRST1S07, TRST1S08, TRST1S09 and TRST1S10.

## Report

Your report `autobuild/reports/TRST1S12.md` (line 1 `STATUS: DONE` when the review is complete
and every fix passes) holds one section per heading, each with what you checked (files, lines)
and what you found: `Tenant boundary:`, `Never-rewound tables:`, `Secrets and URLs:`,
`Access narrowing:`, `Permission and feature:`, `Audit:`, and `Findings:` (each finding: how
serious, the fix, the test that proves it; or "none"). It also lists every frozen file the
track changed by its full path, and ends with `Fable owed:` and the line the orchestrator adds to
`autobuild/FABLE_OWED.md`:
`| TRST1 | TRST1S12 | second look at the independent review of the whole track (isolation, sign-in, permissions; design section 5) (done on Opus at high) | git log --oneline --grep '^TRST1S12' |`.
(This is the review the spec calls `TRST1S12.review.md`; as a step it writes its own report.)

## Read

- `docs/design/part-38.md` sections 2.5, 2.7, 2.13, 4.4, 5, 6
- `autobuild/steps/TRST1S01.md` to `TRST1S11b.md` only where a part of the diff needs its intent
- the diffs above; surrounding code where the diff does not show whether it is right
- `docs/REQUIREMENTS.md` section 12

## Owns

- fixes and their tests anywhere in the track's code: `packages/db/src/{restore,snapshot,snapshot-fake,tenant-tables}.ts`,
  `packages/server-admin/src/restore/**`, `packages/server-admin/src/auth/tenant-restore.ts`,
  `packages/server-admin/src/procedures/tenant-restore.ts`, `packages/server-admin/src/jobs/tenant-restore.ts`,
  `tools/tenant-restore/**`, the track's tests; a fix to an owner function is a new migration
  `packages/db/migrations/tenant/38<nn>_...sql` (never an edit of 3810) and is said in the report
- `docs/DECISIONS.md` (lines appended)

## Do not change

- Frozen contract files (a needed change is a finding for the chain session, written in the
  report), existing migrations (3800 and 3810 included), `tools/kpi`, `tools/checks`.
- The test files of TRST1S01 to TRST1S11a: add new test files only.

## Done when

- `pnpm verify` exits 0
- `pnpm test packages/server-admin/test/restore packages/db/test/restore packages/db/test/tenant-tables.test.ts packages/db/test/snapshot tools/tenant-restore packages/server/test/isolation/tenant-restore.test.ts` passes
- `pnpm test:split packages/server-admin/test/restore/other-tenants.test.ts packages/db/test/restore` passes
- `pnpm check:auth-imports && pnpm check:db-access && node tools/checks/frozen.mjs` pass
- the report has the seven headings above and the `Fable owed:` line; the reports of TRST1S01,
  TRST1S03, TRST1S04, TRST1S06, TRST1S07, TRST1S08, TRST1S09 and TRST1S10 hold their Fable lines
- no `erp_rstcap_...`, `erp_rstrun_...` or `erp_trst1_...` database is left

## Review (independent) of this step's own fixes

The fixes this step makes are code nobody else has seen, so the step has its own review on opus at
high by an agent that saw neither the track nor this review. It reviews only this step's own
commits (`git log --oneline --grep '^TRST1S12'` and their diff), against the findings in
`autobuild/reports/TRST1S12.md`. If `Findings:` is "none" and the commits change no code, the
reviewer confirms that and ends at once.

## Out of scope

- New features, refactors for taste, documents (TRST1S13), the acceptance run (TRST1S12a).
