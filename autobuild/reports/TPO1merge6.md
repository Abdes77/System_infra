STATUS: DONE

# TPO1, sixth merge of main (287ac68c80)

30 December 2026. The merge commit has the two parents 9c7c8cae6f (this track, branch `tpo1-merge6`) and 287ac68c80
(main); the common commit before it is 4117a9995. Nothing was pushed. **No test that uses the database was run**: the one
test database was in use. The list under "Tests to run" is still owed.

## The conflicts

| File | How |
| --- | --- |
| `docs/DECISIONS.md` | main's lines, then this track's section, then three lines of this merge |
| `packages/api-contract/test/contract.test.ts` | main's title and list (three import keys more), then our eight `posts.*` keys in both |
| `packages/config/src/feature-keys.ts`, `features.ts` | main's `intake.google_sheets`, `intake.google_contacts`, `intake.microsoft_contacts`, then our eight, in the same order in both files; all start off |
| `packages/server/src/connectors/types/index.ts` | main's `google.ts` and `microsoft.ts` where main has them, then `meta-social.ts`, `linkedin-social.ts`, `google-social.ts` |
| `packages/server/test/connectors/registry.test.ts` | both lists in that order: `...ADS`, `microsoft_contacts`, `...SOCIAL` |
| `packages/server-admin/test/fleet/alert-rules.test.ts` | the three OAuth alerts name main's new connectors and ours, in the order of the registry |
| `tools/test/count-baseline.json` | **main's file, whole.** Our entries are not in it: they need a run with the database (below) |

Merged by git without a conflict and looked at: `.env.example`, `docs/ARCHITECTURE.md`, `docs/BUILD_REPORT.md`,
`docs/HOWTO.md`, `docs/THREAT_MODEL.md`, `autobuild/FINDINGS.md`, `en.json` and `ar-XB.json`. Compared line by line: the
only lines of this track that are gone are the ones main itself changed or removed, and main's are all there but for the
one word in `docs/BUILD_REPORT.md` that this track changed before (`google_social`).

`pnpm-lock.yaml` is main's; `pnpm install` had nothing to add.

## The connectors: nothing lost, nothing collides

| What | Main | Ours |
| --- | --- | --- |
| Keys | `google_sheets`, `google_contacts`, `microsoft_contacts` | `meta_social`, `linkedin_social`, `google_social` |
| Feature | one `intake.*` key each | `posts.core` |
| Client variables | `OAUTH_GOOGLE_CLIENT_ID`/`_SECRET`, `OAUTH_MICROSOFT_CLIENT_ID`/`_SECRET` | `google_social`: `OAUTH_GOOGLE_BUSINESS_ID`/`_SECRET` |
| Dialect (`oauth/dialects.ts`) | none, the standard sign-in | one each, unchanged |
| Calls | `callConnector` (`connectors/call.ts`) | the sender of `connectors/send/`, which does not use `call.ts` |
| Pacing, stops, seal (`send/pacing.ts`) | none: these connectors send nothing | vendors as before; no key added or renamed by main |

- `connectors/call.ts` is main's, byte for byte: this track never changed it. Main touched nothing in `connectors/oauth/`.
- `ads_wrong_account` keeps our four platforms more; main did not touch that rule. No alert rule is new in main.
- Main's one migration, `platform/0646_limits_text.sql`, changes data of trial offers and overrides only and names nothing
  of 5800 to 5808.
- Main's new rule (a node test file that opens the staff cron route starts and ends with fresh modules): no test file of
  this track opens that route. `tools/test/vitest-projects.test.ts` passes on the merged tree.

## Frozen files, findings, counts

- No frozen file changed on main's side, so `docs/contracts/tenancy.md`, `platform-api.test.ts` and
  `tools/contract-frozen.json` are this track's as they were; no new record line and no new review report is asked for.
- `node tools/checks/findings.mjs --report --write` left the security line as it is.
- `BEFORE` in `autobuild/steps/tpo1-e2e.mjs`: 235 to **250** (`E2E_RESET_DONE=1 npx playwright test --list`: 250 tests in 87
  files, none of this track; `e2e/second-factor` not listed).
