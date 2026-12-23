# TADIS14a · Switching off, keeping on, alarms and figures

- Mark: after TADS. Requirements: Q41.1614, Q41.1628, Q41.1629, Q41.1640, Q41.1642, Q41.1643. Print them whole: `node
  autobuild/steps/tadi-checks.mjs req Q41.1614 Q41.1628 Q41.1629 Q41.1640 Q41.1642 Q41.1643`

## Outcome

Leads that waited go on as soon as their reason ends; a tenant with the key off reads nothing but still cleans up; staff are
told what is wrong; and the report counts the leads that really arrived.

## Read

- autobuild/SPEC.md: Q41.1605 rule 5, Q41.1614, Q41.1628, Q41.1629, Q41.1640, Q41.1642, Q41.1643
- `packages/server/src/advertising/leads/{sweep,alarms,bind-leads}.ts`,
  `packages/server/src/origins/{count,unknown-ads,jobs,keep}.ts`
- `packages/server/src/advertising/report/outcomes.ts` (`registerOutcomeFigures`, `OutcomeFigure`)
- `packages/server-admin/src/fleet/alert-rules.ts` and TADS's rules file there; docs/HOWTO.md, "Add an alert rule"

## Owns

- `packages/server/src/advertising/leads/sweep.ts`
- `packages/server/src/advertising/leads/figures.ts`
- `packages/server/src/advertising/leads/alarms.ts`
- `packages/server/src/origins/jobs.ts`
- `packages/server/src/advertising/index.ts`
- `packages/server/src/advertising/jobs.ts`
- `packages/server-admin/src/fleet/ads-leads-rules.ts`
- `packages/server-admin/src/fleet/alert-rules.ts`
- `packages/server-admin/test/fleet/alert-rules.test.ts`
- `packages/server-admin/src/fleet/locales/en.json`
- `packages/server-admin/test/fleet/ads-leads-rules.test.ts`
- `packages/server/test/advertising/leads/figures.test.ts`
- `packages/server/test/advertising/leads/waiting.test.ts`
- `packages/server/test/advertising/leads/off.test.ts`
- `packages/server/test/advertising/exports.test.ts`
- `docs/DECISIONS.md` (lines at its end only)

## Do not change

- `packages/server/test/advertising/leads/attacks/`: the frozen attack cases of TADIS02a are the specification. A case this step
  cannot run yet: a line `Moved case: <id> to <later step>: <why>` in the report. A case that is wrong: `STATUS: BLOCKED` with
  the reason.
- `autobuild/` but for your report and a line in `autobuild/FINDINGS.md`; `docs/design/`, `docs/plan/`; `packages/ads*`,
  `advertising/transport/`, `inbox/`, `packages/records/`, `connectors/`, `templates/crm/objects/`, `tools/checks/`; an applied
  migration of another track.

## Interfaces: what it gives and what is settled

- The sweep's second half, with `advertising.leads`, as one function `goOn(db, now)` that TADIS15b calls too: receipts `new`
  for 10 minutes or `writing` for 5 without a job are queued again; receipts whose reason has ended (`billing`, `role`,
  `unbound`) go to `new`; `resolveUnknownAds`. One that waits 1 day: alarm `leads_waiting`.
- Whoever moves a receipt sets `updated_at` to `adsNow()`; of a waiting one it says since when it waits for this reason.
  `eraseOrigins` sets it too, of a waiting receipt that named the deleted record: the alarm can come later by that, nothing is
  lost.
