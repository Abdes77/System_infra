# TADIS07a · Record type and role: the rule

- Mark: free. Requirements: Q41.1610. Print them whole: `node autobuild/steps/tadi-checks.mjs req Q41.1610`

## Outcome

From a tenant's published configuration alone it can be said which record type a lead becomes, which fields it fills, which role
may write it, and whether that role is still the right one now.

## Read

- autobuild/SPEC.md: Q41.1610, and step 1 to 3 of Q41.1627
- `packages/server/src/binding/by-keys.ts` (whole), `packages/server/src/schedule/binding.ts` (a module that uses it)
- `packages/server/src/workflows/principal.ts` (`publishedConfig`, `principalOf`)
- `packages/permissions/src/service.ts` lines 95 to 112 (`buildServicePolicy`), `policy.ts` lines 270 to 292 (`grantsOf`);
  `AccessRule`, `TypePolicy` in `packages/records/src/contract.ts` lines 225 to 263
- `templates/crm/objects/lead.json`, `roles.json`; `packages/server/test/schedule/support.ts`

## Owns

- `packages/server/src/advertising/leads/binding.ts`
- `templates/crm/ads/leads.json`
- `packages/server/test/advertising/leads/binding.test.ts`
- `packages/server/test/advertising/leads/support.ts`
- `docs/DECISIONS.md` (lines at its end only)

## Do not change

- `packages/server/test/advertising/leads/attacks/`: the frozen attack cases of TADIS02a are the specification. A case this step
  cannot run yet: a line `Moved case: <id> to <later step>: <why>` in the report. A case that is wrong: `STATUS: BLOCKED` with
  the reason.
- `autobuild/` but for your report and a line in `autobuild/FINDINGS.md`; `docs/design/`, `docs/plan/`; `packages/ads*`,
  `advertising/transport/`, `inbox/`, `packages/records/`, `connectors/`, `templates/crm/objects/`, `tools/checks/`; an applied
  migration of another track.

## Interfaces: what it gives and what is settled

- A spec for `by-keys.ts`: type key `lead`, prefix `leads`; `name` (`text`), `email` (`email`), `phone` (`phone`) required;
  `source` (`choice`), `message` (`longText`), `city`, `postal_code` (`text`) optional. `resolveLeadBinding(schema)` answers the
  binding or the issues. `sourceOption(schema, binding)`: the option `advertising` when the field has one, else null. `status`
  and `owner` are not bound. Where the binding is stored is TADIS07b's.
- `leadRoleFits(config, roleId, binding)`: `{ ok: true }` or `{ ok: false, code }` with `role_gone`, `role_too_wide` (it holds
  any grant of `grantsOf`), `role_cannot_create`. In the policy of `buildServicePolicy([role])`, `read` and `create` of the
  bound type are allowed **without `when` and without `via`**, and every required bound field is neither hidden nor readonly. A
  role that reads only "its own" records does not fit: as a service it would never find what it has just written.
- `chooseLeadRole(config, binding)`: among the fitting roles the one that may create, update or delete the fewest record types;
  a tie: the lowest id; none: null. **Never by a name, and nothing is guessed.**
- `leadStore(store, binding)`: `restrictStore` to the bound type alone, whatever else the role may do.
- All pure on a loaded configuration. `templates/crm/ads/leads.json` holds what the rule must find in the CRM template (type
  key, field keys, role key `sales`); the test compares, **the server never reads the file**: no server reads `templates/` at
  run time.
- `support.ts`: `leadTenant(…)`, a tenant on the CRM template, published, for this and later tests; reuse what
  `schedule/support.ts` exports instead of copying it.

## Rules that bind this step

- **Free**: only what `main` has on 22 December 2026 (`7cdb2546`). Nothing of TADK, TADH or TADS is imported, queried, copied,
  stubbed or named, not even in a comment: no `@erp/ads`, no file of `advertising/` outside `leads/`, no table `ads_settings`,
  `ads_accounts`, `ads_objects`, `ads_routes`, `ads_due`, `ads_platforms`, no feature key `advertising.*`. A platform is a plain
  string. Write "our id of the account", "the copy of the platform".