- `contract.test.ts`: the title that lists the keys changed, so its name in the count baseline changes too.
- `tools/test/count-baseline.json`: 20 entries of this track to write anew after the run. They are the files marked (c) below.

## Checks

| Command | Exit | Result |
| --- | --- | --- |
| `pnpm install` | 0 | |
| `pnpm typecheck` | 0 | 57 tasks |
| `pnpm lint` | 0 | warnings and infos, no error |
| `pnpm check` | 0 | 46 checks, 256 fixtures of the selftest |
| `node tools/checks/frozen.mjs --reviewed` | 0 | 54 frozen files |
| `node tools/checks/e2e-gate.mjs --reviewed` | 0 | |
| `node tools/checks/findings.mjs --report --write` | 0 | nothing to change |
| `pnpm i18n:test-language` | 0 | `ar-XB.json` unchanged |
| `npx playwright test --list` | 0 | 250 tests, listing only |

The files below that need no database ran with a throw-away configuration outside the repository: no global set-up, every
database address on a closed port. Exit 0, 9 files, 271 tests: `packages/api-contract/test/contract.test.ts`,
`packages/i18n/test`, `packages/server/test/connectors/{registry,send/rules,send/importers}.test.ts`,
`packages/server/test/intake/sources/{registry,microsoft-notices}.test.ts`,
`tools/test/{vitest-projects,e2e-shards}.test.ts`. A wider first run the same way ended with 1: 34 of its 102 files could not
reach the database, or (`vitest-projects`) missed the folder `.tmp` that the global set-up makes. That run proves nothing
about those 34; they are in the list below. In place of `alert-rules.test.ts`, which cannot start without the database, a
throw-away test compared its three connector lists with the registry, and the keys of `features.ts` with
`feature-keys.ts`: equal, in order.

## Tests to run

With the database at this tree's migrations (`pnpm db:setup`, `pnpm db:migrate`: main brings 0646). (c): its entry goes
into the count baseline.

1. The files of the conflicts and of this track:
   `packages/api-contract/test/contract.test.ts` (c),
   `packages/server/test/connectors/registry.test.ts` (c),
   `packages/server/test/connectors/oauth-dialects.test.ts` (c),
   `packages/server/test/connectors/social-connectors.test.ts` (c),
   `packages/server/test/connectors/uses.test.ts` (c),
   `packages/server/test/connectors/send/hooks.test.ts` (c),
   `packages/server/test/connectors/send/importers.test.ts` (c),
   `packages/server/test/connectors/send/moved.test.ts` (c),
   `packages/server/test/connectors/send/rules.test.ts` (c),
   `packages/server/test/connectors/send/vendors.test.ts` (c),
   `packages/server-admin/test/fleet/alert-rules.test.ts`,
   `packages/server-admin/test/fleet/ads-rules.test.ts` (c),
   `packages/server-admin/test/trials/lock-order.test.ts`,
   `packages/db/test/ads-pace.test.ts` (c),
   `packages/db/test/post-channels-table.test.ts` (c),
   `packages/db/test/post-costs.test.ts` (c),
   `packages/db/test/post-platform.test.ts` (c),
   `packages/db/test/tenant-tables.test.ts` (c),
   `packages/db/test/contract/platform-api.test.ts`,
   `packages/server/test/isolation/connection-uses.test.ts` (c),
   `packages/server/test/isolation/platform-api.test.ts` (c),
   `packages/server/test/isolation/sign-in-tables.test.ts` (c),
   `packages/server/test/isolation/tables.test.ts` (c),
   `packages/server/test/isolation/client-functions.test.ts`.
