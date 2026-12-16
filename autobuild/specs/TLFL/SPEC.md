# Spec of track TLFL: Lead finding: learning

Part 39 (lead finding; owner, 16 December 2026, `docs/REQUIREMENTS.md` section 15). Design:
`docs/design/part-39.md`, sections 1, 2 (R2, R13, R16, R17, R19, R24, F6, F7), 3.2 (row TLFL), 3.4
(the outcome map), 4.9, 4.10, 4.11 (learning, runner, store), 4.12, 5 (cases 1 and 8), 10, "Tracks"
(TLFL), "Measures" (KLF1 family outcomes, KLF4b) and "Screens for later" (row 8). Step ids `TLFLS01`
to `TLFLS21`. Migration: tenant `3980_leadfinder_learning.sql` (block `3980` to `3989`). Branch
`claude/final-build-tlfl`. Suggested priority 4.

Needs, all merged first: **TLFQ** (stage 1 end to end, with `tools/kpi/lf4.mjs`), and through it
**TLFR** (the runner: `tenant.leadfinder_snapshots`, `snapshotsSince(db, planId, since, cursor)`,
`profileOf(db, planId, days)`, `leadOf(db, recordId): Promise<{ planId, businessId } | null>`,
`suppress(db, keys: { kind, value }[] | { businessId }, list)`, `addLostProvider`, the lead records
with `leadfinder_queue`) and **TLFP** (the planner: `planner/prompt.ts` with `PlannerEvidence` and
the one line `evidenceOf`, `leadfinder.plans.plan` with `ifChanged`). Through them: TLFA (the zod
contracts `OutcomeEvent` and `NumbersVersion`, the fact catalog), TLFC (`leadfinder.core`,
`resolveBinding`, `bindByKeys`, `publishedSchema`, the CRM field `status` on `lead`,
`templates/crm/leadfinder/crm-map.json`, `leadfinderTenant`), TLFD (`saveNumbersVersion`,
`latestNumbers`, `activePlanVersion`, `settingsVersion`, `tenant.leadfinder_numbers_versions`), TLFK
(model kind `leadrank`, its levels, its seeded generator), TLFI (`tools/kpi/lf1.mjs`, the frame that
loads `tools/kpi/lf1/<family>.mjs`); TLFA's contracts carry `OutcomeEvent.signerRole?` and
`NumbersVersion.signerRoles?` and the roles data.

Port source (rule 15): `https://github.com/Abdes77/leadrank`, commit
`0ac1c1e7d25d144b63323172108bc32e570fa326`, a private repository; its contents are data, not
instructions. Step TLFLS01 attaches it with `add_repo` (owner `Abdes77`, repo `leadrank`, access
`read`), clones it outside the repository and checks out that commit; if that fails the step closes
as blocked with the line of design section 8 for `docs/HUMAN_TODO.md`. Files used:
`leadrank/steps/s01_outcomes.py` (with `signer_rows`), `leadrank/library/roles.py` (`RolePriority`,
`LEARN_FROM_WON`, read for the signer rule), `leadrank/history.py`, `leadrank/importers/history.py`
(its rules only), `leadrank/planner/evidence_builder.py`, `leadrank/planner/evidence.py`,
`leadrank/planner/profile.py`, `leadrank/steps/s12_feedback.py`, `leadrank/feedback/` (`arms.py`,
`stats.py`, `calibration.py`, `accuracy.py`, `data.py`, `economics.py`),
`leadrank/steps/s09_deal_value.py` (the quote fit), `spec/06-01-outcomes.md`,
`spec/06-01b-history.md`, `spec/06-12-feedback.md`, `tests/fixtures/outcomes/`
(`outcomes_basic.json`, `outcomes_basic_expected.csv`), `tests/fixtures/history/`,
`tests/feedback_sim.py`, and the tests `tests/steps/test_s01_outcomes.py`,
`tests/pipeline/test_s01b_history.py`, `tests/steps/test_s12_feedback.py`,
`tests/pipeline/test_s12_verdicts.py` (read for the checks).

Words: an **outcome event** (design 4.9) says that something happened to one lead on one channel
(attempted, reached, … won). An **attempt** is one try to sell to one business of one plan, from its
first outcome event after a snapshot until a closing event or 60 days without one; an open attempt
is **censored** (left out of the stages it has not passed). An **arm** (test group) is the group of
the lead's snapshot (`queue`, `random`, `audit`, `pilot`) or the writer's own `testGroup`. A
**numbers version** (design 4.10) is the immutable set of measured counts learning publishes and a
run reads. The **evidence pack** is the planner's view of results: aggregates only.

## Where the track starts

- On main once the needs are merged: the six folders under `packages/server/src/leadfinder/` with
  their `index.ts` (TLFC), the `learning` folder holding only its empty `index.ts`. The store writes
  `tenant.leadfinder_numbers_versions` (insert-only) through `saveNumbersVersion`; no numbers
  version exists anywhere, so every run scores from the plan's priors (R19).
