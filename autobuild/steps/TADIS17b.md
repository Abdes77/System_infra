# TADIS17b · KAD18 and KAD10: the right tenant, and how fast

- Mark: after TADS. Requirements: Q41.1664, Q41.1665. Print them whole: `node autobuild/steps/tadi-checks.mjs req Q41.1664
  Q41.1665`

## Outcome

With accounts, Pages and forms moving between 200 tenants no lead or origin stands in a tenant that is not its own, and leads
arrive within the minutes promised.

## Read

- autobuild/SPEC.md: Q41.1615, Q41.1664, Q41.1665
- `tools/kpi/ads-leads.mjs`, `ads-leads-run.ts`
- `packages/server/test/advertising/leads/attacks/{moves,page-proof}.json`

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

- The builder and the reviewer run a **small size** only (`--leads 500`, a fixed seed, and planted faults at that size); **the
  gate alone runs the full size** of `--gate`, and writes autobuild/kpi.json and docs/KPI_LOG.md.
- KAD18: 10,000 submissions among 200 tenants, everything on the set clock; Pages sold inside and outside, coming back, sign-ins
  that end, several sign-ins of one tenant of which some lose the right, staff who vouch; plus every case of points 1 to 4 of
  Q41.1662. Leads or origins in a tenant that did not hold the Page or account at that instant: 0. It also counts what the new
  holder failed to get: 0 after one hour.
- Planted: `skip_held_from`, `check_before_request`, `route_kept_after_move`, `read_unconfirmed_form`, `no_page_proof`,
  `proof_before_answer`, `gap_ignored`, `lost_keeps_hold`, and one of the plan: `one_sign_in_gives_up` (a Page given up although
  another sign-in still lists it: found as leads the holder failed to get).
- KAD10: one drain a minute as the cron does; from the submission to the record at most 5 minutes with a bell, 15 polled; lost
  bells apart: at most 70 minutes for the first, then 15. Median and highest are noted.
- A defect is mended in the product with a fixed case in `pnpm test`.

## Rules that bind this step

- It needs TADS in `main` and `main` merged here. **This brief was written before that**: read docs/DECISIONS.md, "TADI: names
  that differ from the specs", first; TADIS01 corrects names in these briefs, and the merged code wins over both. A behaviour
  that is missing: `STATUS: BLOCKED` with the exact text, never a stand-in. `now` comes from `adsNow()` only.
- Tenant data through `getTenantDb`, writes through `commitChange` (it wants an audit row and at least one event: ids, codes and
  counts only), records through the record store, ids from `newId()`. An id from outside is looked up in this tenant's rows;
  another tenant's reads as not found. **No value of a lead in any log line, error, event, audit row, alarm or job payload.**
- No call to a platform, no real credential, no deploy, no screen, no browser test, no feature switched on. Use what the
  repository has (builder rule 14): this brief names it; the report line `Rule 14:` says what was used or looked for.
- A choice of yours: one line `- TADIS17b: …` at the end of docs/DECISIONS.md under "## Final build, track TADI" (add the
  heading once), appended in one command. About 770 lines without tests are the aim; much more with a clean cut: report the cut,
  never drop a rule.

## Done when

- at the small size the three commands exit 0; the report has seed, moves by kind, median and highest
- these pass: `pnpm test tools/kpi/test/ads-leads.test.ts`
- `node autobuild/steps/tadi-checks.mjs needs tads`, `node autobuild/steps/tadi-checks.mjs scope TADIS17b` pass
- run by the gate alone, not by you: `node tools/kpi/ads-leads.mjs --only KAD18 --gate`, `node tools/kpi/ads-leads.mjs --only
  KAD18 --plant all --gate`, `node tools/kpi/ads-leads.mjs --only KAD10 --gate`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0
- **last and alone**, the full verify: first look that no other agent's tests run (`pgrep -af "[v]itest|[v]erify.mjs"`; wait
  until they ended), then `mkdir -p .tmp; nohup sh -c 'S=$(date +%s); pnpm verify; echo "exit $? after $(($(date +%s)-S)) s"' >
  .tmp/verify-TADIS17b.log 2>&1 &`. It takes 20 to 25 minutes, sometimes 32; wait in calls of under ten minutes and do not end
  your turn. The report gets the line `Verify: exit 0 (<seconds> s)` only when the log says so. A change of code after it: run
  it again. A red test outside this track: run it alone, write it into `autobuild/FINDINGS.md` (id `TADI-F<n>`), run again; a
  step never closes on a red run
- the report (`autobuild/reports/TADIS17b.md`) also has `Rule 14:`, `Provides:`, each at the start of a line with its text on
  that line or below it (`Provides:` = exported names with signatures), and under `Deviations:` every changed file that "Owns"
  does not name; see that `node autobuild/steps/tadi-checks.mjs report TADIS17b 'Rule 14:' 'Provides:'` finds nothing missing
  but the line `Verify:`

## Out of scope

- 5,000 tenants (TADIS18).

## Review

Plant a fault of your own in the Page proof. Is "who held it at that instant" in the simulator worked out independently of our
code?

By an agent that did not see the work. **This wins over your prompt and over rule 4 for reviewers: do not run `pnpm verify`.**
Run this step's commands and the three phases of `tools/verify.mjs`. Of the KPI commands only the small size; the gate runs the
full one. When you changed code, your report names every changed file under `Changed after the full run:`; the next step's full
run covers them.
