# TBLK1S08b · The staff list's test finds its workspace however many there are

## Outcome

`e2e/admin/tenants.spec.ts` passes in the whole browser suite in one go, and does not depend on how many tenants the files before it made.

## Read

- autobuild/handoff/TBLK1/acceptance-1.md (the evidence), e2e/admin/tenants.spec.ts, e2e/admin/tenants-list.spec.ts, apps/admin/src/views/tenants/list.tsx (`validateTenantsSearch`: `sort=name_asc`, `search`), `PAGE_SIZE` in apps/admin/src/api.ts

## Owns

- e2e/admin/tenants.spec.ts; one line each at the end of docs/DECISIONS.md and autobuild/FINDINGS.md (id TBLK1-F5: cause, repair; main has the fault too). No product code, no other test.

## What to do

- The list shows 20 tenants a page, newest first. A test that needs `acme` or `globex` on it opens the list so that they are there for certain, in a way a member of staff can also do (the address the page itself writes for its sort or search). `name_asc` alone is not certain for `globex`: a page holds 20 names. Every other `goto('/tenants')` of the file is judged the same way; a tenant the test has just made is on the first page by the default order and stays so.
- Nothing is loosened: every `expect` of the file stays, no timeout is raised, no page size changed, no tenant is removed to make room. The first test still proves that the search box, typed into, narrows the list: `acme` is seen before and gone after.

## Done when

- red first: with at least 25 more tenants, newer than `acme` and whose names sort before `acme`, in the list, the file as it was fails and the file as it is now passes. Make them for the proof only (for instance in a scratch copy of the spec with an inserting `beforeAll` like tenants-list.spec.ts) and leave nothing of it in the tree. Both outputs are quoted in the report as `Red first:`.
- `npx playwright test e2e/admin/tenants.spec.ts e2e/admin/tenants-list.spec.ts --trace off` exits 0
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0, one after another

You do not run `pnpm verify` or the whole browser suite: the orchestrator has the first run on GitHub, and TBLK1S09 runs the second.

## For the reviewer

You did not see the work. Is any `expect` weaker than before (`git diff` of the file)? Would the file still pass with 200 more tenants of any name? Repeat the proof with names of your own. You never run the full verify.

## Second attempt

The first was stopped by a mistake of the orchestrator in autobuild/steps/tblk1.sh (it looked for the run of TBLK1S07 on the wrong branch), repaired since; nothing of the work was judged. The spec file, the two lines and the proof are in the tree: check them against this brief, repeat the proof for the report, change only what the brief asks for.

## Out of scope

- The page size, the list, other spec files.