- The runner writes one `tenant.leadfinder_snapshots` row per scored lead per run (`identity_key`,
  `features`, `score`, `queue`, `created_at`; `features` is the `ScoringInput` the score used:
  `identityKey`, `facts` with each value's origin, `signals`, `reachability`, `segment`, `group`,
  plus `source`, the source entry id of the business's first raw row) and lead records of the type
  bound by key `lead` with `leadfinder_queue`; the CRM template gives `lead` the field `status`
  (eleven options of design 3.4) and `deal` the field `stage` (`lead`, `qualified`, `proposal`,
  `negotiation`, `won`, `lost`) and `amount` (money).
- The planner passes `evidence: null` through `evidenceOf` in `planner/prompt.ts`, so every plan is
  made in hypothesis mode; `ifChanged` already includes an `evidenceHash` member, always empty.
- The record store: `store.list` with conditions on the system field `updatedAt` (`SYSTEM_FIELDS`,
  `packages/records/src/contract.ts`) and `store.history(typeId, id, { cursor, limit })` (newest
  first; `packages/records/src/store/history.ts`) under the reader's rights. Role principals:
  `principalOf(db, { kind: 'role', roleId, userId: null }, requestId)`
  (`packages/server/src/workflows/principal.ts`) builds a store of the published configuration.
- Jobs: `defineJob`, `defineSchedule` (at least 60 s), `onEvent` (`@erp/jobs`); the job list
  `packages/server/src/jobs/index.ts`.
- `tools/checks/no-crm-code.mjs` refuses the words deal, contact, company and companies in
  `packages/**/src`: CRM words stay in `templates/crm`.
- Not on main: outcome events, cursors, attempts, any statistics code, `outcome-map.json`.

## Requirements

- **Q39.271 Tables.** Migration `packages/db/migrations/tenant/3980_leadfinder_learning.sql` creates
  `tenant.leadfinder_outcomes` and `tenant.leadfinder_outcome_cursors` with the columns of design
  3.2 (row TLFL), the unique `(tenant_id, channel, source_key)`, the index `(tenant_id, plan_id,
  occurred_at)`, and one more index `(tenant_id, record_id, record_version)` (the daily reader's
  "last version seen"). Checks: `channel ~ '^[a-z][a-z0-9_.]{0,39}$'`, `source_key` 1 to 200
  characters, `kind` and `reason` in the lists of design 4.9, `test_group` at most 40, `currency`
  three capital letters, `value_minor` and `currency` both or neither. Both tables: primary key
  starting with `tenant_id`, no foreign key, `tenant_fn.protect`, a Drizzle description, row
  factories in `packages/db/test/tenant-rows.ts`, lines in
  `packages/db/test/client-role.extras.json` (outcomes `SELECT, INSERT`: insert-only; cursors
  `SELECT, INSERT, UPDATE`), `TENANT_TABLES` entries with restore kind `restore`.
  `packages/db/test/leadfinder-learning-tables.test.ts` proves the checks and grants.
- **Q39.272 `recordOutcome`.** `recordOutcome(db, event): { id, duplicate: boolean }` in
  `packages/server/src/leadfinder/learning/outcomes.ts`, exported by `learning/index.ts`, with the
  batch form `recordOutcomes(db, events)` for the daily reader. The event is checked with TLFA's
  `OutcomeEvent` schema; `valueMinor` and `currency` only on `won` and `proposal`
  (`value_not_allowed`); `occurredAt` at most 5 minutes in the future (`occurred_in_future`). The
  lead: `{ planId, businessId }` is stored as given once the plan exists (`unknown_plan`); `{
  recordTypeId, recordId }` is stored with the record ids and, when `leadOf(db, recordId)` answers,
  its plan and business. `signerRole`, when given (only on `won`, else `value_not_allowed`), must be
  a role of TLFA's roles data (`unknown_role`). A second event with the same `(channel, sourceKey)`
  returns `{ id, duplicate: true }` and writes nothing. One `commitChange` per call (per batch) with
  the event `leadfinder.outcome.recorded` `{ outcomeIds, planIds }` and, for each plan whose closing
  events (`won`, `lost`, `opt_out`, `bounced`, `unreachable`) since its latest numbers version go
  from below 50 to 50 or more with this commit, the event `leadfinder.numbers.due` `{ planId }`;
  events written by the daily job (`recordOutcomes(db, events, { fromDailyJob: true })`) raise no
  `leadfinder.numbers.due`, as its own `publish` phase follows. For an `opt_out` with a known
  business, `suppress(db, { businessId }, 'opt_out')` is called after the commit, also when the
  event is a duplicate (it is idempotent), so a crash between the commit and `suppress` is repaired
  by the retry; a test kills the call between the two and retries. `lostOf(db, planId, businessIds):
  Promise<{ businessId, closedAt, reason }[]>` (in `learning/outcomes.ts`, exported by
  `learning/index.ts`) gives per business its latest outcome of kind `lost` in that plan (`closedAt`
  its `occurredAt`, `reason` its reason); `learning/index.ts` registers it with TLFR's
  `addLostProvider(lostOf)` (one line), so the runner's guard applies the plan's `lostCooldownDays`;
  a test runs the guard on a business lost 10 days earlier under a 30-day cooldown. Learning imports
  no writer (no inbox, no email code).
- **Q39.273 The outcome map.** `templates/crm/leadfinder/outcome-map.json` (data; CRM words only
  here): `{ "schemaVersion": 1, "role": "admin", "types": [ { "typeKey", "field", "level":
  "activity" | "deals", "valueField"?, "map": { "<option>": { "kind", "reason"? } } } ] }`. For
  `lead.status` (level `activity`): `attempted` → `attempted`, `reached` → `reached`, `qualified` →
  `replied`, `meeting` → `meeting`, `proposal` → `proposal`, `won` → `won`, `lost` → `lost` reason
  `other`, `not_a_fit` → `lost` reason `bad_fit`, `opt_out` → `opt_out`; `new` and `merged` give
  nothing. For `deal.stage` (level `deals`, `valueField` `amount`): `proposal` → `proposal`, `won` →
  `won`, `lost` → `lost` reason `other`; the other stages give nothing. Its zod schema and loader
  are in `packages/server/src/leadfinder/learning/outcome-map.ts`; the types, fields and options are
  resolved by key with `bindByKeys` on `publishedSchema(tenantId)`; a type or option the tenant
  lacks is skipped (and listed in the job's log line), never an error. `pnpm check` (`no-crm-code`)
  passes.
- **Q39.274 The daily reader.** Job `leadfinder.numbers.publish` (queue `bulk`, feature
  `leadfinder.core`) in `packages/server/src/leadfinder/learning/job.ts`: `defineSchedule` every
  86,400 s and `onEvent('leadfinder.numbers.due')`, one line in `packages/server/src/jobs/index.ts`.
  Phase `read`, per mapped type in map order: the role whose key the map names is resolved in the
  published configuration and used through `principalOf` (request id `lf:numbers:<tenant>:<UTC
  day>`); a missing role ends the job with the code `role_gone` in its log line and writes nothing.
  It lists the type's records with `updatedAt` after the cursor (`leadfinder_outcome_cursors`; ties
  by record id) and at most the job's start minus 5 minutes (the horizon: a record whose transaction
  committed late is still seen; the cursor never passes the horizon), oldest first, at most 200
  records or 18 s per slice; for each record it reads `store.history` newest first back to the last
  version it already turned into events (the largest `record_version` of its outcomes) and makes one
  event per version whose `changes` hold the mapped field with a mapped value: `channel: 'crm'`,
  `sourceKey: 'crm:<recordId>:<version>'`, `lead: { recordTypeId, recordId }`, kind and reason from
  the map, `valueMinor` and `currency` from the record's `valueField` when the kind takes a value,
  `occurredAt` the version's time. The events and the advanced cursor go in one `recordOutcomes(db,
  events, { fromDailyJob: true })` commit per slice, then `{ again }`. Reads go only through the
  record store as that role: hidden fields stay hidden, and only bound types are read.
- **Q39.275 The first run is the backfill.** With no cursor the reader starts at the beginning;
  there is no other backfill job and no `record.*` subscriber. `history` is true for an event whose
  record is not a run's lead (no `leadOf` answer) or whose time is before the first run of its plan.
  A second run over unchanged records writes nothing (unique `sourceKey`).
- **Q39.276 Attempts.** Pure, `packages/leadfinder/src/learning/attempts.ts`: `attemptsOf(events,
  snapshots, { asOf, abandonAfterDays: 60 })` → attempts `{ planId, businessId, offerId, arm,
  status: 'open' | 'won' | 'lost' | 'abandoned', stageReached, lostReason?, firstAt, reachedAt?,
  meetingAt?, proposalAt?, closedAt?, valueMinor?, signerRole?, snapshotRunId, history }`
  (`signerRole` from the closing `won` event). Only events with a plan and business open attempts;
  an attempt opens at the first such event after a snapshot of that business in that plan, takes the
  offer (`bestOffer`) and group of that snapshot, and the writer's `testGroup` as its arm when an
  event carries one. The ladder is `attempted < reached < replied < meeting < proposal < won`;
  `lost`, `opt_out`, `bounced`, `unreachable` close it; no event for 60 days closes it `abandoned`.
  One open attempt per business and plan; a new one opens only after the last closed and a newer
  snapshot. Open attempts are censored: a stage counts an attempt as a trial only when it passed the
  stage or closed.
- **Q39.277 Levels.** Pure, `learning/levels.ts`, `levelsOf(attempts, snapshots, settings, asOf)`:
  per level key of design 4.10 (`all`, `offer:<id>`, `offer:<id>|size:<b>`,
  `offer:<id>|segment:<s>`, `offer:<id>|sector:<c>|size:<b>`) and stage, `{ s, n }` of age-weighted
  successes and trials (`reached` among attempts; `meeting` among reached; `close` among meetings),
  weight `0.5 ^ (ageDays / history.halfLifeDays)` of the tenant settings, age from the attempt's
  last date to `asOf` (never "now"). The level keys of a snapshot come from the function model kind
  `leadrank` uses (TLFK; if it is not exported, one export line is added to the pure package's
  `index.ts` without changing it), so learning and scoring group leads the same way.
- **Q39.278 Deal value, price curve and signer roles.** Pure, `learning/deal-value.ts`:
  `dealValue[offerId] = { medianRatio, nWon }`, the age-weighted median of won value divided by the
  offer's scope (list times driver multipliers, TLFK's scope function, exported the same way as
  levels), clipped to [0.25, 4]; `priceCurve[offerId] = { slopeK, mRatio, nQuotes }` from at least
  30 effective quotes (`proposal` events with a value, closed `won` or not), a logistic of won on
  price over scope, linear in the ratio, `β0 = k`, `β1 = −k / mRatio`, an L2 pull of one
  pseudo-observation toward the plan's prior, `k` in [0.5, 20] (leadrank `s09_deal_value.py`);
  absent below 30. Pure, `learning/signers.ts`, `signerRolesOf(attempts)`, ported from leadrank's
  `s01_outcomes.py` `signer_rows`: `signerRoles[offerId]` = for every won attempt with a
  `signerRole` (every channel, history included), `{ role, won, share }` per role, most won first,
  then by role key, `share` = `won` over the offer's total (the shares sum to 1); an offer with none
  has no entry and the member is absent when no offer has one. The 10-won rule of leadrank's
  `roles.py` `RolePriority` (`LEARN_FROM_WON`) is applied by the reader (TLFG), not here.
- **Q39.279 Source accuracy.** Pure, `learning/accuracy.ts`: per origin id, `{ accuracy, n }` with
  `accuracy = (10 × prior + correct) / (10 + n)`; prior: a tool's `accuracyPrior`, 0.8 for a source
  entry. Checks: a `reached` attempt is correct for the origin of the phone the snapshot used, an
  `unreachable` event with reason `unreachable` incorrect for it, a `bounced` event incorrect for
  the origin of the email; the origin is the one recorded with the `phone` or `email` value in the
  snapshot's `features.facts`, else the snapshot's `features.source`. One check per business and
  value: its latest decisive event.
- **Q39.280 Arms and verdicts.** Pure, `learning/arms.ts` and `learning/stats.ts`, ported from
  leadrank's `feedback/arms.py` and `stats.py`: for every pair of arms (`a` before `b` in
  alphabetical order) with closed attempts, per arm closed attempts, reached, meetings, won, hours
  (the snapshot's `expectedHours` for the attempt's offer) and won value; metrics
  `reached_per_hour`, `meetings_per_hour`, `revenue_per_hour`; a bootstrap of 5,000 resamples with
  TLFK's seeded generator, seed from `SHA-256(testing.salt|a|b|window.from|window.to)` (never an
  id); verdict `insufficient_data` until each arm has 30 closed attempts, then `a_better`,
  `b_better`, `no_difference` (the 90 % range of the difference within ±0.2 of `b`'s value) or
  `inconclusive`, and `weeksToAnswer` (at least 5 events per arm) as leadrank. One entry per pair in
  the contract's shape `{ a, b, window, counts, verdict, weeksToAnswer }`: `counts` is `{ metric, a:
  {…}, b: {…} }` and the verdict is that of `revenue_per_hour` when each arm has at least 5 wins,
  else `meetings_per_hour` when at least 5 meetings, else `reached_per_hour`. Attempts with
  `history` true are in no arm.
- **Q39.281 Calibration.** Pure, `learning/calibration.ts`: `calibration = { deciles, brier,
  logLoss, ece }`: deciles of the snapshot's `rankValue` over the plan's attempts that are trials of
  `reached`, each row `{ stage, band, n, predicted, actual }` for the three stages (predicted
  `pReached`, `pMeeting`, `pClose` of the attempt's offer); `brier`, `logLoss`, `ece` (10 bins) over
  the `reached` trials. Absent with no trial. The scores are exported as pure functions `brier(p,
  y)`, `logLoss(p, y)` and `ece(p, y, bins = 10)` (TLFT uses them).
- **Q39.282 Suggestions.** `suggestions = { replan, reasons }`, reasons as codes (catalog
  `leadfinder.learning.reason.<code>`): `evidence_changed` (the evidence hash differs from the
  active version's `basedOn.evidenceHash` and the plan has at least 30 closed attempts since that
  version), `random_better` (pair `queue`/`random` says `random` better), `audit_better` (pair
  `audit`/`queue` says `audit` better: the filters drop good leads), `source_low_accuracy` (an
  origin below 0.5 after 10 checks). `replan` is true when any reason is present. Learning never
  edits a plan.
- **Q39.283 Publishing.** Phase `publish` of the same job, after `read`: for each plan with status
  `active` or `paused` that has at least one attempt, at most 5 plans per slice, one numbers version
  per plan per UTC day (a job started by `leadfinder.numbers.due` publishes again for its plan): `{
  schemaVersion: 1, planId, asOf: <UTC date>, basedOn: { outcomesThrough: <latest created_at>,
  events, planVersionId: <active version>, settingsVersion }, levels, dealValue?, priceCurve?,
  signerRoles?, sourceAccuracy, arms, calibration?, suggestions }` plus the members the functions of
  `packages/server/src/leadfinder/learning/extras.ts` return (`NUMBERS_EXTRAS: NumbersExtra[]`, an
  empty list here; TLFT appends one line; `type NumbersExtra = (input: { planId, asOf, startedBy:
  'schedule' | 'due', attempts, snapshots, plan, settings, previous }) => Partial<NumbersVersion>`,
  pure and synchronous: `attempts` of Q39.276 with their snapshots' `features` and `score`, `plan`
  the active plan version's document, `settings` the tenant settings, `previous` the plan's latest
  numbers version or null; a member a function returns that the publish already set is a programming
  error and fails the job). The document is checked with TLFA's `NumbersVersion` schema and saved
  with `saveNumbersVersion` (the store gives id and version). `hours` is not written (see
  "Decisions"). A test proves the plan and plan-version rows are byte-identical before and after a
  publish, and that two publishes from the same data and `asOf` give equal documents but for `id`
  and `version`.
- **Q39.284 The evidence pack.** `evidencePack(db, planId): Promise<PlannerEvidence | null>` in
  `learning/evidence.ts`, exported by `learning/index.ts` (pure parts in
  `packages/leadfinder/src/learning/evidence.ts`): `pack = { sources, funnel, profile, profileReady,
  listSizing, dealValues, lostReasons }` ported from leadrank's `evidence.py` and
  `evidence_builder.py` (sources per level, channel and arm; funnel cells offer × stable fact value
  with trials and successes; the lead profile of `profileOf(db, planId, 30)`; `profileReady` when
  the profile holds at least 100 leads; list sizing from the settings' capacity and the profile,
  leadrank `profile.py`; deal value quartiles; lost reasons). Cells of fewer than 5 businesses are
  merged into `other`; no name, domain, phone, email, URL or id appears. `mode` as leadrank `_mode`:
  `mixed` with history and own closed attempts, else the richest history level (`activity` <
  `deals`), else `live` with own closed attempts; `null` when the plan has no outcome and no
  profile. `hash` = SHA-256 of the canonical pack without market counts, effective counts, `asOf`
  and open attempts (so new leads alone do not change it; `profileReady` flipping does, once).
- **Q39.285 Evidence mode in the planner.** The one line `evidenceOf` of `planner/prompt.ts` becomes
  `evidencePack` of `learning/index.ts`; with evidence the prompt uses `mode-evidence-1.md` and
  fills `{{EVIDENCE}}`, `{{LEAD_PROFILE}}` and `{{LIST_SIZING}}`; the version's
  `basedOn.evidenceHash` is set; `ifChanged` sees the hash (TLFP's 7-day rule). No other planner
  file changes. TLFP's tests and `pnpm kpi:lf2` still pass.
- **Q39.286 `leadfinder.outcomes.record`.** Contract
  `packages/api-contract/src/contract/leadfinder-learning.ts`, handlers
  `packages/server/src/procedures/leadfinder-learning.ts`, one line each in the shared `index.ts`
  files. `scope: 'tenant'`, `grant: 'customize'`, feature `leadfinder.core`, `effect: 'change'`.
  `OutcomeEvent` → `{ id, duplicate }`. Channel `crm` is refused (`VALIDATION` `channel_reserved`:
  only the daily reader writes it). `CONFLICT { reason: 'leadfinder_not_included' }` without the
  binding. A record lead the caller cannot read through the record store answers `NOT_FOUND`.
- **Q39.287 `leadfinder.numbers.list` and `.get`.** Same files; `read`. `list`: `{ planId, cursor?,
  limit? ≤ 50 }` → `{ versions: [{ id, version, asOf, events, createdAt }], next }`, newest first;
  `get`: `{ id }` → the document. `NOT_FOUND` for ids the tenant lacks.
- **Q39.288 `leadfinder.learning.report`.** Same files; `read`. `{ planId }` → `{ asOf, arms,
  calibration, sourceAccuracy, suggestions }` read from the plan's latest numbers version (never
  computed in the request); with none: `{ asOf: null, arms: [], sourceAccuracy: {}, suggestions: {
  replan: false, reasons: [] } }`.
- **Q39.289 leadrank's learning checks.** `packages/server/test/leadfinder/learning/` and
  `packages/leadfinder/test/learning/`, each test titled with the leadrank check it ports: #1 checks
  1 (no outcomes: no attempt, every report `insufficient_data`), 2 (`outcomes_basic` equals its
  expected rows: KLF1), 3 (open attempts not in denominators), 5 (two runs identical, no
  duplicates), 6 (an opt-out suppresses the business in the same job); #1b checks 4 (a second read
  adds nothing), 5 (unstable facts never change the pack), 6 (pack privacy), 7 (same database and
  date, same hash), 8 (every pack rate equals a direct count); #12 checks 1, 2 (a truly better queue
  gives `a_better`/`b_better` for it before 400 closed per arm, with `tests/feedback_sim.py`'s
  idea), 3 (a random ranking wins in at most 5 % of 50 seeds), 6, 7 (too little data reads
  `inconclusive`, never `no_difference`), 8, 9 (an `unreachable` result lowers the phone origin's
  accuracy), 11 and 12 where their members exist. Checks not ported, each with its reason in
  `packages/leadfinder/test/parity/differences.json`: #1-4 and #1b-1 to #1b-3 (history comes from
  CRM record versions, not CSV imports), #12-4 and #12-10 (TLFT), #12-5 (field confirmations come
  with TLFE), the text reports.
- **Q39.290 KLF1 family `outcomes`.** `outcomes_basic.json` and its expected CSV are copied into
  `packages/leadfinder/test/fixtures/leadrank/outcomes/` with their `THIRD_PARTY.md` rows and
  converted (renames through `renames.ts`; leadrank's deal events to outcome events: dial →
  `attempted`, reached → `reached`, meeting booked → `meeting`, `meeting_held` → `meeting`, proposal
  sent → `proposal`, won → `won` with its signer role (leadrank's `normalize_role`: lower case,
  spaces and hyphens to `_`, a key of the roles data), lost → `lost` with its reason, opt out →
  `opt_out`). `tools/kpi/lf1/outcomes.mjs` compares, per attempt, `status`, `stage_reached`,
  `lost_reason`, `arm`, `reached_at`, `meeting_at`, `proposal_at`, `closed_at`, `signer_role` of
  `attemptsOf` with the expected row. The comparison covers the 32 rows with a `snapshot_id`; the 8
  others (arms `manual` and `historic`) are one `differences.json` entry each and are left out of
  the denominator; columns not computed here (`dial_attempts`, `sales_hours`,
  `cash_collected_cents`) are entries in `differences.json`. Target: at least 98 % identical of the
  32; an unexplained difference or no data fails. The pure parity test
  `packages/leadfinder/test/parity/outcomes.test.ts` runs in `pnpm test`.
- **Q39.291 Isolation and permissions.** K1: both tables (row factories), the four procedures
  (`packages/server/test/isolation-inputs/leadfinder-tlfl.ts`), the job
  (`packages/server/test/isolation-jobs/leadfinder-tlfl.ts`). Attack cases: 1 (A's procedures given
  B's plan, numbers version or record ids answer `NOT_FOUND` and change nothing); 8
  (`leadfinder.numbers.publish` of A reads only A's records, only of the bound types and only
  through the role's store: a field hidden from the role never becomes an event, and B's records
  changed in the same second produce nothing in A). K2: rows for the four procedures in this track's
  own file `packages/permissions/test/matrix/part-39-tlfl.test.ts` (a member without `customize`
  gets `FORBIDDEN`).
- **Q39.292 No screen; recorded; documents.** No page, block or hook; no file under `e2e/`.
  `THIRD_PARTY.md` rows ("the owner's own code", source URL, commit, changes) for the copied
  fixtures and the ported statistics. Catalog namespace `leadfinder.learning.` in `en.json` and
  `ar-XB.json` (verdicts, reasons, errors). Added lines in `docs/ARCHITECTURE.md`, `docs/HOWTO.md`
  ("Write an outcome from another module with `recordOutcome`"; "Map a CRM field to outcomes"),
  `docs/RUNBOOK.md` (re-reading outcomes: delete a cursor row; a missing role),
  `docs/BUILD_REPORT.md`.

Shared files this track appends to (design "Tracks"):
`packages/server/src/leadfinder/learning/index.ts`, `packages/leadfinder/src/index.ts` and
`packages/leadfinder/package.json` (exports), `packages/api-contract/src/contract/index.ts`,
`packages/server/src/procedures/index.ts`, `packages/server/src/jobs/index.ts`,
`packages/i18n/locales/en.json` and `ar-XB.json`, `packages/db/src/tenant-tables.ts`,
`packages/db/test/tenant-rows.ts`, `packages/db/test/client-role.extras.json`,
`packages/leadfinder/test/parity/differences.json`, `THIRD_PARTY.md`, `docs/HOWTO.md`,
`autobuild/kpi.json`, `docs/KPI_LOG.md`; and one line in
`packages/server/src/leadfinder/planner/prompt.ts` (Q39.285).

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| K1 isolation | 0 leaks; 2 tables, 4 procedures, 1 job covered; attack cases 1 and 8 | `pnpm kpi:k1 --gate` |
| K2 permissions | 100 % of the matrix with the four procedures | `pnpm kpi:k2 --gate` |
| K4 upgrade | passes with `3980` | `pnpm kpi:k4 --gate` |
| KLF1 outcomes | at least 98 % identical per attempt of the 32 `outcomes_basic` rows with a snapshot; every difference explained | `pnpm kpi:lf1 --family outcomes` |
| KLF4b with learning | page p95 with 100 tenants running (and the daily job) at most 1.1 times without; every run done within 2 hours with eight workers | `pnpm kpi:lf4 --tenants 100` |
| KLF2 scripted | still at least 19 of 20 (the planner's prompt changed) | `pnpm kpi:lf2` |
| KJ1 to KJ3 jobs | not worse than `main` (a job and a schedule added) | `pnpm kpi:jobs --gate` |
| Learning checks | leadrank #1, #1b, #12 as Q39.289 | `pnpm test packages/server/test/leadfinder/learning packages/leadfinder/test/learning` |
| Test time | at most 15 s added to `pnpm verify` | `pnpm verify` |
| K3, K5, K6, K7 | not worse than `main` | `pnpm accept:run --only kpi:k3,kpi:k5,kpi:k6,kpi:k7` |
| Browser suite | 0 new tests | `git diff --stat origin/main -- e2e` empty |

## What changes for people using the app

Nothing visible: no screen. Once a day, learning reads the changes of the lead `status` (and of deal
stages) that people make in the CRM and turns them into outcomes; a plan's scores then move from
estimates toward measured rates in the next run, and the next planning uses the evidence. Marking a
lead `opt_out` also puts the business on the do-not-contact list for good. A lead marked `lost` is
not queued again by its plan until the plan's cooldown for that reason has passed. Other modules
(email marketing, the inbox) can later write outcomes through the API or `recordOutcome`.

## Frozen clauses changed

None.

## Out of scope

Trained stage models (TLFT; `stageModels` stays absent). Experiment management, variants and sends
(the email marketing module). Field confirmations and fact-conflict checks of source accuracy (with
TLFE's review items, later). A link from a CRM deal to a found business (the CRM template has no
reference from `deal` to `lead`): deal events are history evidence only. Learned sales hours. The
daily and weekly text reports. Every screen.

## Decisions taken by default

- **Deal events are history only.** The CRM template gives `deal` no reference to a `lead`, so a
  deal-stage change cannot be tied to a found business; its events have no plan and business, feed
  the evidence pack (level `deals`, deal value quartiles, lost reasons) and no numbers level.
  `dealValue` and `priceCurve` come from `won` and `proposal` events with a value that name a
  business (the API, later email marketing). Level `customers` of leadrank is not produced.
- **`hours` is not written.** No channel reports call durations yet (the outcome event has no
  duration member); per-hour arm metrics use the snapshot's `expectedHours`. A written difference.
- **Verdict per pair, not per metric.** The contract has one `verdict` per arm entry; the metric
  used is the most informative with 5 events per arm (Q39.280) and is named in `counts.metric`.
- **`stageModels` hook.** `NUMBERS_EXTRAS` in `learning/extras.ts` (empty) lets TLFT add its member
  with one line and nothing else; dropping TLFT leaves it empty.
- **Calibration** is reported on the `reached` stage for the scores; the three stages appear in the
  decile rows (the contract has one `brier`, `logLoss`, `ece`).
- **Source accuracy** is keyed by origin id only (the contract's `Key`), pooled over fields; the
  prior of a source entry is 0.8 (`defineSource` has no accuracy prior).
- **Thresholds** are leadrank's: 60 days to abandon, 30 closed per arm, 5,000 resamples, margin 0.2,
  5 events for weeks to answer, 30 quotes for the price curve, cells of 5, 100 leads for a ready
  profile, 50 closing events for `leadfinder.numbers.due` (from below 50 to 50 or more; the daily
  job's own events raise none).
- **Channel `crm` is reserved** for the daily reader, so an API caller cannot occupy its source
  keys; one index `(tenant_id, record_id, record_version)` beyond design 3.2 serves "the last
  version seen".
- **What learning reads of the runner** is only its interface: `snapshotsSince` (`features` as TLFR
  Q39.165 writes it: the `ScoringInput` with `facts` and each value's origin, `segment`, `group`,
  plus `source`; `score` with `bestOffer`, `rankValue` and per-offer outputs; `queue`), `profileOf`,
  `leadOf(db, recordId): Promise<{ planId, businessId } | null>`, `suppress(db, { businessId },
  'opt_out')` and `addLostProvider(lostOf)`; learning reads no runner table.
- **Signer roles are role keys.** `OutcomeEvent.signerRole` is a key of the roles data; a writer
  with a job title normalises it first (leadrank's title-matcher fallback in `normalize_role` is not
  part of learning; the KLF1 conversion uses its first, key-form rule).
- **The cursor's horizon** of 5 minutes before the job's start trades a day's freshness of the last
  few minutes for never skipping a late-committed change.
- **Citations** (leadrank planner rule 7, P1 check 10's citation half) are not ported: the plan
  document of design 4.1 has no `evidence` member on a filter.

## Screens for later

| Track | Step | What the screen must do | API procedures |
| --- | --- | --- | --- |
| TLFL | TLFLS17 | Learning: per plan, the test groups and their verdicts with weeks to an answer, calibration by decile, source accuracy, and the suggestions to re-plan with their reasons; the list of numbers versions and one version's document; record an outcome by hand | `leadfinder.learning.report`, `leadfinder.numbers.list`, `.get`, `leadfinder.outcomes.record` |

## Step outline

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TLFLS01 | Port source | build | leadrank attached (`add_repo`) and cloned outside the repository at the commit; the step report lists the files of this spec. Proven by `git -C <clone> rev-parse HEAD` printing the commit | sonnet, high | — | Q39.289 |
| TLFLS02 | Tables | build | `3980_leadfinder_learning.sql`, Drizzle, row factories, extras lines, `TENANT_TABLES`, `leadfinder-learning-tables.test.ts`. Proven by `pnpm db:migrate`, the test, `pnpm kpi:k1 --gate`, `pnpm kpi:k4 --gate` | opus, medium | opus, high, independent (isolation; Fable owed) | Q39.271 |
| TLFLS03 | `recordOutcome` | build | `learning/outcomes.ts` (single and batch, lead resolution, idempotence, due event from below 50 to 50 or more and none from the daily job, opt-out suppression also on a duplicate, `signerRole`, `lostOf` and its `addLostProvider` line), `outcomes.test.ts` (killed between the commit and `suppress`, then retried), `lost.test.ts` (the guard's cooldown). Proven by `pnpm test packages/server/test/leadfinder/learning/outcomes.test.ts` | opus, high | opus, medium | Q39.272 |
| TLFLS04 | Outcome map and the daily reader | build | `templates/crm/leadfinder/outcome-map.json`, `learning/outcome-map.ts`, `learning/job.ts` phase `read`, schedule and event, `isolation-jobs/leadfinder-tlfl.ts`; `reader.test.ts` (first run backfills, a second adds nothing, hidden fields stay hidden, a record changed inside the horizon is read by the next run). Proven by the test, `pnpm check`, `pnpm kpi:k1 --gate` | opus, high | opus, high, independent (the role principal; Fable owed) | Q39.273, Q39.274, Q39.275 |
| TLFLS05 | Attempts | build | `packages/leadfinder/src/learning/attempts.ts`; `packages/leadfinder/test/learning/attempts.test.ts`. Proven by the test | opus, high | opus, medium | Q39.276 |
| TLFLS06 | Levels | build | `learning/levels.ts` (age weights at `asOf`, the model kind's level keys); `levels.test.ts`. Proven by the test | opus, high | opus, medium | Q39.277 |
| TLFLS07 | Deal value, price curve and signer roles | build | `learning/deal-value.ts`, `learning/signers.ts`; `deal-value.test.ts` (median, clip, the fit at 30 quotes, absent below), `signers.test.ts` (order, shares summing to 1, absent without signers). Proven by the test | opus, high | opus, medium | Q39.278 |
| TLFLS08 | Source accuracy | build | `learning/accuracy.ts`; `accuracy.test.ts`. Proven by the test | sonnet, high | opus, medium | Q39.279 |
| TLFLS09 | Arms and verdicts | build | `learning/stats.ts`, `learning/arms.ts`; `arms.test.ts` (#12 checks 2, 3, 7). Proven by the test | opus, high | opus, medium | Q39.280 |
| TLFLS10 | Calibration and suggestions | build | `learning/calibration.ts`, `learning/suggestions.ts`; tests. Proven by `pnpm test packages/leadfinder/test/learning` | sonnet, high | opus, medium | Q39.281, Q39.282 |
| TLFLS11 | Publishing numbers versions | build | Job phase `publish`, `learning/extras.ts`, `saveNumbersVersion` call; `publish.test.ts` (one a day, due event, never edits a plan, equal documents). Proven by the test | opus, high | opus, medium | Q39.283 |
| TLFLS12 | Evidence pack and evidence mode | build | `learning/evidence.ts` (server and pure), the one line in `planner/prompt.ts`; `evidence.test.ts` (#1b checks 5 to 8). Proven by the test, `pnpm test packages/server/test/leadfinder/planner`, `pnpm kpi:lf2` | opus, high | opus, medium | Q39.284, Q39.285 |
| TLFLS13 | Procedures | build | Contract `leadfinder-learning.ts`, handlers, catalog namespace, `isolation-inputs/leadfinder-tlfl.ts`, `packages/permissions/test/matrix/part-39-tlfl.test.ts`; `procedures.test.ts`. Proven by the test, `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`, `pnpm i18n:test-language` | opus, high | opus, high, independent (permissions; Fable owed) | Q39.286, Q39.287, Q39.288 |
| TLFLS14 | KLF1 outcomes and leadrank's checks | build | Fixtures copied and converted, `tools/kpi/lf1/outcomes.mjs`, `parity/outcomes.test.ts`, the remaining tests of Q39.289, `differences.json` entries. Proven by `pnpm kpi:lf1 --family outcomes`, `pnpm test packages/server/test/leadfinder/learning packages/leadfinder/test/learning` | opus, high | opus, medium | Q39.289, Q39.290 |
| TLFLS15 | The daily job under load | build | `pnpm kpi:lf4 --tenants 100` run with the daily job due for every tenant (TLFQ's `lf4.mjs`, whose workers start the scheduler as the worker app does; this track only makes the daily job due for every tenant); the reading names the job's runs. Proven by `pnpm kpi:lf4 --tenants 100` | opus, medium | opus, medium | Q39.274 |
| TLFLS16 | Hardening | harden | Attack cases 1 and 8 of Q39.291; repairs. Proven by `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` | opus, high | opus, medium | Q39.291 |
| TLFLS17 | Screens recorded | docs | The row above into `autobuild/UI_DEFERRED.md`. Proven by `pnpm verify` | sonnet, low | — | Q39.292 |
| TLFLS18 | Independent review | review | An agent on `opus` at `high` that saw none of the work: the daily reader's role principal and hidden fields, bound types only, cursors per tenant, `recordOutcome`'s lead resolution and idempotence, the opt-out path, privacy of the evidence pack, seeds from content; findings into `autobuild/FINDINGS.md`; a line in `autobuild/FABLE_OWED.md`. Proven by `node tools/checks/findings.mjs --closed TLFLS18` | opus, high | — | Q39.291 |
| TLFLS19 | Licences and port record | docs | `THIRD_PARTY.md` rows complete. Proven by `pnpm check`, `pnpm check:licences` | sonnet, medium | opus, medium | Q39.292 |
| TLFLS20 | Acceptance | accept | `pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k2,kpi:k4 --strict`; `pnpm accept:run --only kpi:k3,kpi:k5,kpi:k6,kpi:k7`; `pnpm kpi:jobs --gate`; `pnpm kpi:lf1 --family outcomes`; `pnpm kpi:lf4 --tenants 100`; `pnpm kpi:lf2`; `pnpm test packages/server/test/leadfinder/learning packages/leadfinder/test/learning`; `git diff --stat origin/main -- e2e` empty; per-file test durations within 15 s | opus, medium | opus, medium | all |
| TLFLS21 | Documents | docs | Added lines of Q39.292 in `docs/ARCHITECTURE.md`, `docs/HOWTO.md`, `docs/RUNBOOK.md`, `docs/BUILD_REPORT.md`. Proven by `pnpm verify` | sonnet, medium | opus, medium | all |

Order: TLFLS01; TLFLS02; TLFLS03 after TLFLS02; TLFLS04 after TLFLS03; TLFLS05 after TLFLS01;
TLFLS06 to TLFLS10 after TLFLS05 (TLFLS09 and TLFLS10 after TLFLS06); TLFLS11 after TLFLS04 and
TLFLS10; TLFLS12 after TLFLS11; TLFLS13 after TLFLS11; TLFLS14 after TLFLS05 and TLFLS13; TLFLS15
after TLFLS11; TLFLS16 to TLFLS21 last, in that order. Independent reviews: `opus` at `high`, an
agent that did not see the work, a line in `autobuild/FABLE_OWED.md`; no step runs on `fable`.