- `figures.ts`: the provider for `registerOutcomeFigures`: sums of `ads_lead_days` by platform, day, campaign, ad group and ad,
  `customers` 0 (TADC's), our ids or null. Registered in `advertising/index.ts` or where the report's process starts (TADIS01
  says which). Test leads and receipts that are not `done` do not count; a deleted record still does: the advertisement did
  bring the person.
- Off (Q41.1640): nothing is read, no record is written, bells answer `200` and store nothing; cleaning, giving routes back and
  deleting go on; on again it reads from the last complete read. `recordOrigin` and `originOf` go on.
- `defineAlertRule` for `lead_foreign` and `leads_behind`, texts in the staff catalog, in the form of TADS's rules; two rows and
  the count of rule units in the exact list of `packages/server-admin/test/fleet/alert-rules.test.ts`. The two handlers of
  `origins/jobs.ts` read `adsNow()`.

## Rules that bind this step

- It needs TADS in `main` and `main` merged here. **This brief was written before that**: read docs/DECISIONS.md, "TADI: names
  that differ from the specs", first; TADIS01 corrects names in these briefs, and the merged code wins over both. A behaviour
  that is missing: `STATUS: BLOCKED` with the exact text, never a stand-in. `now` comes from `adsNow()` only.
- Tenant data through `getTenantDb`, writes through `commitChange` (it wants an audit row and at least one event: ids, codes and
  counts only), records through the record store, ids from `newId()`. An id from outside is looked up in this tenant's rows;
  another tenant's reads as not found. **No value of a lead in any log line, error, event, audit row, alarm or job payload.**
- No call to a platform, no real credential, no deploy, no screen, no browser test, no feature switched on. Use what the
  repository has (builder rule 14): this brief names it; the report line `Rule 14:` says what was used or looked for.
- A choice of yours: one line `- TADIS14a: …` at the end of docs/DECISIONS.md under "## Final build, track TADI" (add the
  heading once), appended in one command. About 770 lines without tests are the aim; much more with a clean cut: report the cut,
  never drop a rule.

## Done when

- `waiting.test.ts`: each reason and its end without a hand; a job lost at each point
- `figures.test.ts`: the report's leads equal the simulator's truth for each platform, day and ad; a row whose ad was found on
  day 5 stands beside its spending
- `off.test.ts`: off in the middle of a read, and on again a week later; the attack cases of this step
- these pass: `pnpm test packages/server/test/advertising/leads/figures.test.ts
  packages/server/test/advertising/leads/waiting.test.ts packages/server/test/advertising/leads/off.test.ts
  packages/server-admin/test/fleet/ads-leads-rules.test.ts`, `pnpm test packages/server-admin/test/fleet
  packages/server/test/origins`
- `node autobuild/steps/tadi-checks.mjs needs tads`, `node autobuild/steps/tadi-checks.mjs attacks TADIS14a`, `node
  autobuild/steps/tadi-checks.mjs scope TADIS14a` pass (each case of this step is called as `leadAttack('<id>')`, this literal
  form)
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0
- **last and alone**, the full verify: first look that no other agent's tests run (`pgrep -af "[v]itest|[v]erify.mjs"`; wait
  until they ended), then `mkdir -p .tmp; nohup sh -c 'S=$(date +%s); pnpm verify; echo "exit $? after $(($(date +%s)-S)) s"' >
  .tmp/verify-TADIS14a.log 2>&1 &`. It takes 20 to 25 minutes, sometimes 32; wait in calls of under ten minutes and do not end
  your turn. The report gets the line `Verify: exit 0 (<seconds> s)` only when the log says so. A change of code after it: run
  it again. A red test outside this track: run it alone, write it into `autobuild/FINDINGS.md` (id `TADI-F<n>`), run again; a
  step never closes on a red run
- the report (`autobuild/reports/TADIS14a.md`) also has `Rule 14:`, `Provides:`, each at the start of a line with its text on
  that line or below it (`Provides:` = exported names with signatures), and under `Deviations:` every changed file that "Owns"
  does not name; see that `node autobuild/steps/tadi-checks.mjs report TADIS14a 'Rule 14:' 'Provides:'` finds nothing missing
  but the line `Verify:`

## Out of scope

- The meter for workflows and plans (TADIS14b).

## Review

Can one lead count twice, or under two ads? Does a tenant that switched everything off still hold a Page a day later?

By an agent that did not see the work. **This wins over your prompt and over rule 4 for reviewers: do not run `pnpm verify`.**
Run this step's commands and the three phases of `tools/verify.mjs`. When you changed code, your report names every changed file
under `Changed after the full run:`; the next step's full run covers them.
