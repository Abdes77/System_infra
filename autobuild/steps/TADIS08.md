# TADIS08 · Lead forms from a plan

- Mark: after TADS. Requirements: Q41.1611. Print them whole: `node autobuild/steps/tadi-checks.mjs req Q41.1611`

## Outcome

A plan that asks for a lead form gets exactly one, ours by its marker, with a sealed address for notifications where the
platform takes one; where forms are made by hand the change waits until the form is found.

## Read

- autobuild/SPEC.md: Q41.1601 (last row), Q41.1611, Q41.1631
- `packages/server/src/advertising/core/{steps,apply,send}.ts`, `binding.ts`, `changes/{journal,claim,read-back,record}.ts`, and
  the file that builds `ApplyFacts`
- `objectMarker` in `packages/ads/src/change.ts`; `PlanLeadForm` in `model.ts`
- `packages/server/src/connectors/secret-box.ts`

## Owns

- `packages/server/src/advertising/leads/form-steps.ts`
- `packages/server/src/advertising/leads/link-form.ts`
- `packages/server/test/advertising/leads/link-form.test.ts`
- `packages/server/src/advertising/binding.ts`
- `packages/server/src/advertising/core/steps.ts`
- `packages/server/src/advertising/core/send.ts`
- `packages/server/src/advertising/core/apply.ts`
- `packages/server/src/advertising/changes/*.ts`
- `packages/server/test/advertising/leads/form-steps.test.ts`
- `packages/server/test/advertising/leads/form-by-hand.test.ts`
- `docs/DECISIONS.md` (lines at its end only)

## Do not change

- `packages/server/test/advertising/leads/attacks/`: the frozen attack cases of TADIS02a are the specification. A case this step
  cannot run yet: a line `Moved case: <id> to <later step>: <why>` in the report. A case that is wrong: `STATUS: BLOCKED` with
  the reason.
- `autobuild/` but for your report and a line in `autobuild/FINDINGS.md`; `docs/design/`, `docs/plan/`; `packages/ads*`,
  `advertising/transport/`, `inbox/`, `packages/records/`, `connectors/`, `templates/crm/objects/`, `tools/checks/`; an applied
  migration of another track.

## Interfaces: what it gives and what is settled

- All five points of Q41.1611. The logic stands in `form-steps.ts`; each file of TADS gets one call or one branch by action kind
  (agreed with the chain session). Nothing that can raise spending changes: `KAD2`'s histories and every present test of TADS
  pass unchanged.
- Before sending, one transaction makes the row of `ads_lead_forms` with marker, `plan_key`, `ours`; for Google also a random
  route key of 32 bytes and a random form key, sealed in `hook_box` with owner `ads_lead_form:<row id>`, only the SHA-256 of the
  route key in `hook_hash` and as the route `hook`. A repeat finds the row by its marker and uses the same keys.
- Name: `<business name> [<marker>]`, cut before the marker. `message` is left out for Google and noted. `notify.url` is
  `<public address>/api/advertising/hooks/google/<route key>`; no log line or stored step holds that address.
- A lost answer: `read-back.ts` reads `listLeadForms`, all pages, for a name that ends with `[<marker>]`, by the rules of TADS
  Q41.1154 (two complete reads before "not done"); two with one marker: the lower id, alarm `created_twice`.
- **One form, one row.** `link-form.ts`: `linkForm(tx, { rowId, externalId, name, now })` puts the platform's id on the row with
  our marker. When a row with that id is there already (a lead or a discovery was faster), it is merged into ours: `not_taken`,
  `belled_at`, `seen_at` kept, the other row deleted, `reading` true, and `rereadFromHold`. The read-back, the applied change
  and the discovery (TADIS09b) all use it; the unique index on the id never meets two rows. **Only within the scope and account
  of our row, and never a row that has another id already**: a second form with our marker, copied by whoever saw its name, is
  not linked (alarm `created_twice`).
- A platform without `createLeadForm`: `waiting`, reason `form`, **before** anything is sent. **The row with marker, `plan_key`
  and `ours` is written in the same transaction that sets the change waiting**: without it the tenant's own form could never be
  known as its own (the spec writes the row only before sending). The claim asks for a row that has an id, not for the row
  alone; `cancelled` after 14 days, alarm `leads_unbound` with the code `form_by_hand`. With `advertising.leads` off: `failed`,
  `leads_off`.

## Rules that bind this step

- It needs TADS in `main` and `main` merged here. **This brief was written before that**: read docs/DECISIONS.md, "TADI: names
  that differ from the specs", first; TADIS01 corrects names in these briefs, and the merged code wins over both. A behaviour
  that is missing: `STATUS: BLOCKED` with the exact text, never a stand-in. `now` comes from `adsNow()` only.
