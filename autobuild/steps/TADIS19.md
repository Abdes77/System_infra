# TADIS19 · Acceptance

- Mark: after TADS. Requirements: Q41.1661, Q41.1663, Q41.1664, Q41.1665, Q41.1666. Print them whole: `node
  autobuild/steps/tadi-checks.mjs req Q41.1661 Q41.1663 Q41.1664 Q41.1665 Q41.1666`

## Outcome

The track is proven as a whole, with every reading beside its target and beside the reading at the start, ready for closing.

## Read

- autobuild/SPEC.md: "KPIs of this track", "What changes for people using the app"
- autobuild/CHAIN_C.md, differences 5, 8, 9; autobuild/PLAN_NOTES.md, "Orders to the track session"
- docs/BUILD_REPORT.md, the section of this track; autobuild/kpi.json

## Owns

- `docs/BUILD_REPORT.md`
- `docs/KPI_LOG.md`
- `docs/acceptance/suites.json`
- `THIRD_PARTY.md`
- `docs/DECISIONS.md` (lines at its end only)

## Do not change

- `packages/server/test/advertising/leads/attacks/`: the frozen attack cases of TADIS02a are the specification. A case this step
  cannot run yet: a line `Moved case: <id> to <later step>: <why>` in the report. A case that is wrong: `STATUS: BLOCKED` with
  the reason.
- `autobuild/` but for your report and a line in `autobuild/FINDINGS.md`; `docs/design/`, `docs/plan/`; `packages/ads*`,
  `advertising/transport/`, `inbox/`, `packages/records/`, `connectors/`, `templates/crm/objects/`, `tools/checks/`; an applied
  migration of another track.

## Interfaces: what it gives and what is settled

- You **quote** readings and measure as little as possible: KAD4, KAD10, KAD18, KAD19 as their gates wrote them
  (autobuild/kpi.json, docs/KPI_LOG.md), each with its step; K1, K2, K4 and K6 are run by the gate of this step alone, and you
  put the reading at the plan's commit beside them (`git show <commit>:autobuild/kpi.json`); the track session adds the gate's
  numbers. After TADIS10d only KAD18 was run again, by its own gate; after TADIS14b none.
- **The Fable reviews and what came after them** (`Since the Fable reviews:`): `node autobuild/steps/tadi-checks.mjs
  since-review` prints, for each step of the Fable list, which of its files changed after its review. Copy the output. When it
  is not empty the track session has one Fable review read only that diff before it reports "ready" (PLAN_NOTES.md, "Orders to
  the track session").
- The full `pnpm verify` to its end is your last run; it stands for `pnpm accept:run --only verify`, which stops at 1,000 s (the
  decision of CHAIN_C, differences 5 and 8). No limit is raised, no test removed or loosened.
- `Deploy:` "migrations 4150 to 4153 run; no variable is needed to start; `ADS_META_HOOK_TOKEN` only for Meta's notifications;
  nothing runs until `advertising.leads` is on". `Deleted files:` the output of `git diff --name-status --diff-filter=D
  origin/main...HEAD -- . ':!autobuild/archive'`, which is empty.
- `Not verified:` no platform was called; whether TADIS10d and TADIS14b were built, and if not, that TADM or TADV connects them.
- A failure is `STATUS: BLOCKED` with the command and its last thirty lines; mend no code here. `THIRD_PARTY.md` only when a
  file was copied without its row.

## Rules that bind this step

- It needs TADS in `main` and `main` merged here. **This brief was written before that**: read docs/DECISIONS.md, "TADI: names
  that differ from the specs", first; TADIS01 corrects names in these briefs, and the merged code wins over both. A behaviour
  that is missing: `STATUS: BLOCKED` with the exact text, never a stand-in. `now` comes from `adsNow()` only.
- Tenant data through `getTenantDb`, writes through `commitChange` (it wants an audit row and at least one event: ids, codes and
  counts only), records through the record store, ids from `newId()`. An id from outside is looked up in this tenant's rows;
  another tenant's reads as not found. **No value of a lead in any log line, error, event, audit row, alarm or job payload.**
- No call to a platform, no real credential, no deploy, no screen, no browser test, no feature switched on. Use what the
  repository has (builder rule 14): this brief names it; the report line `Rule 14:` says what was used or looked for.
- A choice of yours: one line `- TADIS19: …` at the end of docs/DECISIONS.md under "## Final build, track TADI" (add the heading
  once), appended in one command. About 770 lines without tests are the aim; much more with a clean cut: report the cut, never
  drop a rule.

## Done when

- docs/BUILD_REPORT.md has every KPI of the track with target, reading and verdict
- the output of `since-review` stands in the report
- these pass: `pnpm check:licences`, `pnpm accept:run --only check:selftest --strict`, `node autobuild/steps/tadi-checks.mjs
  attacks --all`
- `node autobuild/steps/tadi-checks.mjs needs tads`, `node autobuild/steps/tadi-checks.mjs scope TADIS19` pass
- run by the gate alone, not by you: `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`, `pnpm kpi:k4 --gate`, `pnpm kpi:k6 --gate`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0
- **last and alone**, the full verify: first look that no other agent's tests run (`pgrep -af "[v]itest|[v]erify.mjs"`; wait
  until they ended), then `mkdir -p .tmp; nohup sh -c 'S=$(date +%s); pnpm verify; echo "exit $? after $(($(date +%s)-S)) s"' >
  .tmp/verify-TADIS19.log 2>&1 &`. It takes 20 to 25 minutes, sometimes 32; wait in calls of under ten minutes and do not end
  your turn. The report gets the line `Verify: exit 0 (<seconds> s)` only when the log says so. A change of code after it: run
  it again. A red test outside this track: run it alone, write it into `autobuild/FINDINGS.md` (id `TADI-F<n>`), run again; a
  step never closes on a red run
- the report (`autobuild/reports/TADIS19.md`) also has `Rule 14:`, `Provides:`, `Readings:`, `Since the Fable reviews:`,
  `Deploy:`, `Deleted files:`, `Not verified:`, `For the chain session:`, each at the start of a line with its text on that line
  or below it (`Provides:` = exported names with signatures), and under `Deviations:` every changed file that "Owns" does not
  name; see that `node autobuild/steps/tadi-checks.mjs report TADIS19 'Rule 14:' 'Provides:' 'Readings:' 'Since the Fable
  reviews:' 'Deploy:' 'Deleted files:' 'Not verified:' 'For the chain session:'` finds nothing missing but the line `Verify:`

## Out of scope

- Merging `main`, `pnpm test:e2e`, the archive: the track session.
