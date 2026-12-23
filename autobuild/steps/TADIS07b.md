# TADIS07b · Record type and role: stored and checked

- Mark: after TADS. Requirements: Q41.1610. Print them whole: `node autobuild/steps/tadi-checks.mjs req Q41.1610`

## Outcome

A tenant whose advertising starts has its record type and lead role stored; one where the rule finds none gets a named alarm
instead of a guess.

## Read

- autobuild/SPEC.md: Q41.1610
- `packages/server/src/advertising/leads/binding.ts`, `packages/server/test/advertising/leads/{binding.test,support}.ts`
- `packages/server/src/binding/by-keys.ts`: `readByKeys`, `parseStored`, and `bindByKeys` to see what it writes
- `packages/server/src/advertising/core/alarm.ts`, and where TADS takes `advertising.started`
- `packages/server/test/advertising/leads/attacks/role.json`

## Owns

- `packages/server/src/advertising/leads/bind-leads.ts`
- `packages/server/src/advertising/leads/alarms.ts`
- `packages/server/test/advertising/leads/bind-leads.test.ts`
- `docs/DECISIONS.md` (lines at its end only)

## Do not change

- `packages/server/test/advertising/leads/attacks/`: the frozen attack cases of TADIS02a are the specification. A case this step
  cannot run yet: a line `Moved case: <id> to <later step>: <why>` in the report. A case that is wrong: `STATUS: BLOCKED` with
  the reason.
- `autobuild/` but for your report and a line in `autobuild/FINDINGS.md`; `docs/design/`, `docs/plan/`; `packages/ads*`,
  `advertising/transport/`, `inbox/`, `packages/records/`, `connectors/`, `templates/crm/objects/`, `tools/checks/`; an applied
  migration of another track.

## Interfaces: what it gives and what is settled

- **`bindByKeys` is not called** (the spec names it): it opens its own change, stores `bindings` alone and always resolves by
  key, so it can take neither the role nor the field ids staff name. `resolveLeadBinding` or the checked input, then **one
  `commitChange` of our own** (action `advertising.leads.bind`, object kind `ads_settings`) that writes `bindings`,
  `run_role_id`, `version + 1`, `updated_by` of `tenant.ads_settings`. The form of `bindings` stays that of `by-keys.ts`, so
  that `readByKeys` reads it. The column is this track's alone.
- `bindLeads(db, actor, now)`: resolves, chooses the role, stores both. `storeBinding(db, actor, { typeId, fields, roleId, now
  })` for staff: `fields` names the field id for each key, `name`, `email` and `phone` required, because `LEAD_SPEC` requires
  them and `readByKeys` calls a binding without them stale, each checked for its type as `by-keys.ts` does; the binding is
  checked before the role, since `leadRoleFits` does not notice a missing field; type and role live in the published
  configuration; codes `role_too_wide`, `role_cannot_create`. Both write binding and `run_role_id` in one transaction.
- `readLeadTarget(db)` → `{ ok: true, binding, roleId }` or `{ ok: false, reason: 'unbound' | 'role' }`, checked against the
  published configuration **now** (`readByKeys`, `leadRoleFits`), never from memory.
- No type, no role, stale, gone: alarm `leads_unbound` after the commit. `alarms.ts`: `alarmOnce(db, scope, code, now)` raises a
  code at most once an hour per tenant and account (`ads_lead_scopes.alarmed`); codes of the whole tenant are raised where they
  happen and by the hourly sweep only. It is called at `advertising.started`, before a lead is written while nothing is bound,
  and when staff ask: this step gives the functions and the event line; the other two callers are TADIS12b and TADIS15b.

## Rules that bind this step

- It needs TADS in `main` and `main` merged here. **This brief was written before that**: read docs/DECISIONS.md, "TADI: names
  that differ from the specs", first; TADIS01 corrects names in these briefs, and the merged code wins over both. A behaviour
  that is missing: `STATUS: BLOCKED` with the exact text, never a stand-in. `now` comes from `adsNow()` only.
- Tenant data through `getTenantDb`, writes through `commitChange` (it wants an audit row and at least one event: ids, codes and
  counts only), records through the record store, ids from `newId()`. An id from outside is looked up in this tenant's rows;
  another tenant's reads as not found. **No value of a lead in any log line, error, event, audit row, alarm or job payload.**
- No call to a platform, no real credential, no deploy, no screen, no browser test, no feature switched on. Use what the
  repository has (builder rule 14): this brief names it; the report line `Rule 14:` says what was used or looked for.
- A choice of yours: one line `- TADIS07b: …` at the end of docs/DECISIONS.md under "## Final build, track TADI" (add the
  heading once), appended in one command. About 770 lines without tests are the aim; much more with a clean cut: report the cut,
  never drop a rule.

## Done when

- `bind-leads.test.ts`: the CRM template; a tenant without the type; without a role; a configuration published between resolving
  and storing; a stale binding; a role and a type of another tenant are refused
- the attack cases of this step
- these pass: `pnpm test packages/server/test/advertising/leads/bind-leads.test.ts`
- `node autobuild/steps/tadi-checks.mjs needs tads`, `node autobuild/steps/tadi-checks.mjs attacks TADIS07b`, `node
  autobuild/steps/tadi-checks.mjs scope TADIS07b` pass (each case of this step is called as `leadAttack('<id>')`, this literal
  form)
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0
- the full verify, **by the place you work in** (`git rev-parse --show-toplevel`). Below `/home/user/wt/` another step is built
  beside yours: do **not** run `pnpm verify`; leave your work uncommitted, write the line `Verify: joined run follows`, and the
  track session runs it once for the batch and puts its line in. In the main checkout: last and alone; first look that no other
  agent's tests run (`pgrep -af "[v]itest|[v]erify.mjs"`; wait until they ended), then `mkdir -p .tmp; nohup sh -c 'S=$(date
  +%s); pnpm verify; echo "exit $? after $(($(date +%s)-S)) s"' > .tmp/verify-TADIS07b.log 2>&1 &`. It takes 20 to 25 minutes,
  sometimes 32; wait in calls of under ten minutes and do not end your turn. The report gets the line `Verify: exit 0 (<seconds>
  s)` only when the log says so. A change of code after it: run it again. A red test outside this track: run it alone, write it
  into `autobuild/FINDINGS.md` (id `TADI-F<n>`), run again; a step never closes on a red run
- the report (`autobuild/reports/TADIS07b.md`) also has `Rule 14:`, `Provides:`, each at the start of a line with its text on
  that line or below it (`Provides:` = exported names with signatures), and under `Deviations:` every changed file that "Owns"
  does not name; see that `node autobuild/steps/tadi-checks.mjs report TADIS07b 'Rule 14:' 'Provides:'` finds nothing missing
  but the line `Verify:`

## Out of scope

- The staff procedure (TADIS15b). Waiting receipts that go on (TADIS14a).

## Review

A role that is widened, narrowed or deleted between storing and use must never write. The Fable review of TADIS12b reads this
file again.

By an agent that did not see the work. **This wins over your prompt and over rule 4 for reviewers: do not run `pnpm verify`.**
Run this step's commands and the three phases of `tools/verify.mjs`. When you changed code, your report names every changed file
under `Changed after the full run:`; the next step's full run covers them.
