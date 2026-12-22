# TADIS09c · Closing an account, and the hourly sweep of routes

- Mark: after TADS. Requirements: Q41.1613, Q41.1614. Print them whole: `node autobuild/steps/tadi-checks.mjs req Q41.1613
  Q41.1614`

## Outcome

An account closes only after its last leads were read; a route nobody uses goes back within hours; one that was given up never
comes back by itself; and what a kill left behind is put right within an hour.

## Read

- autobuild/SPEC.md: Q41.1604, Q41.1613, Q41.1614
- `packages/server/src/advertising/accounts/{routes,disconnect,identity,life}.ts`: `tidyRoutes`, `routeClaims`, `releaseRoutes`,
  and who calls them daily
- `packages/server/src/advertising/leads/{page-proof,give-up-page,forms,scopes}.ts`, `packages/server/src/origins/keep.ts`
- `packages/server-admin/src/procedures/tenants.ts` (`tenants.close`)
- `packages/server/test/advertising/leads/attacks/moves.json`, `page-proof.json`

## Owns

- `packages/server/src/advertising/notices.ts`
- `packages/server/src/notifications/locales/en.json`
- `packages/server/test/advertising/notices.test.ts`
- `packages/server/src/advertising/leads/closing.ts`
- `packages/server/src/advertising/leads/match-routes.ts`
- `packages/server/src/advertising/leads/sweep.ts`
- `packages/server/src/advertising/accounts/*.ts`
- `packages/server/src/advertising/jobs.ts`
- `packages/server/src/origins/keep.ts`
- `packages/server-admin/src/procedures/tenants.ts`
- `packages/server/test/advertising/leads/closing.test.ts`
- `packages/server/test/advertising/leads/match-routes.test.ts`
- `packages/server/test/advertising/leads/sweep.test.ts`
- `packages/server/test/advertising/accounts/*.ts`
- `packages/server/test/isolation-jobs/advertising-leads.ts`
- `docs/DECISIONS.md` (lines at its end only)

## Do not change

- `packages/server/test/advertising/leads/attacks/`: the frozen attack cases of TADIS02a are the specification. A case this step
  cannot run yet: a line `Moved case: <id> to <later step>: <why>` in the report. A case that is wrong: `STATUS: BLOCKED` with
  the reason.
- `autobuild/` but for your report and a line in `autobuild/FINDINGS.md`; `docs/design/`, `docs/plan/`; `packages/ads*`,
  `advertising/transport/`, `inbox/`, `packages/records/`, `connectors/`, `templates/crm/objects/`, `tools/checks/`; an applied
  migration of another track.

## Interfaces: what it gives and what is settled

- `beforeClose(db, accountId, now)`: makes a last read due at once and says "wait" until a read that **began after the last
  pause was confirmed** is complete, at most 1 hour. At the Page of a managed account it begins with a proof newer than that
  pause (`after`) and is complete only when nothing from before the pause is held back. Then: receipts go on; routes `form` and
  `hook` back, **last the route `page`**, unless another open account, or a holder with another `accountId`, uses the Page. A
  changed identity does the same for the old Page, whether the feature is on or off.
- **One tidying, not two.** TADS's `tidyRoutes` claims a missing route again and gives back what no row uses; Q41.1614 wants
  less of the first and more of the second. `matchRoutes(db, now)` replaces its decisions in place: `tidyRoutes` calls it, the
  sweep and `origins.keep` too. The merged code decides how; a DECISIONS line says it. A test of TADS that expects a route to be
  claimed again where Q41.1614 forbids it is corrected with the reason in the report; no other expectation changes.
- Given back: a route no open row uses, **only when its claim (`claimed_at`) is more than an hour old**: a route is claimed
  before its row is written. `pageHolders` count as in use; while no port is registered or it fails, no route `page` goes back
  for want of a row. Routes marked `kept_closed` stay.
- **Never put back**: the route `page` of a managed account or of a holder, and every route of an account in `lost_access`: a
  missing one was given up. Any other open row without its route gets it when it is free, else alarm `lead_foreign`.
- Job `advertising.leads-sweep` (`bulk`, feature `advertising.core`, 3,600 seconds, no `due`): `matchRoutes` always; with
  `advertising.leads` also `seedScopes`, missing hints (`ads_due`), forms that wait. Receipts are added in TADIS14a.
  `tenants.close` gets one call that gives the tenant's routes back. One line in the marked place of `keep.ts`.
- **At once, not only hourly** (Q41.1614): `advertising.started`, a new account and a new identity call `seedScopes` and
  `ads_due_put` where TADS gives the event or the place in `accounts/*.ts`; `leads.setBinding` does it in TADIS15b. The sweep is
  the safety net.
