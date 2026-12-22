# TADIS01 · What was merged, and the later briefs

- Mark: after TADS. Requirements: Q41.1601. Print them whole: `node autobuild/steps/tadi-checks.mjs req Q41.1601`

## Outcome

It is known, name by name, what TADK, TADH and TADS really gave, and every later brief that says something else has its
corrected sentence, ready for the orchestrator to put in.

## Read

- autobuild/SPEC.md: "Where the track starts" whole
- `packages/server/src/advertising/index.ts`, `binding.ts`, `core/{clock,alarm,steps,send,outcome,owned,needs,objects}.ts`,
  `accounts/*.ts`, `sync/{pages,structure}.ts`, `changes/{journal,claim,read-back,record}.ts`, `report/outcomes.ts`, `jobs.ts`,
  `transport/index.ts` (exports and comments)
- the platform migrations 4100 to 4119 and tenant 4110 to 4119; `packages/db/src/ads-lists.ts`;
  `packages/jobs/src/{registry,schedules}.ts`
- docs/ARCHITECTURE.md, "Advertising: the server core"; docs/DECISIONS.md, the lines of TADS; autobuild/specs/part-41/NOTES.md
  section 8, what was added after 22 December 2026
- every brief autobuild/steps/TADIS*.md after this one: "Owns" and "What it gives and what is settled"

## Owns

- `docs/DECISIONS.md`
- `packages/db/src/schema/tenant.ts`
- `packages/db/src/tenant-tables.ts`
- `packages/db/test/tenant-rows.ts`
- `packages/db/test/tenant-tables.test.ts`
- `packages/server/src/jobs/index.ts`

## Do not change

- `packages/server/test/advertising/leads/attacks/`: the frozen attack cases of TADIS02a are the specification. A case this step
  cannot run yet: a line `Moved case: <id> to <later step>: <why>` in the report. A case that is wrong: `STATUS: BLOCKED` with
  the reason.
- `autobuild/` but for your report and a line in `autobuild/FINDINGS.md`; `docs/design/`, `docs/plan/`; `packages/ads*`,
  `advertising/transport/`, `inbox/`, `packages/records/`, `connectors/`, `templates/crm/objects/`, `tools/checks/`; an applied
  migration of another track.

## Interfaces: what it gives and what is settled

- A small script in `.tmp/`, deleted afterwards, imports each module and prints which names of the spec's table are missing; its
  output stands in the report. Migrations: `pnpm db:migrate` on both targets with ours after theirs.
- **Known from TADS's plan of 22 December 2026, each to be checked in the merged code** (the spec was written before it): (1)
  routes are in `4119` with a claim id: `ads_route_put(platform, kind, external_id, tenant, account, claim_id, now)` answers
  `new`, `held`, `taken`; `ads_route_remove(…, claim_id, now, p_keep)`; `held_since`, `released_at`, `kept_closed`, the kind
  `hook`, `ads_routes_of` and `ads_routes_clear` are there already, `claimed_at` is the spec's `taken_at`; `lost` and
  `ads_route_since` are not. (2) `ads_due` has the kind `leads`, and the rule "put wakes, begin takes, done moves later"
  (`ads_due_begin`, `ads_due_done`). (3) `ads_due_tenants` takes at most 200. (4) `due` takes `(limit, databaseId)`. (5) the
  alarm codes are a check in `platform.ads_alarms`; eight of our nine are in, `scope_lost` is not. (6) functions with a time
  refuse one more than 5 minutes off outside a scratch database with a row in `platform.ads_test_clock`. (7) `readWire` and
  `callWire` take a `ReadEnv` and already `{ pageId? }`. (8) `accounts/routes.ts` has `tidyRoutes`, which claims a missing route
  again, `releaseRoutes` and `routeClaims`. (9) `tools/ads/platform-switch.mjs` works with commands, `pnpm ads:switch -- stop
  …`. (10) `WAIT_REASONS` and `CANCEL_REASONS` are lists in `changes/journal.ts`.
- Say which wires are in `main` (`packages/ads-wire-*`), and whether TADM and TADV are: then TADIS10d and TADIS14b can be built,
  else they are left out at the end.