- Every function that decides takes `now` as ISO text in UTC. No file below `advertising/` calls `Date.now()` or `new Date()`
  without an argument: after the merge the server core's clock test reads this folder.
- Tenant data through `getTenantDb`, writes through `commitChange` (it wants an audit row and at least one event: ids, codes and
  counts only), records through the record store, ids from `newId()`. An id from outside is looked up in this tenant's rows;
  another tenant's reads as not found. **No value of a lead in any log line, error, event, audit row, alarm or job payload.**
- No call to a platform, no real credential, no deploy, no screen, no browser test, no feature switched on. Use what the
  repository has (builder rule 14): this brief names it; the report line `Rule 14:` says what was used or looked for.
- A choice of yours: one line `- TADIS07a: …` at the end of docs/DECISIONS.md under "## Final build, track TADI" (add the
  heading once), appended in one command. About 770 lines without tests are the aim; much more with a clean cut: report the cut,
  never drop a rule.

## Done when

- on the CRM template: type, fields and role equal `leads.json`
- table of roles: with a grant; with `customize`; `read` with a condition, with `via`; a hidden or readonly required field; no
  `create`; deleted; two that fit; none
- a stale binding, a renamed key, an optional field that is gone or changed its type
- no file of `templates/crm/objects/` changed
- these pass: `pnpm test packages/server/test/advertising/leads/binding.test.ts`
- `node autobuild/steps/tadi-checks.mjs free`, `node autobuild/steps/tadi-checks.mjs attacks TADIS07a`, `node
  autobuild/steps/tadi-checks.mjs scope TADIS07a` pass (each case of this step is called as `leadAttack('<id>')`, this literal
  form)
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0
- the full verify, **by the place you work in** (`git rev-parse --show-toplevel`). Below `/home/user/wt/` another step is built
  beside yours: do **not** run `pnpm verify`; leave your work uncommitted, write the line `Verify: joined run follows`, and the
  track session runs it once for the batch and puts its line in. In the main checkout: last and alone; first look that no other
  agent's tests run (`pgrep -af "[v]itest|[v]erify.mjs"`; wait until they ended), then `mkdir -p .tmp; nohup sh -c 'S=$(date
  +%s); pnpm verify; echo "exit $? after $(($(date +%s)-S)) s"' > .tmp/verify-TADIS07a.log 2>&1 &`. It takes 20 to 25 minutes,
  sometimes 32; wait in calls of under ten minutes and do not end your turn. The report gets the line `Verify: exit 0 (<seconds>
  s)` only when the log says so. A change of code after it: run it again. A red test outside this track: run it alone, write it
  into `autobuild/FINDINGS.md` (id `TADI-F<n>`), run again; a step never closes on a red run
- the report (`autobuild/reports/TADIS07a.md`) also has `Rule 14:`, `Provides:`, each at the start of a line with its text on
  that line or below it (`Provides:` = exported names with signatures), and under `Deviations:` every changed file that "Owns"
  does not name; see that `node autobuild/steps/tadi-checks.mjs report TADIS07a 'Rule 14:' 'Provides:'` finds nothing missing
  but the line `Verify:`

## Out of scope

- Storing the binding, `leads.setBinding`, alarms: TADIS07b, TADIS15b.

## Review

Permissions. Build a role that passes `leadRoleFits` and yet cannot read back what it writes, or that may do more than write
leads through `leadStore`. The Fable review of TADIS12b reads this file again.

By an agent that did not see the work. **This wins over your prompt and over rule 4 for reviewers: do not run `pnpm verify`.**
Run this step's commands and the three phases of `tools/verify.mjs`. When you changed code, your report names every changed file
under `Changed after the full run:`; the next step's full run covers them.
