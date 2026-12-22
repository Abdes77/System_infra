# TADSS23a · The watchdog and its pauses

- Mark: needs TADK and TADH. Exactly: `watchSpend` of `@erp/ads`; the feature key for job and schedule. Read what TADSS01 wrote in
  docs/DECISIONS.md ("TADS: names that differ from the specs") first; the merged code wins over this brief.
- Beside: one step at a time, unless the chain session decides otherwise.
- Requirements: Q41.1175, Q41.1176, Q41.1180. Print them in full: `node autobuild/steps/tads-checks.mjs req Q41.1175 Q41.1176
  Q41.1180`

## Outcome

Accounts are looked at as often as their spending asks for, and paused before a limit is passed, also when no figures arrive.

## Read

- autobuild/steps/TADS-contract.md (gate, database, rules of the track: all of it)
- docs/design/part-41.md lines 265 to 286
- packages/ads/src/watch.ts (contract)
- packages/server/src/advertising/sync/{figures,structure}.ts, limits/guard-input.ts, changes/stop.ts, jobs.ts
- packages/jobs/src/registry.ts (`due`)

## Owns

- packages/server/src/advertising/watch/{job,act}.ts, jobs.ts
- packages/server/test/advertising/watch/{job,act}.test.ts
- packages/server/test/isolation-jobs/advertising-tads.ts: this job

## Do not change

- What section 3 of the contract file lists; every file of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

- Job `advertising.watch` with a schedule every 60 s and `due: (limit) => platformApi().ads_due_tenants('watch', limit)`; the
  schedules of `figures`, `structure` and `end_days` get theirs here too.
- Order of a run: stops of platform and everything first (write this tenant's pauses), then figures, structure when older than 6
  hours, input, `watchSpend`, act, `next_watch_at`, `ads_due_put`.
- A reading that fails: `watchSpend` runs with the old `figuresReadAt`, so `blind` comes by the clock.
- `total` pauses all accounts, `funds` all managed ones, in one transaction through `stopIn`. Nobody is paused because a month
  turns.
- **At LinkedIn "days times the daily budget" is no limit** and at TikTok the account's own figure counts: both come from the input;
  no shortcut here.
- `near`: event `advertising.limit.near { accountId }`, once a month and limit.

## Done when

- each verdict on the simulated platform with the truth compared after the pause
- a dead platform for 25 hours: `blind`; a dead job for 10 days: no month passes its limit
- interval 180, 60, 15; made due by a lower limit and a person's change
- two watch jobs of one tenant at once
- 40 tenants due at once: 40 jobs, no walk over all tenants
- `node autobuild/steps/tads-checks.mjs tests packages/server/test/advertising/watch` passes, and so do the other commands of the
  plan for this step: `pnpm kpi:k1 --gate`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tads-checks.mjs scope` exit 0;
  last, **builder only**, `node autobuild/steps/tads-checks.mjs save TADSS23a` (the full `pnpm verify`; contract section 1) ends
  with exit 0 and the report has its line `Verify: exit 0 in <s> s`; the report has the lines `Rule 14:`, `Provides:`

## Out of scope

- Starting again (TADSS23b), breaker (TADSS24a).

## Review

By an agent that did not see the work, on Opus at high effort. Hide spending from it. A reviewer does not run the full `pnpm verify`
(contract section 1).

**Fable owed.** The reviewer (not the builder) adds this one line at the end of autobuild/FABLE_OWED.md:

```
| TADS | TADSS23a | second look at the watchdog (money path) (independent review done on Opus at high) | `git log --oneline --grep '^TADSS23a'` |
```
