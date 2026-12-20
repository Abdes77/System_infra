# TOAUS10 review

Scope: the repairs this step made (diff e662c398..9d233d5e): the F-29 guard in
`packages/server/src/routes/oauth-callback.ts`, the case `TOAU attack 21`, the comment in
`packages/server/src/connectors/oauth/revoke.ts`, and the F-29 entries in
`docs/security/findings.json`, `docs/security/findings.lock.json` and `docs/BUILD_REPORT.md`.

## Problems found

1. **The F-29 repair was incomplete (low; outside production only, where a preview tenant is
   honoured).** The guard compared the hostname exactly with `platformAppHost()`. A preview tenant
   (`?__tenant=` or `x-tenant`) replaces the hostname completely, so the finish still ran for A on
   `app.<domain>.` (the app host with a trailing dot, which `resolveTenant` normalises but the guard
   did not) and on another workspace's host (B's host with `__tenant=a`). Both answered 302 and
   went on to the finish. That breaks the promise that the finish runs only on the workspace's own
   host.
   - Change: after the app-host check, the finish route resolves the hostname alone
     (`resolveWorkspace(host.hostname)`, no preview). Unless that names `host.tenant.id`, it
     answers 404 and takes nothing. The file header comment says the same.
   - Test: a new case, `TOAU attack 22`, in `packages/server/test/isolation/oauth.test.ts`. It
     tries the app host with a trailing dot and B's host, each with `__tenant` and with `x-tenant`.
     Each answers 404, no vendor is called, nothing is stored and the state is left. A's own host
     then finishes the flow. With the step's version of the route restored, it fails with
     `expected 302 to be 404`. With the change it passes. `TOAU attack 21` is unchanged.
   - Findings: the `fix` text of F-29 in `findings.json` and `findings.lock.json` and the `test`
     text in `findings.json` now cover this. `docs/BUILD_REPORT.md` was regenerated with
     `node tools/checks/findings.mjs --report --write`.

## Checked, no change needed

- `TOAU attack 21` fails without the step's guard (`expected 302 to be 404`; checked by turning
  the guard off in a scratch copy and restoring it with `cp`). The test is honest: real preview
  routing, the real gate behind a fake vendor, and real database reads of the state and the token
  row.
- The new `revoke.ts` comment is accurate. `revokeRequest` puts the token in the form body, and
  only the client's Basic proof is a placeholder secret. The gate's call record holds the host,
  path and method, not the body. `policyOf` allows `maxRedirects: 0` and only the revoke URL's own
  host, so a 307 or 308 redirect cannot carry the body to another host. The answer is only a
  status code.
- The F-29 entry is honest about severity and scope, and its `closedBy` file contains the id.
  The step changed no frozen contract file (`packages/*/test/contract/**`, `docs/contracts/**`).
  No file was copied, so `THIRD_PARTY.md` needs no row.
- The step report has the required shape: headings `## 1. State` to `## 9. Duplicates`, then
  `## Spot-check` with three lines, then `For the chain session:`. `autobuild/FABLE_OWED.md` has
  the TOAUS10 row.

## Commands run (all exit 0)

- `pnpm verify`: 896 test files and 32624 tests passed.
- `pnpm test packages/server/test/isolation/oauth.test.ts packages/server/test/connectors`:
  12 files, 235 tests.
- `node tools/checks/findings.mjs --closed TOAUS10`, `--schema`, `--report`.
- `pnpm exec biome check` on the two changed source and test files.

The K1 case count in `autobuild/kpi.json` goes up by one when the KPI measurement next runs. That
file was not edited here.