- Tenant data through `getTenantDb`, writes through `commitChange` (it wants an audit row and at least one event: ids, codes and
  counts only), records through the record store, ids from `newId()`. An id from outside is looked up in this tenant's rows;
  another tenant's reads as not found. **No value of a lead in any log line, error, event, audit row, alarm or job payload.**
- No call to a platform, no real credential, no deploy, no screen, no browser test, no feature switched on. Use what the
  repository has (builder rule 14): this brief names it; the report line `Rule 14:` says what was used or looked for.
- A choice of yours: one line `- TADIS08: …` at the end of docs/DECISIONS.md under "## Final build, track TADI" (add the heading
  once), appended in one command. About 770 lines without tests are the aim; much more with a clean cut: report the cut, never
  drop a rule.

## Done when

- `form-steps.test.ts` on the simulated platforms: each kind; a lost answer that was applied, and one that was not; a repeat
  after a kill at each point makes one form and one pair of keys
- `form-by-hand.test.ts`: waiting with its row, found, read without a person, 14 days
- `link-form.test.ts`: a lead of the form arrives between the lost answer and the read-back; discovery and read-back at once
- `pnpm test packages/server/test/advertising` passes without a changed test of TADS
- these pass: `pnpm test packages/server/test/advertising/leads/form-steps.test.ts
  packages/server/test/advertising/leads/form-by-hand.test.ts packages/server/test/advertising/leads/link-form.test.ts`, `pnpm
  test packages/server/test/advertising`
- `node autobuild/steps/tadi-checks.mjs needs tads`, `node autobuild/steps/tadi-checks.mjs attacks TADIS08`, `node
  autobuild/steps/tadi-checks.mjs scope TADIS08` pass (each case of this step is called as `leadAttack('<id>')`, this literal
  form)
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0
- the full verify, **by the place you work in** (`git rev-parse --show-toplevel`). Below `/home/user/wt/` another step is built
  beside yours: do **not** run `pnpm verify`; leave your work uncommitted, write the line `Verify: joined run follows`, and the
  track session runs it once for the batch and puts its line in. In the main checkout: last and alone; first look that no other
  agent's tests run (`pgrep -af "[v]itest|[v]erify.mjs"`; wait until they ended), then `mkdir -p .tmp; nohup sh -c 'S=$(date
  +%s); pnpm verify; echo "exit $? after $(($(date +%s)-S)) s"' > .tmp/verify-TADIS08.log 2>&1 &`. It takes 20 to 25 minutes,
  sometimes 32; wait in calls of under ten minutes and do not end your turn. The report gets the line `Verify: exit 0 (<seconds>
  s)` only when the log says so. A change of code after it: run it again. A red test outside this track: run it alone, write it
  into `autobuild/FINDINGS.md` (id `TADI-F<n>`), run again; a step never closes on a red run
- the report (`autobuild/reports/TADIS08.md`) also has `Rule 14:`, `Provides:`, each at the start of a line with its text on
  that line or below it (`Provides:` = exported names with signatures), and under `Deviations:` every changed file that "Owns"
  does not name; see that `node autobuild/steps/tadi-checks.mjs report TADIS08 'Rule 14:' 'Provides:'` finds nothing missing but
  the line `Verify:`

## Out of scope

- Finding forms, which are read (TADIS09b). The route that rings (TADIS13a).

## Review

**Which changes are sent, once, and with every check** (code that also moves money). Read the diff in TADS's files
(`binding.ts`, `core/{steps,send,apply}.ts`, `changes/*.ts`) and `form-steps.ts`, not the rest of the track. **Can any other
kind of change be sent twice, skipped, or sent without its check?** Can the new waiting reason be left by a raise? Search for
the route key and the form key in stored steps, logs and errors.

**Files of this review** (`since-review` compares them with what this review saw):

- `packages/server/src/advertising/leads/form-steps.ts`
- `packages/server/src/advertising/leads/link-form.ts`
- `packages/server/src/advertising/binding.ts`
- `packages/server/src/advertising/core/steps.ts`
- `packages/server/src/advertising/core/send.ts`
- `packages/server/src/advertising/core/apply.ts`
- `packages/server/src/advertising/changes/*.ts`

This step is on the Fable list of autobuild/PLAN_NOTES.md. The review report has the line `Reviewed on: <fable or opus>`, the
model you really run on. Not Fable: you also add one line at the end of autobuild/FABLE_OWED.md, `| TADI | TADIS08 | second look
at lead forms from a plan (independent review done on Opus at high) | git log --oneline --grep '^TADIS08'; the files named in
its brief |`.

By an agent that did not see the work. **This wins over your prompt and over rule 4 for reviewers: do not run `pnpm verify`.**
Run this step's commands and the three phases of `tools/verify.mjs`. When you changed code, your report names every changed file
under `Changed after the full run:`; the next step's full run covers them.
