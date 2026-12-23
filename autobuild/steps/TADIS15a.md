# TADIS15a · Procedures for the tenant

- Mark: after TADS. Requirements: Q41.1650, Q41.1607. Print them whole: `node autobuild/steps/tadi-checks.mjs req Q41.1650
  Q41.1607`

## Outcome

Whoever may read a lead can ask where it came from and what else the person wrote; an admin says which forms are theirs; nobody
else learns anything.

## Read

- autobuild/SPEC.md: Q41.1607, Q41.1612, Q41.1650
- `packages/server/src/origins/read.ts`, `packages/server/src/advertising/leads/{forms,receipts,bind-leads}.ts`
- `packages/api-contract/src/contract/advertising/core.ts`, `packages/server/src/procedures/advertising/core.ts` (the pattern,
  `tenantAdmins`), `packages/permissions/test/matrix/part-41.test.ts`
- docs/HOWTO.md: "Set `effect` on a new procedure"
- `packages/server/test/advertising/leads/attacks/foreign-ids.json`

## Owns

- `docs/ARCHITECTURE.md`
- `packages/api-contract/src/contract/advertising/leads.ts`
- `packages/api-contract/src/contract/index.ts`
- `packages/api-contract/src/schemas/advertising-leads.ts`
- `packages/api-contract/src/schemas/index.ts`
- `packages/api-contract/test/advertising-leads.test.ts`
- `packages/server/src/procedures/advertising/leads.ts`
- `packages/server/src/procedures/index.ts`
- `packages/server/src/advertising/leads/answers.ts`
- `packages/server/test/advertising/leads/procedures.test.ts`
- `packages/server/test/isolation-inputs/advertising-leads.ts`
- `packages/permissions/test/matrix/part-41-leads.test.ts`
- `packages/server/test/billing-stage/matrix.test.ts`
- `tools/contract-frozen.json`
- `docs/DECISIONS.md` (lines at its end only)

## Do not change

- `packages/server/test/advertising/leads/attacks/`: the frozen attack cases of TADIS02a are the specification. A case this step
  cannot run yet: a line `Moved case: <id> to <later step>: <why>` in the report. A case that is wrong: `STATUS: BLOCKED` with
  the reason.
- `autobuild/` but for your report and a line in `autobuild/FINDINGS.md`; `docs/design/`, `docs/plan/`; `packages/ads*`,
  `advertising/transport/`, `inbox/`, `packages/records/`, `connectors/`, `templates/crm/objects/`, `tools/checks/`; an applied
  migration of another track.

## Interfaces: what it gives and what is settled

- The oracle of the matrix first, from the spec, not from the contract.
- `packages/api-contract/test/contract.test.ts` compares the contract with the table of docs/ARCHITECTURE.md section 10: one
  row, group `advertising.leads` with its feature key, the three procedures; the grant stands at `forms` and `setForm`, not in
  the note of the group, because `origin` has none.
- `advertising.leads.origin` (feature `advertising.leads`, scope tenant, read, no API key, **no grant**): `{ typeId, recordId }`
  → `{ origin: OriginView | null, answers: { question, answer }[] }`. The right is the right to read the record, checked by
  `originOf` with the caller's own store; no right, no record and a record of another tenant give the same `NOT_FOUND`.
- `answers.ts`: from `left_box`, **only** when the present binding is of this record's type and the caller may see **every**
  bound field of that record, the optional ones too (a second message can stand there because the field was filled); in every
  other case, a stale or changed binding too, the list is empty and nothing says why. The box is opened with
  `openLead(tenantId, receiptId, box)`, which gives `{ fields: { name, value }[], cut }`: answer each `name` and `value` as
  question and answer. `fields` can be empty while `cut` is true; the declared answer has no member for `cut`, the list is
  then empty.
- `advertising.leads.forms` (read) and `.setForm` (`{ formId, reading }` → `{ ok }`, change): grant `config.edit.workflows` as
  the module's others; `setForm` also asks for an admin at the moment of the call (`tenantAdmins`). `forms` gives id, name,
  platform, `reading`, whether it is ours, how many leads were not taken. Another tenant's form: `NOT_FOUND`.
