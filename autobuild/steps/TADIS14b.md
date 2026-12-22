# TADIS14b · The meter for leads

- Mark: after TADV. Requirements: Q41.1629. Print them whole: `node autobuild/steps/tadi-checks.mjs req Q41.1629`

## Outcome

Leads can be counted and limited like the other things TADV measures.

## Read

- autobuild/specs/TADV/SPEC.md, Q41.2021
- `packages/server/src/advertising/reach/meters.ts` and its test
- `packages/server/src/advertising/leads/figures.ts`

## Owns

- `packages/server/src/advertising/reach/meters.ts`
- `packages/server/test/advertising/reach/*.ts`
- `packages/server/test/advertising/leads/meter.test.ts`
- `docs/DECISIONS.md` (lines at its end only)

## Do not change

- `packages/server/test/advertising/leads/attacks/`: the frozen attack cases of TADIS02a are the specification. A case this step
  cannot run yet: a line `Moved case: <id> to <later step>: <why>` in the report. A case that is wrong: `STATUS: BLOCKED` with
  the reason.
- `autobuild/` but for your report and a line in `autobuild/FINDINGS.md`; `docs/design/`, `docs/plan/`; `packages/ads*`,
  `advertising/transport/`, `inbox/`, `packages/records/`, `connectors/`, `templates/crm/objects/`, `tools/checks/`; an applied
  migration of another track.

## Interfaces: what it gives and what is settled

- **This step may be left out**: when TADV is not in `main` at the end of the run the orchestrator blocks it, nothing depends on
  it, and the chain session is told that TADV adds the meter.
- The meter `advertising.leads` in the form of its neighbours, fed from what `figures.ts` counts: leads that became records,
  never the platform's own number, no test leads.

## Rules that bind this step

- It needs TADV in `main` and `main` merged here. **This brief was written before that**: read docs/DECISIONS.md, "TADI: names
  that differ from the specs", first; TADIS01 corrects names in these briefs, and the merged code wins over both. A behaviour
  that is missing: `STATUS: BLOCKED` with the exact text, never a stand-in. `now` comes from `adsNow()` only.
- Tenant data through `getTenantDb`, writes through `commitChange` (it wants an audit row and at least one event: ids, codes and
  counts only), records through the record store, ids from `newId()`. An id from outside is looked up in this tenant's rows;
  another tenant's reads as not found. **No value of a lead in any log line, error, event, audit row, alarm or job payload.**
- No call to a platform, no real credential, no deploy, no screen, no browser test, no feature switched on. Use what the
  repository has (builder rule 14): this brief names it; the report line `Rule 14:` says what was used or looked for.
- A choice of yours: one line `- TADIS14b: …` at the end of docs/DECISIONS.md under "## Final build, track TADI" (add the
  heading once), appended in one command. About 770 lines without tests are the aim; much more with a clean cut: report the cut,
  never drop a rule.

## Done when

- `meter.test.ts`: the meter equals the count of the report for the same days, for two tenants
- the present tests of `reach/` pass, with the list grown by one
- these pass: `pnpm test packages/server/test/advertising/leads/meter.test.ts`, `pnpm test
  packages/server/test/advertising/reach`
- `node autobuild/steps/tadi-checks.mjs needs tadv`, `node autobuild/steps/tadi-checks.mjs scope TADIS14b` pass
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0
- **last and alone**, the full verify: first look that no other agent's tests run (`pgrep -af "[v]itest|[v]erify.mjs"`; wait
  until they ended), then `mkdir -p .tmp; nohup sh -c 'S=$(date +%s); pnpm verify; echo "exit $? after $(($(date +%s)-S)) s"' >
  .tmp/verify-TADIS14b.log 2>&1 &`. It takes 20 to 25 minutes, sometimes 32; wait in calls of under ten minutes and do not end
  your turn. The report gets the line `Verify: exit 0 (<seconds> s)` only when the log says so. A change of code after it: run
  it again. A red test outside this track: run it alone, write it into `autobuild/FINDINGS.md` (id `TADI-F<n>`), run again; a
  step never closes on a red run
- the report (`autobuild/reports/TADIS14b.md`) also has `Rule 14:`, `Provides:`, `Left out:`, each at the start of a line with
  its text on that line or below it (`Provides:` = exported names with signatures), and under `Deviations:` every changed file
  that "Owns" does not name; see that `node autobuild/steps/tadi-checks.mjs report TADIS14b 'Rule 14:' 'Provides:' 'Left out:'`
  finds nothing missing but the line `Verify:`

## Out of scope

- Triggers and texts of TADV.
