STATUS: DONE

Merge of `origin/main` at `13f5841fd8` into `claude/final-build-tws3` (our side `79979e3cfc`, base `213ab6694f`). Everything is resolved and staged; nothing was committed.

## Conflicts

| File | Main wanted | We wanted | Now |
| --- | --- | --- | --- |
| `autobuild/FABLE_OWED.md` | its rows (TIMPS to TWS1S12) | our row TWS3S17 | all of main's rows, then our one row |
| `docs/DECISIONS.md` | lines of TWS1 and others | lines of TWS3S01 to S11 | both, main's first; the new lines of this merge at the end |
| `docs/HUMAN_TODO.md` | 12.TWS1-1 and 12.TWS1-2 rewritten, 12.TWS1-3 new; 12.TWS3-1 unchanged since the base | 12.TWS3-1 rewritten (order 983), 12.TWS3-2 new; 12.TWS1-2 unchanged since the base | 12.TWS1-1 to -3 are main's, 12.TWS3-1 and -2 are ours |
| `docs/KPI_LOG.md` | its readings | ours of TWS3S03, S05, S08 | both, main's first; no line of main is missing |
| `packages/api-contract/test/contract.test.ts` | the title of the key list with the new keys of other tracks | the title with `sites.tracking` | one title with all; the list itself had merged and passes |
| `packages/db/test/tenant-tables.test.ts` | 72 restore, 88 keep (83 without the five counted apart), 11 transient, 8 guard | 66, 91 (86), 11, 7 | counted anew: 72 restore, 93 keep (base 86, main +2, ours +5), 88 without the five, 12 transient (base 10, `assistant_turns`, `site_beacons`), 8 guard |
| `packages/server/src/sites/register.ts` | `standInAllowed()` instead of `refusalApplies()` for the stand-in of the look | the seams of consent and visits | both; the import of `refusalApplies`, which nothing uses any more, is gone |
| `tools/contract-frozen.json` | its hashes | ours | written by `pnpm contract:record` |

In the 23 code, test and text files that both sides changed and git merged by itself, our change against main is line for line our change against the base (compared by script). `docs/contracts/tenancy.md` holds 5.1 with `insertBeacon` and every change of main, and differs from that only by the clause below.

## Places without a conflict that had to change

- `packages/db/migrations/tenant/3818_restore_rule_visits.sql`: new, see below. The numbers named in `packages/db/test/restore/rule.test.ts`, `packages/db/test/restore/functions.test.ts`, `packages/server/test/isolation/tenant-restore.test.ts` and `docs/ARCHITECTURE.md` follow it.
- `packages/server/test/isolation/tenant-restore.test.ts`: its list of refused website tables holds `site_consents` and `site_beacons` too, so the case tries to plant a row in both.
- `docs/contracts/tenancy.md` 2.5: names the two tables among those the restore functions refuse. Record lines: the merge line (`7c5e0b14...`), then a line with clause and reason (`04e8b818...`).
- `packages/server/src/sites/consent/routes.ts` and `packages/server/src/sites/visits/route.ts`: main's TWS1S11b ends a change whose database falls silent with the code `NO_ANSWER`, before our `TRANSACTION_TIMEOUT` can come. Neither route knew it, so a person who takes an answer back would have got a bare error page. It is now 503 like the others. Cases added in `test/sites/consent/back.test.ts` and `test/sites/visits/route.test.ts`.
- `packages/db/test/site-visits-tables.test.ts`: main refuses `purge_tenant` for a workspace that was not closed for deletion (`not_closed_for_deletion`, migration 3002). Our case now expects that refusal first, closes the workspace, and then purges, as main's `sites-tables.test.ts` does. Nothing is checked less.

Looked at and left as it is: main's changes in `serve.ts` (a cancelled workspace is `closed`), `store.ts` (`SAVE_LIMIT`, `onlyAPerson`), `routes.ts` (`STYLE_LIMIT`), `stand-in.ts`, the limits of `@erp/db` and the job package. None of our callers needed a change for them.

## The migration

Number 3818. Main holds neither 3817 (kept for TWS8) nor 4588, so the reserved number stands. The body is that of 3816, main's newest; the only change is two names in point 1 (`refuse`), and the head of the file says why. The brief named `site_consents`. The test of the rule asked for `site_beacons` too, which also has a trigger that lets `erp_migrator` pass:

`main (legacy) site_beacons (kind transient, erp_admin may write it, a trigger): replaced, must be refused`, and the same for `site_consents`, in all three layouts.

`site_visitors`, `site_visits`, `site_days` and `site_steps` have no trigger, and the test asks nothing for them.

## Done when

- No conflict marker: `git grep -n '^<<<<<<<\|^>>>>>>>'` finds nothing, no unmerged path is left, `git diff --check` is clean. `git diff --cached --check` names only blanks at line ends in archived run files under `autobuild/archive/` that came with main.
- `pnpm install --frozen-lockfile`, `pg_ctlcluster 16 main start`, `pnpm db:setup`, `pnpm db:migrate`: pass; 3818 applied.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0, on the final code. After them only one line was added to `docs/DECISIONS.md` and this report was written; `node tools/checks/frozen.mjs` was run again and is ok.
- The brief's test command, with `packages/db/test/site-visits-tables.test.ts` added, on the final code: exit 0, 173 files passed and 1 skipped, 5,661 tests passed and 3 skipped. This merge skips nothing.
- Beyond the brief, once: `packages/db`, `packages/server-admin/test`, `packages/server/test/isolation`, `packages/server/test/jobs`, `packages/server/test/contract`, `packages/server/test/procedures/sites.test.ts`, `packages/settings-registry`, `packages/module-registry`, `tools/checks`, `apps/site`, `tools/kpi`: 20,397 passed, 5 skipped, 1 failed. The failure was the purge case above; after its repair its file passes (42 of 42). The whole set was not run again.

Not run: `pnpm verify` (the brief leaves it to the orchestrator), the browser suites, and any KPI measurement.

## Deviations

- `autobuild/kpi.json`: the brief says main's readings. Git merged the file without a conflict: KWS1, KWS2 and KWS9 are our later readings, everything else is main's. I left it so, because main had not changed those three since the base, main's values are for pages without our script, and I was told to write only my report under `autobuild/`.
- Contract 2.5 was changed beyond the merge line, because the clause lists the refused tables by name and would have been wrong without the two.

## Skipped

Nothing.

## For the chain session:

- The record line of `tenancy.md` 2.5 names `autobuild/reports/TWS3S17.review.md`, which does not exist yet. That review has to read migration 3818 and clause 2.5 and name `docs/contracts/tenancy.md` by its full path, or `node tools/checks/frozen.mjs --reviewed` fails. If another review reads this merge, change the line to that report.
- TWS8 changes the same function in 3817. If it lands after us, 3817 runs before 3818 in a new database and after it in one that has 3818 already, so its body must hold our two names and ours must hold its change. Safest is a new number above 3818 for whoever comes second, made from the newest body.
- `tools/test/count-baseline.json` holds main's test names. The titles of two cases changed here (the key list, the kinds of tables), so a comparison against it names them as renamed.