- A frozen list that must grow: docs/HOWTO.md "How to change a frozen contract", the clause and reason in docs/DECISIONS.md,
  `pnpm contract:record`.

## Rules that bind this step

- It needs TADS in `main` and `main` merged here. **This brief was written before that**: read docs/DECISIONS.md, "TADI: names
  that differ from the specs", first; TADIS01 corrects names in these briefs, and the merged code wins over both. A behaviour
  that is missing: `STATUS: BLOCKED` with the exact text, never a stand-in. `now` comes from `adsNow()` only.
- Tenant data through `getTenantDb`, writes through `commitChange` (it wants an audit row and at least one event: ids, codes and
  counts only), records through the record store, ids from `newId()`. An id from outside is looked up in this tenant's rows;
  another tenant's reads as not found. **No value of a lead in any log line, error, event, audit row, alarm or job payload.**
- No call to a platform, no real credential, no deploy, no screen, no browser test, no feature switched on. Use what the
  repository has (builder rule 14): this brief names it; the report line `Rule 14:` says what was used or looked for.
- A choice of yours: one line `- TADIS15a: …` at the end of docs/DECISIONS.md under "## Final build, track TADI" (add the
  heading once), appended in one command. About 770 lines without tests are the aim; much more with a clean cut: report the cut,
  never drop a rule.

## Done when

- `procedures.test.ts`: the same answer for no right, no record, another tenant; answers for a person who sees all bound fields,
  all but `email`, all but `message`; no click id or lead id in any answer
- matrix rows for each procedure without the grant, as a member who is no admin, for each billing stage; the attack cases of
  this step
- these pass: `pnpm test packages/server/test/advertising/leads/procedures.test.ts
  packages/permissions/test/matrix/part-41-leads.test.ts`, `pnpm test packages/api-contract`, `pnpm kpi:k1 --gate`, `pnpm kpi:k2
  --gate`
- `node autobuild/steps/tadi-checks.mjs needs tads`, `node autobuild/steps/tadi-checks.mjs attacks TADIS15a`, `node
  autobuild/steps/tadi-checks.mjs scope TADIS15a` pass (each case of this step is called as `leadAttack('<id>')`, this literal
  form)
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0
- the full verify, **by the place you work in** (`git rev-parse --show-toplevel`). Below `/home/user/wt/` another step is built
  beside yours: do **not** run `pnpm verify`; leave your work uncommitted, write the line `Verify: joined run follows`, and the
  track session runs it once for the batch and puts its line in. In the main checkout: last and alone; first look that no other
  agent's tests run (`pgrep -af "[v]itest|[v]erify.mjs"`; wait until they ended), then `mkdir -p .tmp; nohup sh -c 'S=$(date
  +%s); pnpm verify; echo "exit $? after $(($(date +%s)-S)) s"' > .tmp/verify-TADIS15a.log 2>&1 &`. It takes 20 to 25 minutes,
  sometimes 32; wait in calls of under ten minutes and do not end your turn. The report gets the line `Verify: exit 0 (<seconds>
  s)` only when the log says so. A change of code after it: run it again. A red test outside this track: run it alone, write it
  into `autobuild/FINDINGS.md` (id `TADI-F<n>`), run again; a step never closes on a red run
- the report (`autobuild/reports/TADIS15a.md`) also has `Rule 14:`, `Provides:`, each at the start of a line with its text on
  that line or below it (`Provides:` = exported names with signatures), and under `Deviations:` every changed file that "Owns"
  does not name; see that `node autobuild/steps/tadi-checks.mjs report TADIS15a 'Rule 14:' 'Provides:'` finds nothing missing
  but the line `Verify:`

## Out of scope

- The staff side (TADIS15b). Screens: a line each in the report for `autobuild/UI_DEFERRED.md`.

## Review

Permissions: try to read an answer through a role that sees the record but not one field. The Fable review of TADIS15b reads
these files again.

By an agent that did not see the work. **This wins over your prompt and over rule 4 for reviewers: do not run `pnpm verify`.**
Run this step's commands and the three phases of `tools/verify.mjs`. When you changed code, your report names every changed file
under `Changed after the full run:`; the next step's full run covers them.
