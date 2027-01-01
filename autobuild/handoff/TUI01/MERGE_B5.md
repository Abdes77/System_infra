STATUS: DONE

Merge of main ebb138158a (pull requests 337, 345, 348, 354; merge base ac70546eec) into TUI01 part B after S21 (7aaa044085).

## The conflicts

- `e2e/admin/tenants.spec.ts`: main's file, whole. Both sides had repaired the same weakness (a seeded tenant slips to the second page of the list): main looks each one up by its hostname, S21's review turned the pages. Main's is the firmer one and keeps every assertion; `pageWith` of S21's review is gone with it.
- `docs/DECISIONS.md`: main's lines, then ours. 19395 + 19275 - 19256 = 19414, none lost, none doubled.

Nothing else was decided by hand. `ar-XB.json` was made anew and is as merged. No difference to main in `autobuild/archive` and `autobuild/ab.mjs`.

## Commands

- `pnpm install --frozen-lockfile`, `pnpm db:setup`, `pnpm db:migrate`: done.
- `node autobuild/steps/tui01-checks.mjs light`: exit 0 (typecheck 117 s, with tools/ since this main; lint 61 s; check 197 s).
- No test and no browser suite ran on the joined code yet: the reviewer runs the ones below, and the whole verify follows the review (it is S22's record too).

## For the reviewer of sign-in and permissions

1. Main changed company sign-on (`packages/server/src/procedures/signin-sso.ts`, `sso/connections.ts`), `middleware/workspace.ts`, `middleware/build-check.ts`, `middleware/route-limiter.ts`, `delegation.ts`, the portal's sign-in and sign-out, SCIM and API keys. Does a page of this track (sign-in form, rules of the workspace, account page, the window to sign in again) rest on what they answered before?
2. `e2e/a11y/scan.ts` waits in a new way (`watch.ts`); the scans in `e2e/second-factor` use it with `leastMs: 0`.