- Join a shared list only where the merge broke it: both sides stay. Mend nothing else.
- `Plan changes needed:` names the brief, the sentence that is wrong and the sentence that is right, also where a step got
  larger or smaller. **Do not edit briefs or the plan**: the orchestrator does it from this report and runs `replan`. A name
  that is missing while nothing does the same: `STATUS: BLOCKED` with the exact text; never write a replacement.

## Rules that bind this step

- It needs TADK, TADH, TADS in `main` and `main` merged here. A behaviour that is missing: `STATUS: BLOCKED` with the exact
  text, never a stand-in.
- Tenant data through `getTenantDb`, writes through `commitChange` (it wants an audit row and at least one event: ids, codes and
  counts only), records through the record store, ids from `newId()`. An id from outside is looked up in this tenant's rows;
  another tenant's reads as not found. **No value of a lead in any log line, error, event, audit row, alarm or job payload.**
- No call to a platform, no real credential, no deploy, no screen, no browser test, no feature switched on. Use what the
  repository has (builder rule 14): this brief names it; the report line `Rule 14:` says what was used or looked for.
- A choice of yours: one line `- TADIS01: …` at the end of docs/DECISIONS.md under "## Final build, track TADI" (add the heading
  once), appended in one command. About 770 lines without tests are the aim; much more with a clean cut: report the cut, never
  drop a rule.

## Done when

- every name of the spec's table is found, or stands under `Differs:` with what does the same
- docs/DECISIONS.md has the heading "TADI: names that differ from the specs" and one line per difference
- each of the ten points above is answered: so, or not so
- these pass: `pnpm test packages/server/test/advertising packages/server/test/origins packages/db`
- `node autobuild/steps/tadi-checks.mjs needs tadk tadh tads`, `node autobuild/steps/tadi-checks.mjs scope TADIS01` pass
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0
- **last and alone**, the full verify: first look that no other agent's tests run (`pgrep -af "[v]itest|[v]erify.mjs"`; wait
  until they ended), then `mkdir -p .tmp; nohup sh -c 'S=$(date +%s); pnpm verify; echo "exit $? after $(($(date +%s)-S)) s"' >
  .tmp/verify-TADIS01.log 2>&1 &`. It takes 20 to 25 minutes, sometimes 32; wait in calls of under ten minutes and do not end
  your turn. The report gets the line `Verify: exit 0 (<seconds> s)` only when the log says so. A change of code after it: run
  it again. A red test outside this track: run it alone, write it into `autobuild/FINDINGS.md` (id `TADI-F<n>`), run again; a
  step never closes on a red run
- the report (`autobuild/reports/TADIS01.md`) also has `Rule 14:`, `Provides:`, `Names:`, `Differs:`, `In main:`, `Shared
  files:`, `Plan changes needed:`, each at the start of a line with its text on that line or below it (`Provides:` = exported
  names with signatures), and under `Deviations:` every changed file that "Owns" does not name; see that `node
  autobuild/steps/tadi-checks.mjs report TADIS01 'Rule 14:' 'Provides:' 'Names:' 'Differs:' 'In main:' 'Shared files:' 'Plan
  changes needed:'` finds nothing missing but the line `Verify:`

## Out of scope

- Code.

## Review

Check twelve names yourself, among them every one marked as different, and read each corrected sentence against the merged code.

By an agent that did not see the work. **This wins over your prompt and over rule 4 for reviewers: do not run `pnpm verify`.**
Run this step's commands and the three phases of `tools/verify.mjs`. When you changed code, your report names every changed file
under `Changed after the full run:`; the next step's full run covers them.

## What TADS answered (chain session, 22 December 2026, 23:16 UTC)

TADS builds these itself; check each in the merged code and build only what is missing: `ads_due_tenants` up to 1,000
(its step TADSS05a, migration `4115`); the alarm code `scope_lost` with all other alarm codes (TADSS05d, `4118`, not
`4115`); `p_lost` on `ads_route_remove`, with a new hold afterwards also for the same tenant (TADSS05c, `4119`);
`tidyRoutes` never claims back the Page of a managed account or a route of an account in `lost_access` (TADSS11a).
