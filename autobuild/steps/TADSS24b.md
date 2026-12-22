# TADSS24b · Unpaid, closed, switched off

- Mark: needs TADK and TADH. Exactly: the feature keys; `advertisingSettled` meets TADY's hook in `delete.ts` when merged. Read what
  TADSS01 wrote in docs/DECISIONS.md ("TADS: names that differ from the specs") first; the merged code wins over this brief.
- Beside: one step at a time, unless the chain session decides otherwise.
- Requirements: Q41.1143. Print them in full: `node autobuild/steps/tads-checks.mjs req Q41.1143`

## Outcome

A tenant that cannot pay, is being closed or deleted, or loses the feature does not go on advertising unseen.

## Read

- autobuild/steps/TADS-contract.md (gate, database, rules of the track: all of it)
- packages/server-admin/src/procedures/{tenants,delete}.ts (`tenants.close`, `tenantsDelete`)
- packages/server/src/advertising/watch/job.ts, core/state.ts, changes/stop.ts; packages/jobs/src/run.ts (what is skipped)

## Owns

- packages/server/src/advertising/watch/lifecycle.ts
- packages/server/test/advertising/watch/lifecycle.test.ts
- packages/server-admin/src/procedures/tenants.ts and delete.ts: one call each,
  packages/server-admin/test/advertising/lifecycle.test.ts
- packages/server/src/index.ts: the exports the staff side needs

## Do not change

- What T11F, T20E and TADY wrote in those files.
- What section 3 of the contract file lists; every file of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

- Stage `restricted` or `shut`: the next watch stops the tenant (`stopped`, reason `unpaid`); back at `ok` it may start again, not
  by itself.
- `tenants.close`: `CONFLICT` `advertising_running` while a campaign of ours may be active or a change is in flight, and makes the
  staff stop itself, so that a second try a minute later works.
- `advertisingSettled(db)`; else `advertising_not_settled`, the code TADY uses.
- The feature switched off while campaigns run: alarm `feature_off_running` from the schedule's own look at `ads_due_tenants`
  against the features. The door blocks pauses then too (difference 7): the runbook says "stop first, then switch off".

## Done when

- the watch of a tenant at each stage
- close refused, then done after the pauses; delete refused with a day not settled
- the feature switched off with a running campaign: the alarm, and the spending in the simulator ends with the end day inside the
  limit
- `pnpm test packages/server-admin` passes
- `node autobuild/steps/tads-checks.mjs tests packages/server/test/advertising/watch
  packages/server-admin/test/advertising/lifecycle.test.ts` passes, and so do the other commands of the plan for this step
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tads-checks.mjs scope` exit 0;
  last, **builder only**, `node autobuild/steps/tads-checks.mjs save TADSS24b` (the full `pnpm verify`; contract section 1) ends
  with exit 0 and the report has its line `Verify: exit 0 in <s> s`; the report has the lines `Rule 14:`, `Provides:`

## Out of scope

- Texts of the runbook (TADSS33).

## Review

By an agent that did not see the work, on Opus at high effort. Close, delete and lock a tenant in the middle of every state. A
reviewer does not run the full `pnpm verify` (contract section 1).

**Fable owed.** The reviewer (not the builder) adds this one line at the end of autobuild/FABLE_OWED.md:

```
| TADS | TADSS24b | second look at `tenants.close`, `delete` and unpaid tenants (money path, isolation) (independent review done on Opus at high) | `git log --oneline --grep '^TADSS24b'` |
```
