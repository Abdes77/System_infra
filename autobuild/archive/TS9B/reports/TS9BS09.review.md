# TS9BS09 · Review

## Found and changed

1. **A run with an older configuration could undo the plan of a newer publish** (medium; no wrong total, but the plan stayed
   wrong for up to a day). `planTenant` loaded the published configuration once, before it waited for the tenant's lock, and
   decided under the lock with that copy. A daily run or an earlier publish's run that had loaded version N could so write
   after the run of version N+1 had finished: it marked the rollups the new version needs and made those of the old one again.
   Changed in `packages/server/src/totals/plan-tenant.ts`: the published version is read before the configuration is loaded and
   again under the lock; when it differs, nothing is written and the run decides anew with what is published now (one of its three attempts).
   New test in `packages/server/test/background/totals-plan.test.ts`: "a publish between the configuration a run read and
   its change: the run decides anew, for what is published now". It fails without the check. One line in `docs/DECISIONS.md`.

## Seen, not changed

- A publish that commits after the check under the lock and whose whole run then reads before this change commits is still not
  seen. That window is the few statements of one change. Closing it would need a lock on `tenant.config_state`, for which a
  publish would wait; the brief forbids that.
- New rollups are planned while the old ones stay for 7 days, so more than 8 per type and 24 per tenant can be active for a while
  (the builder's "Known limits"). It follows the design; for TS9BS14 and TS9BS15 to measure.

## Checked, without a finding

- Shapes of every published page with its slots and children, small types dropped, every role's rule expanded with
  placeholders, an expansion error counted as unmappable.
- One change under the lock with the rollups read again; nothing written when nothing differs; `totals.sync` queued in the same change.
- Unneeded marked, cleared and switched off after 7 days; staff rollups touched only when the feature is back, and one that staff
  switched off later stays off.
- `publishedConfigOf` in `usage-sweep.ts`: `defaultSchemaOf` answers as before, also without a configuration.
- Audit detail and event hold four counts only. The feature gates the job; a publish only leaves its event.
- The tests prove the sentence beside their tag; the change to `kpi.test.ts` leaves its assertion as it was. In the isolation entry, reading B's
  pages or counts for A would give another plan than the one expected.
- No frozen contract file changed, no file copied from elsewhere, no new dependency, no second implementation of an existing piece.

## Commands, after the change

- `node autobuild/steps/ts9b-checks.mjs cases s09`: ok.
- `pnpm test packages/server/test/isolation/jobs.test.ts packages/server/test/totals packages/config/test packages/permissions/test
  packages/server/test/background/totals`: exit 0.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: ok.
- Not run: the full `pnpm verify`. `autobuild/steps/TS9B-common.md`, "Reviewers", asks for the commands above instead. The builder's
  full run was before this change.
