# TS7BS05 review

## Found and changed

1. **SHOULD (correctness, region boundary): a pasted project id put one region's names on another region's project.**
   With `HOSTING_PROJECT_ID_NA` holding this deployment's own id (the EU project's, or its portal project's),
   `attachWorkspaceHost(name, 'na')` added the North American name to the EU project and answered `'attached'`, and
   `hostingFor('na').remove` deleted from the EU project. Now an id given for another region that equals this
   deployment's own client or portal project id counts as none: `HostingUnavailableError`, nothing is asked. This
   deployment's own projects keep working. `packages/server/src/adapters/hosting.ts` (`projectId`), three test cases,
   one line in `docs/DECISIONS.md`.
2. **MINOR (honest tests): the mock could not prove that the custom-domain re-check runs on the `na` project.**
   `mockCheck` does not look at the project, so that part would also have passed against `eu`. Added a case with a stubbed
   `fetch`: `APP_REGION=na`, request, re-check and removal through `custom-domains.ts`, and every URL names the
   deployment's own project while `HOSTING_PROJECT_ID_EU` is set. The helper `naTenant` moved to the top of the test file
   so that both cases use it. The builder's mock case is unchanged.

## Not changed, for later steps

- A wrong id that equals none of this deployment's own ids cannot be recognised in code. This includes the admin project,
  which has no `HOSTING_PROJECT_ID` to compare with, and a North American project whose only id is the EU one under
  `HOSTING_PROJECT_ID`. TS7BS19 should name both in docs/HUMAN_TODO.md.
- `requestDomainOn` (frozen here) withdraws the row when `addDomain` fails after the provider took the name; the name then
  stays on the project and the tenant's next request is a conflict. This is older than the step, but the 10 s limit is one
  more way to reach it. `attachWorkspaceHost` does not have it: a repeated run finds the name with `holds`.

## Checked without findings

- Empty and blank ids, unknown regions, `ca` mapped to `na`, no fallback in either direction, production without a token.
- 409 with and without `holds`, the timeout including a cut-off body, no token in errors or log lines.
- `addDomain`, `checkDomain`, `removeDomain`, `hostingAvailable` are thin calls of `hostingFor`; no second implementation.
- Existing test files and `custom-domains.ts` untouched; no frozen contract file changed; nothing copied from elsewhere.

## Commands

- `pnpm test` on `regions/hosting.test.ts`, `domains`, `custom-domains-safety.test.ts`, `portal/custom-host.test.ts` and
  `procedures/portal-domains.test.ts` (all under `packages/server/test`), in one run: 9 files, 115 tests passed, exit 0.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- The full `pnpm verify` was not run, as the brief tells the reviewer; the gate runs it next.
