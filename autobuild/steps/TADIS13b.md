# TADIS13b · First whole

- Mark: after TADS. Requirements: Q41.1627, Q41.1632, Q41.1668. Print them whole: `node autobuild/steps/tadi-checks.mjs req
  Q41.1627 Q41.1632 Q41.1668`

## Outcome

A person sends a form at a simulated platform and stands in the CRM of the right tenant, by the real jobs alone; the documents
and the later briefs agree with what was built.

## Read

- autobuild/SPEC.md: Q41.1611, Q41.1620 to Q41.1632
- `ls packages/server/src/advertising/leads` and the head comment of each file; the reports since TADIS01, lines `Provides:` and
  `Deviations:`
- `packages/server/test/advertising/sim/{world,leads}.ts`
- docs/ARCHITECTURE.md, the section of this track; "What it gives and what is settled" of TADIS14a, TADIS15a, TADIS15b, TADIS16,
  TADIS17a

## Owns

- `packages/server/test/advertising/leads/first-whole.test.ts`
- `packages/server/src/advertising/leads/**`
- `packages/server/test/advertising/leads/**`
- `packages/server/src/origins/**`
- `docs/ARCHITECTURE.md`
- `docs/DECISIONS.md` (lines at its end only)

## Do not change

- `packages/server/test/advertising/leads/attacks/`: the frozen attack cases of TADIS02a are the specification. A case this step
  cannot run yet: a line `Moved case: <id> to <later step>: <why>` in the report. A case that is wrong: `STATUS: BLOCKED` with
  the reason.
- `autobuild/` but for your report and a line in `autobuild/FINDINGS.md`; `docs/design/`, `docs/plan/`; `packages/ads*`,
  `advertising/transport/`, `inbox/`, `packages/records/`, `connectors/`, `templates/crm/objects/`, `tools/checks/`; an applied
  migration of another track.

## Interfaces: what it gives and what is settled

- One test with the job runner and the set clock, for two tenants: a plan with a lead form is launched; the form is made; a bell
  comes; the lead is read, stored, written; the origin names the campaign; a second lead without a bell comes by polling; a form
  that is not ours waits until it is confirmed; the account is disconnected and its last lead still arrives. At Google and
  TikTok the same without the parts they do not have.
- Mend seams at their cause, with a test. Bring the section in docs/ARCHITECTURE.md in line with the code: the proof of
  Q41.1622, the bell, who calls whom. The section exists ("Leads in, and where a record came from (track TADI)"); its last
  paragraph "Not connected yet" is what has to be brought up to date.
- `Plan changes needed:` for the briefs that follow, or "none". Do not edit briefs or the plan.

## Rules that bind this step

- It needs TADS in `main` and `main` merged here. **This brief was written before that**: read docs/DECISIONS.md, "TADI: names
  that differ from the specs", first; TADIS01 corrects names in these briefs, and the merged code wins over both. A behaviour
  that is missing: `STATUS: BLOCKED` with the exact text, never a stand-in. `now` comes from `adsNow()` only.
- Tenant data through `getTenantDb`, writes through `commitChange` (it wants an audit row and at least one event: ids, codes and
  counts only), records through the record store, ids from `newId()`. An id from outside is looked up in this tenant's rows;
  another tenant's reads as not found. **No value of a lead in any log line, error, event, audit row, alarm or job payload.**
- No call to a platform, no real credential, no deploy, no screen, no browser test, no feature switched on. Use what the
  repository has (builder rule 14): this brief names it; the report line `Rule 14:` says what was used or looked for.
- A choice of yours: one line `- TADIS13b: …` at the end of docs/DECISIONS.md under "## Final build, track TADI" (add the
  heading once), appended in one command. About 770 lines without tests are the aim; much more with a clean cut: report the cut,
  never drop a rule.

## Done when

- `first-whole.test.ts` passes and no step in it is called by hand that a job should do
- these pass: `pnpm test packages/server/test/advertising/leads/first-whole.test.ts`, `pnpm test
  packages/server/test/advertising packages/server/test/origins`
- `node autobuild/steps/tadi-checks.mjs needs tads`, `node autobuild/steps/tadi-checks.mjs scope TADIS13b` pass
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0
- **last and alone**, the full verify: first look that no other agent's tests run (`pgrep -af "[v]itest|[v]erify.mjs"`; wait
  until they ended), then `mkdir -p .tmp; nohup sh -c 'S=$(date +%s); pnpm verify; echo "exit $? after $(($(date +%s)-S)) s"' >
  .tmp/verify-TADIS13b.log 2>&1 &`. It takes 20 to 25 minutes, sometimes 32; wait in calls of under ten minutes and do not end
  your turn. The report gets the line `Verify: exit 0 (<seconds> s)` only when the log says so. A change of code after it: run
  it again. A red test outside this track: run it alone, write it into `autobuild/FINDINGS.md` (id `TADI-F<n>`), run again; a
  step never closes on a red run
- the report (`autobuild/reports/TADIS13b.md`) also has `Rule 14:`, `Provides:`, `Plan changes needed:`, each at the start of a
  line with its text on that line or below it (`Provides:` = exported names with signatures), and under `Deviations:` every
  changed file that "Owns" does not name; see that `node autobuild/steps/tadi-checks.mjs report TADIS13b 'Rule 14:' 'Provides:'
  'Plan changes needed:'` finds nothing missing but the line `Verify:`

## Out of scope

- Load, kills, thousands of leads (TADIS17a to TADIS18).

## Review

Does the test prove the way of a real lead, or does it help it along?

By an agent that did not see the work. **This wins over your prompt and over rule 4 for reviewers: do not run `pnpm verify`.**
Run this step's commands and the three phases of `tools/verify.mjs`. When you changed code, your report names every changed file
under `Changed after the full run:`; the next step's full run covers them.