2. Main's files that meet our connectors or our `oauth/`:
   `packages/server/test/connectors/call.test.ts`,
   `packages/server/test/connectors/account.test.ts`,
   `packages/server/test/connectors/account-today.test.ts`,
   `packages/server/test/connectors/oauth-changed-token.test.ts`,
   `packages/server/test/connectors/oauth-refusals.test.ts`,
   `packages/server/test/connectors/oauth-golden.test.ts`,
   `packages/server/test/connectors/operation-sources.test.ts`,
   `packages/server/test/intake/sources/google-connectors.test.ts`,
   `packages/server/test/intake/sources/google-sheets-connector.test.ts`,
   `packages/server/test/intake/sources/google-contacts-connector.test.ts`,
   `packages/server/test/intake/sources/microsoft-connector.test.ts`,
   `packages/server/test/intake/sources/microsoft-signin.test.ts`,
   `packages/server/test/adapters/max-request-bytes.test.ts`,
   `packages/server/test/isolation/account-hosts.test.ts`,
   `packages/server-admin/test/connector-types/connector-types.test.ts`,
   `packages/server-admin/test/connector-types/account-hosts.test.ts`,
   `packages/db/test/platform/limits-text.test.ts`.
3. `packages/config`, `packages/i18n`, `tools/test/vitest-projects.test.ts`, `tools/test/e2e-shards.test.ts`,
   `tools/checks/test/frozen`.

Shorter, and more than the lists: `packages/server/test/connectors packages/server/test/intake/sources
packages/server/test/isolation packages/server/test/adapters packages/server/test/advertising packages/db packages/config
packages/i18n packages/api-contract packages/server-admin/test/{fleet,trials,connector-types,lifecycle,restore} tools/test
tools/checks`. Then the count baseline (`docs/HOWTO.md`, `tools/test/count.mjs`) and its commit.

## What a reviewer should look at

1. The sign-in with both sides in it: main's three connectors go through our `oauth/{flow,refresh,store}.ts` without a
   dialect. `oauth-refusals.test.ts`, `oauth-golden.test.ts` and the sign-in tests of the new sources prove that nothing
   changed for them; none has run on this tree yet.
2. The order in `connectors/types/index.ts`, `registry.test.ts` and the three lists of `alert-rules.test.ts`.
3. The eight `posts.*` keys behind main's three, in both files, and off.
4. That `tools/test/count-baseline.json` gets this track's entries before the whole verify is judged by it.

## For the briefs

1. **Browser tests: 250, not 235** (TPO1S15, TPO1S17, TPO1S20 name 235). Of the 15 more, most are screens of the builder
   and accessibility pages, so the reading of 2,292 s for the suite in one piece is older still.
2. **The registry's order**: `linkedin_ads`, `microsoft_contacts`, `meta_social`, `linkedin_social`, `google_social`. A step
   that adds a connector adds it at the end in `types/index.ts`, `registry.test.ts` and the lists of `alert-rules.test.ts`.
3. **Feature keys**: `posts.*` stand behind `intake.microsoft_contacts`; line numbers in both files moved by 3 and by 15.
4. **Taking a Google permission back**: `google_social`'s `revokeUrl` ends what the person gave our whole project at Google.
   If the platform uses one project for all its Google apps, as the comment in `google-social.ts` assumes, that now covers
   the imports from Google Sheets and Google Contacts as well as advertising and the calendar. A step that writes the text
   for removing a Google channel names them too. The two imports have no `revokeUrl` themselves.
5. **`callConnector`** cleans what was read text by text, keeps the placeholder `[secret]` whole and never renames a
   declared output. The sender of `connectors/send/` does not use it; nothing changes there.
6. **A node test file that opens the staff cron route** (`/api/internal/cron` with `createAdminApp`, `adminTestApp` or
   `staffApp`) starts with `vi.hoisted(() => vi.resetModules())` and ends with `resetJobs()`, `configureJobs({})` and
   `vi.resetModules()` in a top-level `afterAll`, as `packages/server-admin/test/cron/cron.test.ts` does. It matters to
   TPO1S09d and TPO1S12b if their tests go through that route.
7. **Blocks**: main has a new block `timeline`, a delete action in `detail`, saved views in `list`, `board`, `chart` and
   `figure`, and computed values in `form`. The screens of posting look there before they add a block or a setting.
8. A block whose version rises needs a look at `SCREEN_OLDER_VERSIONS`
   (`packages/server/src/assistant/screen-versions.ts`).

Deviations: none from the task. The count baseline is main's file, as the task allows.

Skipped: every test that uses the database, the whole `pnpm verify` and the browser suite (by order). Nothing that needs an
account.
