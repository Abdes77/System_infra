# TADIS15b · Procedures for staff

- Mark: after TADS. Requirements: Q41.1651, Q41.1650, Q41.1607. Print them whole: `node autobuild/steps/tadi-checks.mjs req
  Q41.1651 Q41.1650 Q41.1607`

## Outcome

Staff see why leads wait and can set them going, bind type and role, confirm forms and take back a Page, and never see a
person's name, address or answer.

## Read

- autobuild/SPEC.md: Q41.1610, Q41.1613 (last paragraph), Q41.1651
- TADS's staff procedures: `packages/api-contract-admin/src/advertising/`, `packages/server-admin/src/procedures/advertising/`,
  `procedures/index.ts`, `src/audit.ts` and their tests
- `packages/server/src/advertising/leads/{bind-leads,forms,give-up-page,scopes,write}.ts`

## Owns

- `packages/api-contract-admin/src/advertising/leads.ts`
- `packages/api-contract-admin/src/contract.ts`
- `packages/api-contract-admin/src/index.ts`
- `packages/api-contract-admin/test/*.ts`
- `packages/server-admin/src/procedures/advertising/*.ts`
- `packages/server-admin/src/procedures/index.ts`
- `packages/server-admin/src/audit.ts`
- `packages/server-admin/test/overrides/no-record-data.test.ts`
- `packages/server-admin/test/advertising/leads.test.ts`
- `packages/server-admin/test/coverage.test.ts`
- `packages/server-admin/test/staff-roles/*.ts`
- `packages/server-admin/test/gate/*.ts`
- `tools/contract-frozen.json`
- `packages/server/src/index.ts`
- `packages/server/src/advertising/leads/staff.ts`
- `docs/DECISIONS.md` (lines at its end only)

## Do not change

- `packages/server/test/advertising/leads/attacks/`: the frozen attack cases of TADIS02a are the specification. A case this step
  cannot run yet: a line `Moved case: <id> to <later step>: <why>` in the report. A case that is wrong: `STATUS: BLOCKED` with
  the reason.
- `autobuild/` but for your report and a line in `autobuild/FINDINGS.md`; `docs/design/`, `docs/plan/`; `packages/ads*`,
  `advertising/transport/`, `inbox/`, `packages/records/`, `connectors/`, `templates/crm/objects/`, `tools/checks/`; an applied
  migration of another track.

## Interfaces: what it gives and what is settled

- Router `admin.advertising.leads` with the six procedures and the permissions of the table of Q41.1651 (`advertising.read` for
  `list` and `forms`, `advertising.manage` for the rest). Each looks up every id **under the named tenant**, writes rows and
  queues a job, never waits for a platform, and leaves the tenant's and the staff audit row.
- `leads.list`: id, platform, account, form name, times, state, reason, attempts, campaign and ad names. **No field, name,
  address, answer or record label**, also not in an error or an audit row. `leads.forms` also: marker, fields to make by hand,
  last and next read, bell seen, leads not taken.
- `leads.retry`: at most 200, `waiting` → `new` only. It sets `updated_at` to `adsNow()`, like whoever moves a receipt.
  `leads.setBinding`: `storeBinding` (`name`, `email` and `phone` required, as in TADIS07b), or without `typeId` the rule
  again; `role_too_wide`, `role_cannot_create`; when it is set `goOn` queues the waiting receipts **at once**, and the scopes
  are seeded. `leads.setForm` with who and when. `leads.releaseScope { tenantId, platform, scopeId, reason }`: a Page:
  `giveUpPage`; an account: `lost_access` and its routes back with `p_lost`.
- The functions of `@erp/server` stand in `staff.ts`; no staff code outside the four staff packages. Also: the handlers mounted
  in `procedures/index.ts` (else `501`); `list` and `forms` in `READ_ONLY_PROCEDURES` of `src/audit.ts`; an input for each of
  the six in `test/overrides/no-record-data.test.ts`, which wants every staff procedure and searches its answers for record
  data.

## Rules that bind this step

- It needs TADS in `main` and `main` merged here. **This brief was written before that**: read docs/DECISIONS.md, "TADI: names
  that differ from the specs", first; TADIS01 corrects names in these briefs, and the merged code wins over both. A behaviour
  that is missing: `STATUS: BLOCKED` with the exact text, never a stand-in. `now` comes from `adsNow()` only.
- Tenant data through `getTenantDb`, writes through `commitChange` (it wants an audit row and at least one event: ids, codes and
  counts only), records through the record store, ids from `newId()`. An id from outside is looked up in this tenant's rows;
  another tenant's reads as not found. **No value of a lead in any log line, error, event, audit row, alarm or job payload.**
- No call to a platform, no real credential, no deploy, no screen, no browser test, no feature switched on. Use what the
  repository has (builder rule 14): this brief names it; the report line `Rule 14:` says what was used or looked for.
