# TADIS02c · The simulated platform gives leads

- Mark: after TADS. Requirements: Q41.1660. Print them whole: `node autobuild/steps/tadi-checks.mjs req Q41.1660`

## Outcome

Tests can run against platforms that hand out leads with all the differences and faults of Meta, Google, LinkedIn and TikTok,
and that know the truth.

## Read

- autobuild/SPEC.md: "What the wires give", Q41.1601, Q41.1624, Q41.1632, Q41.1660
- `packages/server/test/advertising/sim/*.ts` of TADS (whole: `wire.ts`, `platform.ts`, `world.ts`)
- `packages/server/test/advertising/leads/fixtures/*`
- the lead operations of the wires that are in `main`: `packages/ads-wire-*/src/leads.ts`, `notes.ts`

## Owns

- `packages/server/test/advertising/sim/leads.ts`
- `packages/server/test/advertising/leads/sim-leads.test.ts`
- `docs/DECISIONS.md` (lines at its end only)

## Do not change

- `packages/server/test/advertising/leads/attacks/`: the frozen attack cases of TADIS02a are the specification. A case this step
  cannot run yet: a line `Moved case: <id> to <later step>: <why>` in the report. A case that is wrong: `STATUS: BLOCKED` with
  the reason.
- `autobuild/` but for your report and a line in `autobuild/FINDINGS.md`; `docs/design/`, `docs/plan/`; `packages/ads*`,
  `advertising/transport/`, `inbox/`, `packages/records/`, `connectors/`, `templates/crm/objects/`, `tools/checks/`; an applied
  migration of another track.

## Interfaces: what it gives and what is settled

- Adds `listLeadForms`, `createLeadForm`, `subscribeLeads`, `listLeads` and `leadHook` to TADS's simulated wires; requests go
  through the real door with the fake of TADH. No file of a real wire is imported.
- Switchable, each with a test: LinkedIn's id used twice, no names of fields, paging by offset while new leads come in; Google's
  whole days, opaque campaign ids that change with the budget, an empty first page; TikTok's stages, the same cursor back, a
  file that dies; Meta form by form with the Page's token, a late lead in the list, a Page refused while the sign-in works; an
  unreadable lead on any page; the clock of the platform 5 seconds ahead; a slow answer (so that a route or a proof can change
  between request and answer).
- Bells: lost, repeated, early, late, out of order, with a wrong signature, for a Page of somebody else.
- Sign-ins: `listIdentities` per connection, so that a tenant can have several, one of which loses a Page, or whose list breaks
  off.
- The truth, for tests only: every submission with its instant, its Page or account and **who really held it at that instant**,
  ids by our own numbering, so that a run can be compared with it.

## Rules that bind this step

- It needs TADS in `main` and `main` merged here. **This brief was written before that**: read docs/DECISIONS.md, "TADI: names
  that differ from the specs", first; TADIS01 corrects names in these briefs, and the merged code wins over both. A behaviour
  that is missing: `STATUS: BLOCKED` with the exact text, never a stand-in. `now` comes from `adsNow()` only.
- Tenant data through `getTenantDb`, writes through `commitChange` (it wants an audit row and at least one event: ids, codes and
  counts only), records through the record store, ids from `newId()`. An id from outside is looked up in this tenant's rows;
  another tenant's reads as not found. **No value of a lead in any log line, error, event, audit row, alarm or job payload.**
- No call to a platform, no real credential, no deploy, no screen, no browser test, no feature switched on. Use what the
  repository has (builder rule 14): this brief names it; the report line `Rule 14:` says what was used or looked for.
- A choice of yours: one line `- TADIS02c: …` at the end of docs/DECISIONS.md under "## Final build, track TADI" (add the
  heading once), appended in one command. About 770 lines without tests are the aim; much more with a clean cut: report the cut,
  never drop a rule.

## Done when

- each switch has a test that shows the fault it makes
- these pass: `pnpm test packages/server/test/advertising/leads/sim-leads.test.ts`
- `node autobuild/steps/tadi-checks.mjs needs tads`, `node autobuild/steps/tadi-checks.mjs scope TADIS02c` pass
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0
- the full verify, **by the place you work in** (`git rev-parse --show-toplevel`). Below `/home/user/wt/` another step is built
  beside yours: do **not** run `pnpm verify`; leave your work uncommitted, write the line `Verify: joined run follows`, and the
  track session runs it once for the batch and puts its line in. In the main checkout: last and alone; first look that no other
  agent's tests run (`pgrep -af "[v]itest|[v]erify.mjs"`; wait until they ended), then `mkdir -p .tmp; nohup sh -c 'S=$(date
  +%s); pnpm verify; echo "exit $? after $(($(date +%s)-S)) s"' > .tmp/verify-TADIS02c.log 2>&1 &`. It takes 20 to 25 minutes,
  sometimes 32; wait in calls of under ten minutes and do not end your turn. The report gets the line `Verify: exit 0 (<seconds>
  s)` only when the log says so. A change of code after it: run it again. A red test outside this track: run it alone, write it
  into `autobuild/FINDINGS.md` (id `TADI-F<n>`), run again; a step never closes on a red run
- the report (`autobuild/reports/TADIS02c.md`) also has `Rule 14:`, `Provides:`, each at the start of a line with its text on
  that line or below it (`Provides:` = exported names with signatures), and under `Deviations:` every changed file that "Owns"
  does not name; see that `node autobuild/steps/tadi-checks.mjs report TADIS02c 'Rule 14:' 'Provides:'` finds nothing missing
  but the line `Verify:`

## Out of scope

- The runs of KAD4, KAD10, KAD18 (TADIS17a, TADIS17b). Product code.

## Review

Compare each switch with `WIRE_NOTES` of the merged wires and Q41.1601. What real behaviour is missing?

By an agent that did not see the work. **This wins over your prompt and over rule 4 for reviewers: do not run `pnpm verify`.**
Run this step's commands and the three phases of `tools/verify.mjs`. When you changed code, your report names every changed file
under `Changed after the full run:`; the next step's full run covers them.
