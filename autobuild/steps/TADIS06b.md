# TADIS06b · Leads of Google and TikTok

- Mark: after TADG and TADT. Requirements: Q41.1626, Q41.1660. Print them whole: `node autobuild/steps/tadi-checks.mjs req
  Q41.1626 Q41.1660`

## Outcome

The mapping is proven with leads as the merged wires of Google and TikTok hand them over, and the fixtures of all four are held
against the wires' own.

## Read

- autobuild/SPEC.md: Q41.1601, Q41.1626
- `packages/server/test/advertising/leads/fixtures/meta.json` (the exemplar), `read.ts`, `fixtures.test.ts`
- `packages/ads-wire-google/test/fixtures/listLeads/`, `packages/ads-wire-tiktok/test/fixtures/listLeads/`, both `src/leads.ts`
  and what `WIRE_NOTES` says of `listLeads`

## Owns

- `packages/server/test/advertising/leads/fixtures/google.json`
- `packages/server/test/advertising/leads/fixtures/tiktok.json`
- `packages/server/test/advertising/leads/fixtures/wires.test.ts`
- `packages/server/src/advertising/leads/field-names.json`
- `packages/server/src/advertising/leads/rules.ts`
- `packages/server/test/advertising/leads/map-fields.test.ts`
- `docs/DECISIONS.md` (lines at its end only)

## Do not change

- `packages/server/test/advertising/leads/attacks/`: the frozen attack cases of TADIS02a are the specification. A case this step
  cannot run yet: a line `Moved case: <id> to <later step>: <why>` in the report. A case that is wrong: `STATUS: BLOCKED` with
  the reason.
- `packages/server/test/advertising/leads/fixtures/meta.json`: frozen, the specification of this step.
- `packages/server/test/advertising/leads/fixtures/linkedin.json`: frozen, the specification of this step.
- `autobuild/` but for your report and a line in `autobuild/FINDINGS.md`; `docs/design/`, `docs/plan/`; `packages/ads*`,
  `advertising/transport/`, `inbox/`, `packages/records/`, `connectors/`, `templates/crm/objects/`, `tools/checks/`; an applied
  migration of another track.

## Interfaces: what it gives and what is settled

- At least 12 cases each in the form of the exemplar, with source, page and date: Google's names in lower case (`full_name`,
  `phone_number`, `work_email`), a question of its own, a click id, no ad group and no ad; TikTok's column headers as they stand
  (`Name`, `Phone number`, `Email`), Spanish ones, a free question.
- `wires.test.ts` reads the answer fixtures of every `packages/ads-wire-*` in the checkout **as files** (no import: the server
  may not depend on a wire here) and checks that each lead in them maps without an error and loses no value.
- Correct `LEAD_RULES` where `WIRE_NOTES` of the two say otherwise, with a DECISIONS line. The table has the member
  `clickIdName` too, and `rules.test.ts` holds the expected value of every member: correct both together. New words only in
  the JSON file.

## Rules that bind this step

- It needs both wires in `main` and `main` merged here; it needs nothing of TADS and may be built earlier when they are there.
- Tenant data through `getTenantDb`, writes through `commitChange` (it wants an audit row and at least one event: ids, codes and
  counts only), records through the record store, ids from `newId()`. An id from outside is looked up in this tenant's rows;
  another tenant's reads as not found. **No value of a lead in any log line, error, event, audit row, alarm or job payload.**
- No call to a platform, no real credential, no deploy, no screen, no browser test, no feature switched on. Use what the
  repository has (builder rule 14): this brief names it; the report line `Rule 14:` says what was used or looked for.
- A choice of yours: one line `- TADIS06b: …` at the end of docs/DECISIONS.md under "## Final build, track TADI" (add the
  heading once), appended in one command. About 770 lines without tests are the aim; much more with a clean cut: report the cut,
  never drop a rule.

## Done when

- every fixture gives its `expect`; the leads of all merged wires map with nothing lost
- these pass: `pnpm test packages/server/test/advertising/leads/fixtures/fixtures.test.ts
  packages/server/test/advertising/leads/map-fields.test.ts packages/server/test/advertising/leads/fixtures/wires.test.ts`
- `node autobuild/steps/tadi-checks.mjs needs tadg tadt`, `node autobuild/steps/tadi-checks.mjs scope TADIS06b` pass
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0
- the full verify, **by the place you work in** (`git rev-parse --show-toplevel`). Below `/home/user/wt/` another step is built
  beside yours: do **not** run `pnpm verify`; leave your work uncommitted, write the line `Verify: joined run follows`, and the
  track session runs it once for the batch and puts its line in. In the main checkout: last and alone; first look that no other
  agent's tests run (`pgrep -af "[v]itest|[v]erify.mjs"`; wait until they ended), then `mkdir -p .tmp; nohup sh -c 'S=$(date
  +%s); pnpm verify; echo "exit $? after $(($(date +%s)-S)) s"' > .tmp/verify-TADIS06b.log 2>&1 &`. It takes 20 to 25 minutes,
  sometimes 32; wait in calls of under ten minutes and do not end your turn. The report gets the line `Verify: exit 0 (<seconds>
  s)` only when the log says so. A change of code after it: run it again. A red test outside this track: run it alone, write it
  into `autobuild/FINDINGS.md` (id `TADI-F<n>`), run again; a step never closes on a red run
- the report (`autobuild/reports/TADIS06b.md`) also has `Rule 14:`, `Provides:`, `Sources:`, each at the start of a line with
  its text on that line or below it (`Provides:` = exported names with signatures), and under `Deviations:` every changed file
  that "Owns" does not name; see that `node autobuild/steps/tadi-checks.mjs report TADIS06b 'Rule 14:' 'Provides:' 'Sources:'`
  finds nothing missing but the line `Verify:`

## Out of scope

- The simulated platform (TADIS02c).

## Review

Compare the two rows of `LEAD_RULES` with the merged wires, cell by cell.

By an agent that did not see the work. **This wins over your prompt and over rule 4 for reviewers: do not run `pnpm verify`.**
Run this step's commands and the three phases of `tools/verify.mjs`. When you changed code, your report names every changed file
under `Changed after the full run:`; the next step's full run covers them.
