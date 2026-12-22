# TADIS18 · KAD19: 5,000 tenants

- Mark: after TADS. Requirements: Q41.1666, Q41.1667. Print them whole: `node autobuild/steps/tadi-checks.mjs req Q41.1666
  Q41.1667`

## Outcome

It is known that 5,000 tenants get their leads in time, what the limit of each platform is, how many the cron alone carries, and
that no normal page pays for it.

## Read

- autobuild/SPEC.md: Q41.1620, Q41.1666, Q41.1667
- `tools/kpi/ads-leads-run.ts`; KAD12 in `tools/kpi/ads-server-run.ts`
- docs/RUNBOOK.md, the lines of TADS on the cron and the worker

## Owns

- `tools/kpi/ads-leads.mjs`
- `tools/kpi/ads-leads-run.ts`
- `packages/server/test/advertising/leads/statements.test.ts`
- `packages/server/src/advertising/leads/**`
- `packages/server/test/advertising/leads/**`
- `packages/server/src/origins/**`
- `docs/KPI_LOG.md`
- `docs/RUNBOOK.md`
- `docs/DECISIONS.md` (lines at its end only)

## Do not change

- `packages/server/test/advertising/leads/attacks/`: the frozen attack cases of TADIS02a are the specification. A case this step
  cannot run yet: a line `Moved case: <id> to <later step>: <why>` in the report. A case that is wrong: `STATUS: BLOCKED` with
  the reason.
- `autobuild/` but for your report and a line in `autobuild/FINDINGS.md`; `docs/design/`, `docs/plan/`; `packages/ads*`,
  `advertising/transport/`, `inbox/`, `packages/records/`, `connectors/`, `templates/crm/objects/`, `tools/checks/`; an applied
  migration of another track.

## Interfaces: what it gives and what is settled

- The builder and the reviewer run a **small size** only (`--tenants 250`, a fixed seed, and planted faults at that size); **the
  gate alone runs the full size** of `--gate`, and writes autobuild/kpi.json and docs/KPI_LOG.md.
- KAD19 with the mix of Q41.1666, answers in 300 ms, the paces of the door: KAD10 holds with the worker; reading takes at most
  half of any platform's pace; the largest number the cron drain alone carries is recorded in docs/KPI_LOG.md; p95 of
  `records.list` while leads come in at most 1.05 times without, in turns on the same machine. `--tenants <n>` makes a small
  run.
- **What cannot hold is said**: the run prints per platform how many forms can be read in 15 minutes (TikTok about 400 for all
  tenants together) and that `leads_behind` shows it.
- `statements.test.ts`: statements of `records.list`, `records.get`, `records.create` and the calls of the home page with the
  track on and off: equal.
- Mend a slow place in the product; never the limits of the platform or the target.

## Rules that bind this step

- It needs TADS in `main` and `main` merged here. **This brief was written before that**: read docs/DECISIONS.md, "TADI: names
  that differ from the specs", first; TADIS01 corrects names in these briefs, and the merged code wins over both. A behaviour
  that is missing: `STATUS: BLOCKED` with the exact text, never a stand-in. `now` comes from `adsNow()` only.
- Tenant data through `getTenantDb`, writes through `commitChange` (it wants an audit row and at least one event: ids, codes and
  counts only), records through the record store, ids from `newId()`. An id from outside is looked up in this tenant's rows;
  another tenant's reads as not found. **No value of a lead in any log line, error, event, audit row, alarm or job payload.**
- No call to a platform, no real credential, no deploy, no screen, no browser test, no feature switched on. Use what the
  repository has (builder rule 14): this brief names it; the report line `Rule 14:` says what was used or looked for.
- A choice of yours: one line `- TADIS18: …` at the end of docs/DECISIONS.md under "## Final build, track TADI" (add the heading
  once), appended in one command. About 770 lines without tests are the aim; much more with a clean cut: report the cut, never
  drop a rule.

## Done when

- at the small size the command exits 0; docs/RUNBOOK.md says where the numbers of the full run stand (docs/KPI_LOG.md, KAD19),
  and what to do when they are passed
- these pass: `pnpm test packages/server/test/advertising/leads/statements.test.ts`
- `node autobuild/steps/tadi-checks.mjs needs tads`, `node autobuild/steps/tadi-checks.mjs scope TADIS18` pass
- run by the gate alone, not by you: `node tools/kpi/ads-leads.mjs --only KAD19 --gate`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0
- **last and alone**, the full verify: first look that no other agent's tests run (`pgrep -af "[v]itest|[v]erify.mjs"`; wait
  until they ended), then `mkdir -p .tmp; nohup sh -c 'S=$(date +%s); pnpm verify; echo "exit $? after $(($(date +%s)-S)) s"' >
  .tmp/verify-TADIS18.log 2>&1 &`. It takes 20 to 25 minutes, sometimes 32; wait in calls of under ten minutes and do not end
  your turn. The report gets the line `Verify: exit 0 (<seconds> s)` only when the log says so. A change of code after it: run
  it again. A red test outside this track: run it alone, write it into `autobuild/FINDINGS.md` (id `TADI-F<n>`), run again; a
  step never closes on a red run
- the report (`autobuild/reports/TADIS18.md`) also has `Rule 14:`, `Provides:`, each at the start of a line with its text on
  that line or below it (`Provides:` = exported names with signatures), and under `Deviations:` every changed file that "Owns"
  does not name; see that `node autobuild/steps/tadi-checks.mjs report TADIS18 'Rule 14:' 'Provides:'` finds nothing missing but
  the line `Verify:`

## Out of scope

- A higher pace, TikTok's notifications (TADT2).

## Review

Is the load what Q41.1666 describes? Recompute the due tenants a minute and the requests from the printed numbers.

By an agent that did not see the work. **This wins over your prompt and over rule 4 for reviewers: do not run `pnpm verify`.**
Run this step's commands and the three phases of `tools/verify.mjs`. Of the KPI commands only the small size; the gate runs the
full one. When you changed code, your report names every changed file under `Changed after the full run:`; the next step's full
run covers them.
