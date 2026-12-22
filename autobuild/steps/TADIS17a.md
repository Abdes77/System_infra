# TADIS17a · KAD4: nothing lost, nothing twice

- Mark: after TADS. Requirements: Q41.1663. Print them whole: `node autobuild/steps/tadi-checks.mjs req Q41.1663`

## Outcome

10,000 submissions with at least 500 killed processes end with every person once in the right place, and the tool finds each
fault that is planted.

## Read

- autobuild/SPEC.md: Q41.1663, "KPIs of this track"
- `tools/kpi/ads-server.mjs`, `ads-server-run.ts` (TADS: scratch databases, children, planted faults, the clock),
  `tools/kpi/lib.mjs`
- `packages/server/test/advertising/sim/leads.ts`

## Owns

- `tools/kpi/ads-leads.mjs`
- `tools/kpi/ads-leads-run.ts`
- `tools/kpi/test/ads-leads.test.ts`
- `packages/server/src/advertising/leads/**`
- `packages/server/test/advertising/leads/**`
- `packages/server/src/origins/**`
- `docs/KPI_LOG.md`
- `docs/DECISIONS.md` (lines at its end only)

## Do not change

- `packages/server/test/advertising/leads/attacks/`: the frozen attack cases of TADIS02a are the specification. A case this step
  cannot run yet: a line `Moved case: <id> to <later step>: <why>` in the report. A case that is wrong: `STATUS: BLOCKED` with
  the reason.
- `autobuild/` but for your report and a line in `autobuild/FINDINGS.md`; `docs/design/`, `docs/plan/`; `packages/ads*`,
  `advertising/transport/`, `inbox/`, `packages/records/`, `connectors/`, `templates/crm/objects/`, `tools/checks/`; an applied
  migration of another track.

## Interfaces: what it gives and what is settled

- `node tools/kpi/ads-leads.mjs --only <KPI> [--leads <n>] [--seed <n>] [--plant <name>|all] [--gate]`, the frame for KAD4,
  KAD10, KAD18, KAD19. Reuse the frame of `ads-server.mjs`; children and scratch databases are removed also after a failure. It
  writes `autobuild/kpi.json` and docs/KPI_LOG.md with its seed.
- The builder and the reviewer run a **small size** only (`--leads 500`, a fixed seed, and planted faults at that size); **the
  gate alone runs the full size** of `--gate`, and writes autobuild/kpi.json and docs/KPI_LOG.md.
- KAD4 as Q41.1663: 40 tenants, four platforms, 20 % people who come again, bells lost and repeated, `SIGKILL` at a random point
  at least 500 times in the six places named, two workers in a quarter of the runs, accounts disconnected and connected again, a
  managed and a connected account on one Page (with a port of the test).
- Compared with the simulator's truth: lost 0, twice 0, origins missing 0, counts wrong 0, values found neither in the record
  nor in `left_box` 0. Counted apart, and **exactly** those of the simulator's clock or the run fails: not read before another
  tenant took it, forms nobody confirmed, outside the proved time.
- Planted: `key_without_time`, `from_newest_lead`, `cursor_before_receipts`, `no_fixed_id`, `tiktok_resume`, `no_last_read`;
  each must be found; a planted run is smaller and stops at the first find. A defect is mended in the product, never in the
  check, with a fixed case in `pnpm test`. The two gate runs end within 60 minutes each.

## Rules that bind this step

- It needs TADS in `main` and `main` merged here. **This brief was written before that**: read docs/DECISIONS.md, "TADI: names
  that differ from the specs", first; TADIS01 corrects names in these briefs, and the merged code wins over both. A behaviour
  that is missing: `STATUS: BLOCKED` with the exact text, never a stand-in. `now` comes from `adsNow()` only.
- Tenant data through `getTenantDb`, writes through `commitChange` (it wants an audit row and at least one event: ids, codes and
  counts only), records through the record store, ids from `newId()`. An id from outside is looked up in this tenant's rows;
  another tenant's reads as not found. **No value of a lead in any log line, error, event, audit row, alarm or job payload.**
- No call to a platform, no real credential, no deploy, no screen, no browser test, no feature switched on. Use what the
  repository has (builder rule 14): this brief names it; the report line `Rule 14:` says what was used or looked for.
- A choice of yours: one line `- TADIS17a: …` at the end of docs/DECISIONS.md under "## Final build, track TADI" (add the
  heading once), appended in one command. About 770 lines without tests are the aim; much more with a clean cut: report the cut,
  never drop a rule.

## Done when

- at the small size both commands exit 0; the report has seed, kills by place, and the numbers counted apart
- these pass: `pnpm test tools/kpi/test/ads-leads.test.ts`
- `node autobuild/steps/tadi-checks.mjs needs tads`, `node autobuild/steps/tadi-checks.mjs scope TADIS17a` pass
- run by the gate alone, not by you: `node tools/kpi/ads-leads.mjs --only KAD4 --gate`, `node tools/kpi/ads-leads.mjs --only
  KAD4 --plant all --gate`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0
- **last and alone**, the full verify: first look that no other agent's tests run (`pgrep -af "[v]itest|[v]erify.mjs"`; wait
  until they ended), then `mkdir -p .tmp; nohup sh -c 'S=$(date +%s); pnpm verify; echo "exit $? after $(($(date +%s)-S)) s"' >
  .tmp/verify-TADIS17a.log 2>&1 &`. It takes 20 to 25 minutes, sometimes 32; wait in calls of under ten minutes and do not end
  your turn. The report gets the line `Verify: exit 0 (<seconds> s)` only when the log says so. A change of code after it: run
  it again. A red test outside this track: run it alone, write it into `autobuild/FINDINGS.md` (id `TADI-F<n>`), run again; a
  step never closes on a red run
- the report (`autobuild/reports/TADIS17a.md`) also has `Rule 14:`, `Provides:`, each at the start of a line with its text on
  that line or below it (`Provides:` = exported names with signatures), and under `Deviations:` every changed file that "Owns"
  does not name; see that `node autobuild/steps/tadi-checks.mjs report TADIS17a 'Rule 14:' 'Provides:'` finds nothing missing
  but the line `Verify:`

## Out of scope

- Whose lead under moving Pages, speed (TADIS17b); 5,000 tenants (TADIS18).

## Review

Plant a fault of your own that is not in the list and see that it is found. Is any difference explained away?

By an agent that did not see the work. **This wins over your prompt and over rule 4 for reviewers: do not run `pnpm verify`.**
Run this step's commands and the three phases of `tools/verify.mjs`. Of the KPI commands only the small size; the gate runs the
full one. When you changed code, your report names every changed file under `Changed after the full run:`; the next step's full
run covers them.
