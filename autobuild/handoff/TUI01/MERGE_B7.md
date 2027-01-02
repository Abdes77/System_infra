STATUS: DONE

Merge of main 07ecfa14fa (bundles 21 and 22, pull request 367) into TUI01 part B, after S22 (a202eb9f71) and before S23; merge base 2efc83bb8f. The conflicts were decided on a side branch while S22's full run went (cc22b6301b bundle 22, 1498f26748 main 20ffb91152, d796b4affc main 07ecfa14fa) and joined with S22's gate in 13c48a1a5b without a further conflict.

## Decided by hand

- `apps/client/src/router.tsx`: the comment at the top names the addresses of both sides. `views/settings/members.tsx`: our comment, main's import of `isPortalRole` beside ours.
- `packages/runtime/src/data/cache.ts`, `gateFeedPolling`: main remembers the polling switch per client (`gated` is a WeakMap now), ours lets every read rest between the two factors (`restReads`); both are called, main's first. `RuntimeDataProvider.tsx`, `nav/prefetch.ts`: the imports of both; `loadRecordHead` stays in the part after main's wait for the periods of a report page.
- `packages/server/test/shell/entries.test.ts`: main's rows (portal, prints, workflows) with our `sign-in` in every row that has the feature, and our rows for `signin.policy` and `notifications.inbox`. The menu is `approvals` (order 40), `notifications` (90), `settings` (100). Written from the registered orders; the reviewer runs it.
- `apps/admin/src/views/login.tsx`: main's refusal `enrolClosed` (the time to set up an authenticator is over) beside our `passkeyRefused`.
- `packages/i18n/locales/{en,ar-XB}.json`: joined key by key by a script (no key changed on both sides); `i18n.test.ts`: both lists.
- `docs/HOWTO.md`: our line of `test:second-factor`, main's of `test:portal`. `docs/DECISIONS.md`, `docs/KPI_LOG.md`: main's lines, then ours.
- `tools/accept/suites.json`: the higher floor of each suite. `docs/acceptance/suites.json`, `autobuild/kpi.json`: ours, the later readings.

## Commands

- `pnpm install --frozen-lockfile`, `pnpm db:setup`, `pnpm db:migrate`: exit 0.
- `node autobuild/steps/tui01-checks.mjs light`: exit 0 at the first try (typecheck 126 s, lint 61 s, check 210 s).
- No test and no browser suite ran on the joined code yet.

## For the reviewer of sign-in and permissions

1. Main changed signing in: `packages/server/src/auth/{instance,signin-hooks,two-factor}.ts` (what becomes of other sign-ins when a second factor is set up or given), `packages/server-admin/src/auth/*` (a time limit for setting up an authenticator, `staff."user".enrol_until`, `staffUsers.openEnrolment`). This track has the pages for both: the second-factor page, the window to sign in again, the account page (authenticator, sign-ins), the staff console's passkeys and "Remove authenticator".
2. The portal brought people who sign in at another address, and public links that end when a member is removed: the members page has both dialogs.
3. Workflows, prints and the portal brought pages and calls that may ask for a fresh sign-in; do they get our window?
