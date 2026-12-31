STATUS: DONE

# TINB4: merge of main b7b7de539b, conflicts resolved and the affected tests run

HEAD 09a7319494 merged with b7b7de539b (merge base 13d894911d). Main brought TUI05, TUI08, TIMPVG, TSI1, TIP1, TVSP2 and keeper
repairs. No product code was changed; one list of a check got a row.

## Conflicts

| File | How it was joined |
|---|---|
| `packages/config/src/feature-keys.ts`, `features.ts` | Main's five new keys (three `intake.*`, two `automations.*`), then `inbox.ai.leads`, last and off |
| `packages/api-contract/test/contract.test.ts` | The same order in the title and in the list |
| `packages/db/test/tenant-tables.test.ts` | Counted in the joined `tenant-tables.ts`: 67 restore, 76 keep, 9 transient, 7 guard, 2 counter; 71 of the keep tables are not named by the two cases before. The named tables of both sides stand |
| `packages/server/test/sites/door/review-order41.test.ts` | Main's file whole: main rewrote the same case (P6, the cost of a wrong proof; d0b245fd31, dd25dfc33d, 94d3b7d644). It counts key derivations and compares processor time. Our count of every crypto job, signatures included, is gone with it |
| `docs/ARCHITECTURE.md` | Our rows of the inbox procedures (`inbox.messages` as changed by TINB4S08e), main's row of `settings.module` with `list` |
| `docs/OPEN_QUESTIONS.md` | Main's list with our C36-1: one hundred and one (base 97, main 100, ours 98) |
| `docs/DECISIONS.md`, `autobuild/FINDINGS.md` | The lines of both sides, ours first; one new line at the end of the decisions for this merge |
| `autobuild/state.json`, `plan.json`, `kpi.json`, `SPEC.md`, `PLAN_REVIEW.md` | Ours, unchanged |

`autobuild/steps`: no file is in both; ours are untouched, main's of TUI02, TUI08 and TUI09 came in.

## Silent conflicts looked for

- **Found, one:** main's new check `automations-registered` was red on `packages/server/src/inbox/leads/fields.ts`, which asks a model.
  It has now a row with its reason and the track TSI5 in `packages/server/src/automations/exceptions.json`, as the other two model files
  of the inbox. `docs/plan/OWNER_PLAN_2026-12-22.md` gives the versioning of the qualification to TSI5.
- 36 files were changed by both sides. In 23 of them (five are conflicts above), every line was counted in the base, both sides and the merge: the merge is the
  exact union. Four have the same repair on both sides and equal main now (`packages/ads-wire-google/test/fields.ts` and
  `json-body.test.ts`, `tools/db/prune-test-tenants.test.ts`, `tools/test/vitest-projects.test.ts`). The other nine are conflicts above.
- Migrations: main's new ones are platform 4400, 4401, 5980 to 5989 and tenant 4402; ours are tenant 3630 to 3638 and 3734. None is taken twice.
- Main changed nothing in `packages/server/src/inbox`, `schedule`, `limits`, `notifications` or `files`, nor in the source of `packages/permissions`.
- Limits: a trial's limits are now read through `storedMap` in `tenantAllowance`. The storage limit for files from outside asks
  that same function, so it follows.
- Jobs: main's `automations.results` (`drops`) stands beside `inbox.leads.assess`; `lifecycle.sweep` has one more thing to sweep.
- Connectors: the cleaning of answers (`connectors/call.ts`) was rewritten; the inbox channels use it unchanged, their tests are green.
- Settings: `settings.module.list` came with its own rule row. The lead settings are not in the registry, so it does not list them.
- Isolation inputs: main's sign-up plan, automation rows and new fingerprints stand beside our second message and open suggestion.
- `tools/contract-frozen.json`: `pnpm contract:record` had nothing to record. `openapi/v1.json` and the test language were made anew: the same bytes.
- Test workers: main now takes three on a machine of four CPUs (two on GitHub).

## Checks

| Command | Result |
|---|---|
| `pnpm install --frozen-lockfile`, `pnpm db:setup`, `pnpm db:migrate`, `pnpm db:migrate --target test` | exit 0 each |
| `node tools/verify.mjs --only typecheck` | exit 0, 80 s |
| `node tools/verify.mjs --only lint` | exit 0 (warnings only) |
| `node tools/verify.mjs --only check` | first exit 1 (the check above); after the row and the last documents exit 0, 108 s |
| `node tools/checks/frozen.mjs --reviewed` | exit 0, 54 files |
| Tests 1: `packages/db`, `config`, `api-contract`, `i18n`, `ads-wire-google`, the door's `review-order41`, permissions matrix part 36 (both files), `automations-registered`, `vitest-projects`, `prune-test-tenants` | exit 0, 10,928 passed, 197 s |
| Tests 2: `packages/server/test/inbox`, `packages/server/test/procedures/inbox*` | exit 0, 1770 passed in 96 files, 219s |
| Tests 3: `packages/server/test/isolation`: inbox, jobs (with `isolation-jobs`), procedures, automations, platform-api, client-functions, record-storage, settings-module | exit 0, 2441 passed in 10 files, 86s |
| Tests 4: `packages/server/test`: jobs, limits, notifications, billing-stage, export, schedule, automations, assistant, connectors, settings-module, ai, shell | exit 0, 4527 passed in 163 files, 250s |
| Tests 5: `packages/server-admin/test`: lifecycle, restore, automations; `packages/server/test/share`; `tools/seed` | exit 0, 1743 passed in 87 files, 313s |

No test was removed, skipped or loosened by this merge beside the door case above, where main's version was ordered. No limit was changed.

## Unproven

- The full `pnpm verify`, `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`, `pnpm test:e2e` and `pnpm test:a11y` did not run on this merge. The rest of
  the isolation suite did not run either.
- `autobuild/kpi.json` holds the readings of our side, from before this merge.
- Main's `tools/test/count-baseline.json` does not hold this track's new tests; the closing of the track adds them.
- Main now looks for short numbers in hidden-field tests only after `withoutChance`. The new test files of this track were not read for that;
  none was red.

Deviations: none. Skipped: none.
Plan changes needed: none known; TSI5 finds one more file to register (`inbox/leads/fields.ts`).
