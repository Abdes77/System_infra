# TADAS01 · Check what was merged

- Mark: after TADK, TADS and TADW (contract file, section 2: `needs` first).
- Requirements: `node autobuild/steps/tada-checks.mjs req Q41.1403 Q41.1409`

## Outcome

It is known, name by name, what TADK, TADS and TADW really gave, where it differs from the waiting briefs, which of TADP, TADM
and TADI are in `main`, and that the two closed lists already hold what the planner needs.

## Read

- autobuild/steps/TADA-contract.md
- the output of `node autobuild/steps/tada-checks.mjs names`: every name and path of the waiting briefs, with the place in the
  code, `MISSING`, or `ours?` (made by a waiting step; but `ads_due_begin`, `ads_due_done` and `adsTextHooks` are others'); open
  a brief only where a name is missing or its line looks different
- the code the questions below point at; `grep -n "names that differ" docs/DECISIONS.md`; autobuild/specs/part-41/NOTES.md
  section 8, what was added after 22 December 2026

## Owns

- docs/DECISIONS.md: "TADA: names that differ from the specs" (one line per difference)
- packages/db/test/ads-planner-lists.test.ts

## Do not change

- Any brief or the plan: name the change under `Plan changes needed:`; the orchestrator replans. Shared lists the merge of
  `main` broke were joined by whoever merged; a fault there is named, not repaired.
- The contract file, section 3, "Never edited".

## Interfaces and what is settled

- **Money and launch**, each answered with file and line: the parameters of `launchPlan` and whether its difference marks
  `set_budget` changes; does it check a mode in its own transaction; `savePlan` and `dates` of a campaign that goes on
  (Q41.1420); that `previewPlan` takes an `AdPlan` that is not saved, writes nothing and names refused changes by campaign key
  (TADS said so), and the shape of its answer; `setAccountLimits`; `endPlan`; **the share of part 39**
  (autobuild/steps/TADA-budget.md): `share-port.ts`, `shareMonths`, the ceiling's function, that `setAccountLimits` takes the
  claim off, that the row of `ads_settings` always exists and is locked first (it lets one writer per tenant through;
  `ads_funding` may have no row), and where in `budgetShareChanged` its transaction ends; how one reads who saved the last
  version (`source`).
- **Stopping one ad** (TADAS12c; TADS and its spec said yes, look that the code does): `proposeChanges` takes `set_status`
  `paused` on one ad of ours with basis `runner` and reason `claim_gone`, in every mode; `paused_by` becomes `policy`; neither a
  launch nor "going on" starts it again; a launch cancels an open `create_ad` the new version does not hold, and brings one in
  `sending` or `unknown` to its end and pauses it. Also: how one finds an open `create_ad` by its marker, when an ad that was
  just made stands in the mirror (at once, or with the next read), and, with TADG2 in `main`, that a pause of the ad `g<n>~ad`
  of Performance Max pauses its group.
- **Waking**: the rule "put wakes, begin takes, done moves later" of `ads_due`; how a schedule names its due tenants; the topics
  emitted when the budget comes into force, when an account's status changes and **when a mode changes**
  (`advertising.settings.changed`, ids and the new mode) and when an account is activated or closed
  (`advertising.account.changed`); the feature key of TADS's own jobs; where `advertising.sweep` keeps the list of its kinds (it
  does not cover `plan`: TADAS10c adds a line).
- **Places the briefs left open**, by path: the catalog of TADS's texts and how a text is read in a language (TADAS09b); the
  staff tests a new procedure needs a row in (TADAS13: matrix, coverage, gate, contract, isolation inputs), with one row of TADS
  as the example; the staff router and permission names; `run_role_id`.
- **Tracks that may be in `main` before us**: `advertising/category-rules.ts` (TADB2: TADAS06 then takes that file),
  `advertising/platforms/` (which bindings), and **`advertising/business-profile/` (TADQ)**. TADQ is there: its points for the
  planner are ours (its spec Q41.1543 points 1 to 5, Q41.2304 points 2 and 3 with the test of day 29): write under
  `Plan changes needed:` one step, opus, high, reviewed on opus, after TADAS12c:
  `packages/server/src/advertising/planner/brief-source.ts`, its one call in `gather`, the emptying of `ads_briefs` **and of
  `ads_planner_state`**, and the source `business_profile`. TADQ is not there: it adds them itself, and nothing is written.
- **Others**: `registerNeeds`, `adsAlarm`, `mirrorOf`; the module of `adsNow`; how packages/server/test/advertising/sim/ starts
  a world; `askOnce` and `withoutContent` of the ad text (they use module variables of that file: TADAS08); the default of
  `countDaily`.
- Is `packages/server/src/advertising/{pace,refresh-port}.ts` in `main` (TADP), `advertising/managed/` (TADM),
  `advertising/leads/` (TADI)? Then say which steps change: TADAS07b and TADAS12b run their tests against the file that is
  there; TADAS06 connects the three of Q41.1409.
- **Q41.1403.** TADS's plan already puts all nine kinds of `ads_due` and the five alarm codes into its own migrations
  (`ADS_DUE_KINDS`, `ADS_ALARM_CODES` of packages/db/src/ads-lists.ts). `ads-planner-lists.test.ts` reads both checks from the
  catalog and asks for `decide`, `plan` and the five codes: then `4142` is left out (one DECISIONS line). One is missing: leave
  the test out and write the migration step under `Plan changes needed:` with the two full lists as they stand; it is a step of
  its own, on opus.
- A name is missing and nothing does the same thing: name it under `Missing:` with the steps it stops. Never write a
  replacement.

## Done when

- the report has `Answers:` (every question above), `Differs:`, `Missing:`, `Plan changes needed:` (brief, old words, new
  words), `In main:`
- docs/DECISIONS.md has a line per difference
- every command of `node autobuild/steps/tada-checks.mjs gate TADAS01` passes, last of all your `save TADAS01` (contract file,
  section 1); the report has `Answers:`, `Differs:`, `Missing:`, `Plan changes needed:`, `In main:` and the line
  `Verify: exit 0 in <s> s`

## Out of scope

- Code.

## Review

By an agent that did not see the work, on Opus at high effort. Check ten names yourself, among them every one marked "differs",
and every answer under "Money and launch".
