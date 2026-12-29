# T17O merge 1: main into claude/final-build-t17o

Main commit: 4117a99956e61cfa7bf91abd0cee2116530bb9b5. Merge commit: 8645b992576ca13de6fbe536e149920db6a209e0 (parents 821a6b1bd and 4117a9995).

## Conflicts (main's entries first, ours last)

| File | Resolution |
| --- | --- |
| `.dependency-cruiser.cjs` | both sides; `purchasing` and `stock` after main's imports of `packages/server` |
| `autobuild/FABLE_OWED.md` | main's rows, then the section of T17O at the end, with one new row for this merge |
| `docs/DECISIONS.md` | main's lines, then the section of T17O at the end, with three lines for this merge |
| `packages/api-contract/test/contract.test.ts` | main's title and list, `purchasing.orders` last in both |
| `packages/config/src/features.ts` | `purchasing.orders` after `assistant.share` |
| `packages/server/package.json` | both sides, in alphabetical order |
| `packages/server/src/testing.ts`, `packages/server/test/billing/support.ts` | main's filters and comments, `purchasing.orders` last |
| `pnpm-lock.yaml` | main's, then `pnpm install`: two workspace links more (purchasing, stock) |

`autobuild/kpi.json` and the build tooling (`ab.mjs`, `RULES.md`, `ORCHESTRATOR.md`, `PLANNING.md`, `kit`, `.claude`) equal main's. `plan.json`, `state.json`, `SPEC.md`, `PLAN_REVIEW.md` and `steps` are unchanged from the branch.

## Repaired outside the conflicts

1. `packages/config/src/feature-keys.ts` (new on main) holds the keys: `purchasing.orders` added at its end.
2. **`1700_purchasing_line_guard.sql` let a line of a placed order move to another tenant.** The statement `update ... set tenant_id = <B>, description = set_config('app.tenant_id', <B>, true)` passed, for both app roles, with and without the setting. T15D closed the same hole in its guards with `1515`. Corrected in place, since `1700` has not left this branch:
   - a changed `tenant_id` is refused with 42501 before any setting is read;
   - `extra_float_digits = 1`, and the fixed rows of a placed or cancelled order are compared as text;
   - only `erp_migrator` passes the guard (before: every role but `erp_client` and `erp_admin`).
   Left as it was: a line never moves between two drafts (`DOCUMENT_PARENT`), which T15D's guard allows; design part 17, 3.1 asks for it.
3. `purchasing-guards.test.ts`: 8 new cases (tenant move, floating-point comparison) and the function's settings. With the old `1700`, 9 cases failed (these 8 and the one on the settings); with the new one all 368 pass.
4. `packages/server/test/isolation/not-compared.test.ts` (main's) lists the functions that put statements together at run time: `document_line_guard_op` added, with a case of its own for its two statements.
5. `tools/test/count-baseline.json`: main's, with the entries of six files put in (four of this track, `contract.test.ts`, `not-compared.test.ts`). One title of main is gone: the feature-key title, renamed for the new key.

The local databases `erp_dev`, `erp_test`, `erp_multi_a`, `erp_multi_b` and `erp_moved_tenant` were made anew, because they held the old `1700`. Another checkout with the old `1700` applied needs the same.

No undo block was needed: the test files of this track change nothing process-wide. There is no check named `neutral-words` on main yet.

## Commands

| Command | Exit | Result |
| --- | --- | --- |
| `pnpm install` | 0 | |
| `pnpm contract:record` (merge open) | 0 | nothing to record |
| `pnpm db:setup`, `pnpm db:migrate`, `pnpm db:migrate --target test` | 0 | |
| `node tools/verify.mjs --only typecheck` | 0 | 57 of 57 |
| `node tools/verify.mjs --only lint` | 0 | again after the last change: 0 |
| `node tools/verify.mjs --only check` | 0 | again after the last change: 0 |
| `npx vitest run` on the folders below | 0 | 170 files, 9,802 tests passed, none skipped |

Folders: `packages/server/test/{purchasing,billing}`, `packages/api-contract/test`, `packages/config`, `packages/db/test/{documents,security}`, `packages/purchasing`, `packages/stock`, `tools/test`, and the files `packages/server/test/isolation/not-compared.test.ts` and `packages/records/test/documents/triggers.test.ts`.

## Not verified

- The correction of `1700` and the changed isolation test: reviewed and approved (`T17Omerge1.review.md`); the second look listed in `autobuild/FABLE_OWED.md` is still open.
- **No full `pnpm verify` of the merge ran to its end.** One was started and stopped by the orchestrator after 60 minutes, with 1,890 of about 3,300 files done: typecheck and lint exit 0, one test failed, and the orchestrator had started a second test run beside it by mistake, so its result could not count. The failed test is main's `packages/server-admin/test/export-delete/export-delete.test.ts` "refuses to export or delete a tenant another region serves" (5,005 ms, its limit is 5 s; it ended before the second run was started). The file passes alone twice, 26 of 26. Its cause was not looked for. The full run of T17OS02 is the first that covers the merged code.
- The browser suites, the KPIs and the rest of the isolation and permission suites were not run.
