# TADIS16 · Isolation

- Mark: after TADS. Requirements: Q41.1661, Q41.1662. Print them whole: `node autobuild/steps/tadi-checks.mjs req Q41.1661
  Q41.1662`

## Outcome

Every procedure, job, function and the open route of the track was attacked with another tenant's ids, every written attack case
is run, and new ones were added.

## Read

- autobuild/SPEC.md: Q41.1661, Q41.1662; docs/design/part-41.md section 10.1
- `packages/server/test/advertising/leads/attacks/*.json`; the inputs in `packages/server/test/isolation-inputs/` and
  `isolation-jobs/` that this track added
- `packages/server/test/isolation/schedule.test.ts` (an open route by hand)
- docs/HOWTO.md, "Close a security finding"; docs/THREAT_MODEL.md

## Owns

- `packages/server/test/advertising/leads/isolation.test.ts`
- `packages/server/test/advertising/leads/attacks-added/*`
- `packages/server/test/isolation/*.ts`
- `packages/server/test/isolation-inputs/*.ts`
- `packages/server/test/isolation-jobs/*.ts`
- `packages/permissions/test/matrix/part-41-leads.test.ts`
- `docs/THREAT_MODEL.md`
- `packages/server/src/advertising/leads/**`
- `packages/server/src/origins/**`
- `docs/DECISIONS.md` (lines at its end only)

## Do not change

- `packages/server/test/advertising/leads/attacks/`: the frozen attack cases of TADIS02a are the specification. A case this step
  cannot run yet: a line `Moved case: <id> to <later step>: <why>` in the report. A case that is wrong: `STATUS: BLOCKED` with
  the reason.
- `autobuild/` but for your report and a line in `autobuild/FINDINGS.md`; `docs/design/`, `docs/plan/`; `packages/ads*`,
  `advertising/transport/`, `inbox/`, `packages/records/`, `connectors/`, `templates/crm/objects/`, `tools/checks/`; an applied
  migration of another track.

## Interfaces: what it gives and what is settled

- You did not build this track. Fingerprint tenant B's rows and the platform's truth before and after; count requests: a job of
  A with an id of B does nothing **and sends nothing**.
- Every case not yet run is run here, and at least 12 of your own go into `attacks-added/` in the same form (the frozen folder
  stays as it is; its reader takes that folder too, and the gate counts them). Begin with two tenants and one Page, two sign-ins
  of one tenant, an agency's account, a landing address with somebody else's marker, a receipt id in a job.
- Leaks: one run of everything with marked names, addresses and numbers, then a search of log lines, events, audit rows, alarms,
  job payloads, staff answers and errors.
- A defect is mended at its cause with its case. One left open is written as docs/HOWTO.md says; an open high one is `STATUS:
  BLOCKED`. docs/THREAT_MODEL.md gets the open route and the Page proof with what is accepted (Q41.1615; "Decisions taken by
  default" 13 of the spec).

## Rules that bind this step

- It needs TADS in `main` and `main` merged here. **This brief was written before that**: read docs/DECISIONS.md, "TADI: names
  that differ from the specs", first; TADIS01 corrects names in these briefs, and the merged code wins over both. A behaviour
  that is missing: `STATUS: BLOCKED` with the exact text, never a stand-in. `now` comes from `adsNow()` only.
- Tenant data through `getTenantDb`, writes through `commitChange` (it wants an audit row and at least one event: ids, codes and
  counts only), records through the record store, ids from `newId()`. An id from outside is looked up in this tenant's rows;
  another tenant's reads as not found. **No value of a lead in any log line, error, event, audit row, alarm or job payload.**
- No call to a platform, no real credential, no deploy, no screen, no browser test, no feature switched on. Use what the
  repository has (builder rule 14): this brief names it; the report line `Rule 14:` says what was used or looked for.
- A choice of yours: one line `- TADIS16: …` at the end of docs/DECISIONS.md under "## Final build, track TADI" (add the heading
  once), appended in one command. About 770 lines without tests are the aim; much more with a clean cut: report the cut, never
  drop a rule.

## Done when

- `attacks --all` passes; K1 names every job of the track as covered; K2 passes
- the report lists the own cases and what each found
- these pass: `pnpm test packages/server/test/advertising/leads/isolation.test.ts`, `node autobuild/steps/tadi-checks.mjs
  attacks --all`, `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`
- `node autobuild/steps/tadi-checks.mjs needs tads`, `node autobuild/steps/tadi-checks.mjs attacks TADIS16`, `node
  autobuild/steps/tadi-checks.mjs scope TADIS16` pass (each case of this step is called as `leadAttack('<id>')`, this literal
  form)
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0
- **last and alone**, the full verify: first look that no other agent's tests run (`pgrep -af "[v]itest|[v]erify.mjs"`; wait
  until they ended), then `mkdir -p .tmp; nohup sh -c 'S=$(date +%s); pnpm verify; echo "exit $? after $(($(date +%s)-S)) s"' >
  .tmp/verify-TADIS16.log 2>&1 &`. It takes 20 to 25 minutes, sometimes 32; wait in calls of under ten minutes and do not end
  your turn. The report gets the line `Verify: exit 0 (<seconds> s)` only when the log says so. A change of code after it: run
  it again. A red test outside this track: run it alone, write it into `autobuild/FINDINGS.md` (id `TADI-F<n>`), run again; a
  step never closes on a red run
- the report (`autobuild/reports/TADIS16.md`) also has `Rule 14:`, `Provides:`, `Own cases:`, each at the start of a line with
  its text on that line or below it (`Provides:` = exported names with signatures), and under `Deviations:` every changed file
  that "Owns" does not name; see that `node autobuild/steps/tadi-checks.mjs report TADIS16 'Rule 14:' 'Provides:' 'Own cases:'`
  finds nothing missing but the line `Verify:`

## Out of scope

- Load and random runs (TADIS17a, TADIS17b).

## Review

Write three attacks the harden agent did not think of. Read each mended defect.

By an agent that did not see the work. **This wins over your prompt and over rule 4 for reviewers: do not run `pnpm verify`.**
Run this step's commands and the three phases of `tools/verify.mjs`. When you changed code, your report names every changed file
under `Changed after the full run:`; the next step's full run covers them.