- Q41.1613, last sentence: when another tenant took the account or Page, the notification of TADS that tells of the closing also
  says that leads of the last minutes which were not read stay at the platform. One text, without the other's name.

## Rules that bind this step

- It needs TADS in `main` and `main` merged here. **This brief was written before that**: read docs/DECISIONS.md, "TADI: names
  that differ from the specs", first; TADIS01 corrects names in these briefs, and the merged code wins over both. A behaviour
  that is missing: `STATUS: BLOCKED` with the exact text, never a stand-in. `now` comes from `adsNow()` only.
- Tenant data through `getTenantDb`, writes through `commitChange` (it wants an audit row and at least one event: ids, codes and
  counts only), records through the record store, ids from `newId()`. An id from outside is looked up in this tenant's rows;
  another tenant's reads as not found. **No value of a lead in any log line, error, event, audit row, alarm or job payload.**
- No call to a platform, no real credential, no deploy, no screen, no browser test, no feature switched on. Use what the
  repository has (builder rule 14): this brief names it; the report line `Rule 14:` says what was used or looked for.
- A choice of yours: one line `- TADIS09c: …` at the end of docs/DECISIONS.md under "## Final build, track TADI" (add the
  heading once), appended in one command. About 770 lines without tests are the aim; much more with a clean cut: report the cut,
  never drop a rule.

## Done when

- `closing.test.ts`: a lead sent in the last minute arrives; one hour and no longer; an account closed 17 hours after its last
  proof; the same tenant back, with and without another holder between
- `match-routes.test.ts`: a kill between claiming a route and writing its row, and the sweep at that moment; a Page claimed for
  an account still to be made; a Page given up at the moment of the sweep; `lost_access`; `kept_closed`
- a closed tenant holds no route; a new account has its scope and hint without waiting for the sweep; the attack cases of this
  step; the job's entry in `isolation-jobs/advertising-leads.ts`
- these pass: `pnpm test packages/server/test/advertising/leads/closing.test.ts
  packages/server/test/advertising/leads/match-routes.test.ts packages/server/test/advertising/leads/sweep.test.ts`, `pnpm test
  packages/server/test/advertising/accounts packages/server-admin/test/tenants`, `pnpm kpi:k1 --gate`
- `node autobuild/steps/tadi-checks.mjs needs tads`, `node autobuild/steps/tadi-checks.mjs attacks TADIS09c`, `node
  autobuild/steps/tadi-checks.mjs scope TADIS09c` pass (each case of this step is called as `leadAttack('<id>')`, this literal
  form)
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0
- the full verify, **by the place you work in** (`git rev-parse --show-toplevel`). Below `/home/user/wt/` another step is built
  beside yours: do **not** run `pnpm verify`; leave your work uncommitted, write the line `Verify: joined run follows`, and the
  track session runs it once for the batch and puts its line in. In the main checkout: last and alone; first look that no other
  agent's tests run (`pgrep -af "[v]itest|[v]erify.mjs"`; wait until they ended), then `mkdir -p .tmp; nohup sh -c 'S=$(date
  +%s); pnpm verify; echo "exit $? after $(($(date +%s)-S)) s"' > .tmp/verify-TADIS09c.log 2>&1 &`. It takes 20 to 25 minutes,
  sometimes 32; wait in calls of under ten minutes and do not end your turn. The report gets the line `Verify: exit 0 (<seconds>
  s)` only when the log says so. A change of code after it: run it again. A red test outside this track: run it alone, write it
  into `autobuild/FINDINGS.md` (id `TADI-F<n>`), run again; a step never closes on a red run
- the report (`autobuild/reports/TADIS09c.md`) also has `Rule 14:`, `Provides:`, each at the start of a line with its text on
  that line or below it (`Provides:` = exported names with signatures), and under `Deviations:` every changed file that "Owns"
  does not name; see that `node autobuild/steps/tadi-checks.mjs report TADIS09c 'Rule 14:' 'Provides:'` finds nothing missing
  but the line `Verify:`

## Out of scope

- What is read (TADIS11b).

## Review

Take each pair of: connect, close, change of Page, giving up, sweep, TADS's daily upkeep, and run them against each other in
both orders. The Fable review of TADIS10c reads `matchRoutes` again.

By an agent that did not see the work. **This wins over your prompt and over rule 4 for reviewers: do not run `pnpm verify`.**
Run this step's commands and the three phases of `tools/verify.mjs`. When you changed code, your report names every changed file
under `Changed after the full run:`; the next step's full run covers them.
