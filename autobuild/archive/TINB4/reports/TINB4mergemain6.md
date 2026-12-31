STATUS: DONE

# TINB4: merge of main c504fa1d67, conflicts resolved and the affected tests run

HEAD f72cff33a6 merged with c504fa1d67 (merge base b7b7de539b). Main brought bundle 13 (T20D public links, TUI18, TPO10, TUI08)
and bundle 14 (limits of the signed webhooks, a restore ends public links, test repairs). No product code was changed.

## Conflicts

| File | How it was joined |
|---|---|
| `packages/api-contract/test/contract.test.ts` | One title: main's `portal.links` after `portal`, ours `inbox.ai.leads` last; the list joined by itself |
| `packages/db/test/tenant-tables.test.ts` | Counted in the joined `tenant-tables.ts`: 67 restore, 77 keep, 9 transient, 7 guard, 2 counter; 72 of the keep tables are not named by the two cases before. Both sides said 76 and 71, each for another table |
| `packages/server/test/billing-stage/matrix.test.ts` | Our three reads of the leads and main's two of the public links |
| `docs/DECISIONS.md`, `autobuild/FINDINGS.md` | The lines of both sides, ours first; one new line at the end of each |
| `autobuild/kpi.json` | Union (101 readings); `TPO10-K1` and `KP4` are main's only, nothing is lost. Where both have one, the later by the commit it first stood in: ours for K1 and K2 (817c848321), main's for K3, K4, K5, K6, KB1, KB2, KB3 and KTB10 |

## Silent conflicts looked for

- **Found, one:** main archived TUI08 and deleted `autobuild/{plan,state}.json`, `SPEC.md` and `PLAN_REVIEW.md`. Git took that for a move
  and laid this track's four files over main's archive of TUI08, without a conflict. Ours stand again in their place, unchanged;
  the archive is main's, byte for byte. No other file outside both sides' changes differs from its side.
- **Found, one, main's own:** `report.mjs --extras` is red on main too. The joining of T20D in main kept the older entries of K1 and K2 in
  `docs/acceptance/suites.json`, while the report's rows name the later ones. T20D's two entries (from 2b3fc837d7) are put in, and the
  report's row of `test:e2e` says what the entry of 30 December says (pass, 237 passed). Documents only.
- Every line of the files both sides changed was counted in the base, both sides and the merge: the exact union, beside the conflicts above.
- Migrations: main's new one is tenant 2001; ours are 3630 to 3639 and 3734. None is taken twice.
- Inbox: `inbox.settings.get` has main's `origin` beside our procedures; main's menu entries and pages stand in the same file. No source under
  `packages/server/src/{inbox,notifications,jobs,schedule,automations}` was changed by main.
- Limits: `chargeAlways` serves the public links only. Meta's webhook now counts refused signatures, no longer all calls; nothing of the
  track counts on the old limit.
- Restore: the step `portal.links.revoke` touches `portal_links` alone; the two lead tables go back as before.
- Public links read records through `restrictRecord`; no lead procedure is reached by one. Isolation inputs, export columns, client role
  and row factories hold both sides.
- The finding of TUI18 on the storage limit of a visitor's file is repaired by this track's TINB4S08g; a line in `FINDINGS.md` says so.
- `tools/contract-frozen.json`: `pnpm contract:record` had nothing to record.

## Checks

The tests ran on the merged tree; the last three rows of tests with the documents of TINB4S11 on top.

| Command | Result |
|---|---|
| `pnpm install --frozen-lockfile`, `pnpm db:setup`, `pnpm db:migrate`, `pnpm db:migrate --target test` | exit 0 each |
| `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` | exit 0 each (67 s, 19 s, 105 s) |
| `node tools/checks/frozen.mjs --reviewed` | exit 0, 54 files. Before the commit it was red: it looks for main's merges in the history |
| `packages/server/test/inbox`, `packages/server/test/procedures/inbox*` | exit 0, 1,801 passed in 105 files |
| `packages/server/test/isolation`, whole | exit 0, 4,921 passed in 90 files, 393 s |
| `packages/server/test`: notifications, limits, jobs, schedule, share, export, billing-stage, ai, automations | exit 0, 2,274 passed in 106 files, 180 s |
| `packages/server-admin/test`: restore, upgrades, templates, lifecycle | exit 0, 723 passed in 55 files, 339 s |
| `packages/api-contract/test`, `packages/db/test`, `packages/config/test`, permissions matrix part 36, `tools/checks/test`; also `packages/server/test`: portal, assistant, shell, settings-module, request-path | exit 0, 10,755 passed in 419 files, 274 s |

No test was red, also by a time limit. No test was removed, skipped or loosened; no limit was changed.

## Unproven

- The full `pnpm verify`, `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`, `pnpm test:e2e` and `pnpm test:a11y` did not run on this merge.
- K1 and K2 in `autobuild/kpi.json` were read before this merge: they do not count main's new table, procedures and cases.
- `tools/test/count-baseline.json` is main's; the closing of the track adds this track's test files.

Deviations: none. Skipped: none.
Plan changes needed: none known.