- A choice of yours: one line `- TADIS15b: …` at the end of docs/DECISIONS.md under "## Final build, track TADI" (add the
  heading once), appended in one command. About 770 lines without tests are the aim; much more with a clean cut: report the cut,
  never drop a rule.

## Asked by the staff screens (TADU5, chain session, 25 December 2026)

- **What staff may choose from for a binding**: a read `leads.bindingChoices` beside `leads.setBinding`, right `advertising.manage`:
  the customer's record types, fields, options and roles, ids and labels only, bounded, no record and no value. Without it a member
  of staff would need `config.edit`, the right to change the whole configuration.
- **Names of staff** where a form says who confirmed it: the name beside the id, null when that person is gone.
- `leads.list` and `leads.forms` answer what the pages of TADU5 (Q41.2803, Q41.2804, pull request 224) show; compare field by field.

## Done when

- `leads.test.ts`: each procedure, each refusal, a form, receipt, type and role of another tenant than the one named; the matrix
  rows without the permission and with `read` only
- a search of every answer and audit row for a value of a lead finds none; the attack cases of this step
- these pass: `pnpm test packages/server-admin/test/advertising/leads.test.ts`, `pnpm test packages/server-admin
  packages/api-contract-admin`, `pnpm kpi:k2 --gate`
- `node autobuild/steps/tadi-checks.mjs needs tads`, `node autobuild/steps/tadi-checks.mjs attacks TADIS15b`, `node
  autobuild/steps/tadi-checks.mjs scope TADIS15b` pass (each case of this step is called as `leadAttack('<id>')`, this literal
  form)
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0
- **last and alone**, the full verify: first look that no other agent's tests run (`pgrep -af "[v]itest|[v]erify.mjs"`; wait
  until they ended), then `mkdir -p .tmp; nohup sh -c 'S=$(date +%s); pnpm verify; echo "exit $? after $(($(date +%s)-S)) s"' >
  .tmp/verify-TADIS15b.log 2>&1 &`. It takes 20 to 25 minutes, sometimes 32; wait in calls of under ten minutes and do not end
  your turn. The report gets the line `Verify: exit 0 (<seconds> s)` only when the log says so. A change of code after it: run
  it again. A red test outside this track: run it alone, write it into `autobuild/FINDINGS.md` (id `TADI-F<n>`), run again; a
  step never closes on a red run
- the report (`autobuild/reports/TADIS15b.md`) also has `Rule 14:`, `Provides:`, each at the start of a line with its text on
  that line or below it (`Provides:` = exported names with signatures), and under `Deviations:` every changed file that "Owns"
  does not name; see that `node autobuild/steps/tadi-checks.mjs report TADIS15b 'Rule 14:' 'Provides:'` finds nothing missing
  but the line `Verify:`

## Out of scope

- Lists over all tenants (TADO). Screens.

## Review

**Who may read or change what.** You get this brief, the diff and the attack cases, not the builder's report. Read the files
under "Files of this review" and the matrix of TADIS15a too.
**Can a tenant's admin or a member of staff make another company's form readable, or name a form of a tenant that was not
given?** Can a member learn where a record came from, or an answer, that the record store would not show? Can staff with
`advertising.read` change something, or anybody see a person's data through a list, a count, an error or a time? Can
`releaseScope` or `setForm` reach a tenant that was not named? Compare with Q41.1607, Q41.1650 and Q41.1651 and name faults of
the text too.

**Files of this review** (`since-review` compares them with what this review saw):

- `packages/server/src/advertising/leads/staff.ts`
- `packages/server-admin/src/procedures/advertising/*.ts`
- `packages/server-admin/src/audit.ts`
- `packages/server/src/procedures/advertising/leads.ts`
- `packages/server/src/advertising/leads/answers.ts`
- `packages/server/src/advertising/leads/forms.ts`
- `packages/server/src/advertising/leads/bind-leads.ts`
- `packages/server/src/advertising/leads/give-up-page.ts`
- `packages/server/src/origins/read.ts`
- `packages/server/src/origins/store.ts`
- `packages/server/src/origins/record.ts`
- `packages/server/src/origins/unknown-ads.ts`

This step is on the Fable list of autobuild/PLAN_NOTES.md. The review report has the line `Reviewed on: <fable or opus>`, the
model you really run on. Not Fable: you also add one line at the end of autobuild/FABLE_OWED.md, `| TADI | TADIS15b | second
look at procedures for staff (independent review done on Opus at high) | git log --oneline --grep '^TADIS15b'; the files named
in its brief |`.

By an agent that did not see the work. **This wins over your prompt and over rule 4 for reviewers: do not run `pnpm verify`.**
Run this step's commands and the three phases of `tools/verify.mjs`. When you changed code, your report names every changed file
under `Changed after the full run:`; the next step's full run covers them.
