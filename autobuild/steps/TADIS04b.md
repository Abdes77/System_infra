# TADIS04b · The feature key, `dueLimit`, and the switch for all tenants

- Mark: after TADS. Requirements: Q41.1620, Q41.1640, Q41.1641. Print them whole: `node autobuild/steps/tadi-checks.mjs req
  Q41.1620 Q41.1640 Q41.1641`

## Outcome

The key `advertising.leads` exists and is off; a schedule may hand out up to 1,000 due tenants a minute; staff can stop all
reading of leads with one command, without a deployment.

## Read

- autobuild/SPEC.md: Q41.1620, Q41.1640, Q41.1641
- `packages/jobs/src/{registry,schedules}.ts` and `packages/jobs/test/schedules-due.test.ts` (TADS's `due`)
- `tools/ads/platform-switch.mjs` and its test
- `packages/config/src/features.ts`, the entries `advertising.*`; docs/HOWTO.md, "Add a feature key"

## Owns

- `packages/config/src/features.ts`
- `packages/api-contract/test/contract.test.ts`
- `packages/jobs/src/registry.ts`
- `packages/jobs/src/schedules.ts`
- `packages/jobs/test/schedules-due-limit.test.ts`
- `tools/ads/platform-switch.mjs`
- `tools/test/ads-leads-switch.test.ts`
- `tools/test/ads-platform-switch.test.ts`
- `packages/server/src/advertising/leads/switch.ts`
- `packages/server/test/advertising/leads/switch.test.ts`
- `docs/DECISIONS.md` (lines at its end only)

## Do not change

- `packages/server/test/advertising/leads/attacks/`: the frozen attack cases of TADIS02a are the specification. A case this step
  cannot run yet: a line `Moved case: <id> to <later step>: <why>` in the report. A case that is wrong: `STATUS: BLOCKED` with
  the reason.
- `autobuild/` but for your report and a line in `autobuild/FINDINGS.md`; `docs/design/`, `docs/plan/`; `packages/ads*`,
  `advertising/transport/`, `inbox/`, `packages/records/`, `connectors/`, `templates/crm/objects/`, `tools/checks/`; an applied
  migration of another track.

## Interfaces: what it gives and what is settled

- The key comes here and not in TADIS14a as the spec has it, because TADIS08 and the jobs of TADIS11b name it. It starts off; no
  plan has it. It goes to the end of the exact list of keys in `packages/api-contract/test/contract.test.ts` too.
- `defineSchedule` gets `dueLimit?: number` beside `due`: default 200, a whole number from 1 to 1,000, else refused when it
  registers; without `due` refused. **Every existing schedule sends exactly the jobs it sent before**: the present tests of the
  package stay unchanged and pass.
- The tool gets `leads-off` and `leads-on` in the form of its other commands (the spec writes them as options), with `--platform
  <p>|all`, the staff audit row, repeatable, and `show` names them. The stop switch of advertising does **not** stop leads: a
  person who sent a form a minute before is still a lead. A sealed platform does.
- `switch.ts`: `leadsOff(platform)`, kept in memory for at most 30 seconds; when the answer cannot be read, the last known one
  holds, and without one: off.

## Rules that bind this step

- It needs TADS in `main` and `main` merged here. **This brief was written before that**: read docs/DECISIONS.md, "TADI: names
  that differ from the specs", first; TADIS01 corrects names in these briefs, and the merged code wins over both. A behaviour
  that is missing: `STATUS: BLOCKED` with the exact text, never a stand-in. `now` comes from `adsNow()` only.
- Tenant data through `getTenantDb`, writes through `commitChange` (it wants an audit row and at least one event: ids, codes and
  counts only), records through the record store, ids from `newId()`. An id from outside is looked up in this tenant's rows;
  another tenant's reads as not found. **No value of a lead in any log line, error, event, audit row, alarm or job payload.**
- No call to a platform, no real credential, no deploy, no screen, no browser test, no feature switched on. Use what the
  repository has (builder rule 14): this brief names it; the report line `Rule 14:` says what was used or looked for.
- A choice of yours: one line `- TADIS04b: …` at the end of docs/DECISIONS.md under "## Final build, track TADI" (add the
  heading once), appended in one command. About 770 lines without tests are the aim; much more with a clean cut: report the cut,
  never drop a rule.

## Done when

- `schedules-due-limit.test.ts`: 600 due tenants in one run, the default, a wrong value
- the attack cases of this step
- these pass: `pnpm test packages/jobs/test/schedules-due-limit.test.ts tools/test/ads-leads-switch.test.ts
  packages/server/test/advertising/leads/switch.test.ts`, `pnpm test packages/jobs packages/config packages/api-contract`
- `node autobuild/steps/tadi-checks.mjs needs tads`, `node autobuild/steps/tadi-checks.mjs attacks TADIS04b`, `node
  autobuild/steps/tadi-checks.mjs scope TADIS04b` pass (each case of this step is called as `leadAttack('<id>')`, this literal
  form)
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0
- the full verify, **by the place you work in** (`git rev-parse --show-toplevel`). Below `/home/user/wt/` another step is built
  beside yours: do **not** run `pnpm verify`; leave your work uncommitted, write the line `Verify: joined run follows`, and the
  track session runs it once for the batch and puts its line in. In the main checkout: last and alone; first look that no other
  agent's tests run (`pgrep -af "[v]itest|[v]erify.mjs"`; wait until they ended), then `mkdir -p .tmp; nohup sh -c 'S=$(date
  +%s); pnpm verify; echo "exit $? after $(($(date +%s)-S)) s"' > .tmp/verify-TADIS04b.log 2>&1 &`. It takes 20 to 25 minutes,
  sometimes 32; wait in calls of under ten minutes and do not end your turn. The report gets the line `Verify: exit 0 (<seconds>
  s)` only when the log says so. A change of code after it: run it again. A red test outside this track: run it alone, write it
  into `autobuild/FINDINGS.md` (id `TADI-F<n>`), run again; a step never closes on a red run
- the report (`autobuild/reports/TADIS04b.md`) also has `Rule 14:`, `Provides:`, each at the start of a line with its text on
  that line or below it (`Provides:` = exported names with signatures), and under `Deviations:` every changed file that "Owns"
  does not name; see that `node autobuild/steps/tadi-checks.mjs report TADIS04b 'Rule 14:' 'Provides:'` finds nothing missing
  but the line `Verify:`

## Out of scope

- The schedule of the reads (TADIS11b).

## Review

Does any schedule of `main` behave differently? Two deployments in one minute, one old and one new?

By an agent that did not see the work. **This wins over your prompt and over rule 4 for reviewers: do not run `pnpm verify`.**
Run this step's commands and the three phases of `tools/verify.mjs`. When you changed code, your report names every changed file
under `Changed after the full run:`; the next step's full run covers them.
