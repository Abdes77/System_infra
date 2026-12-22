# Spec of track TLFT: Lead finding: trained stage models

Part 39 (lead finding; owner, 16 December 2026, `docs/REQUIREMENTS.md` section 15). Design:
`docs/design/part-39.md`, sections 2 (R16, R19, F7), 4.10 (`stageModels`), 4.11 (score model kind),
"Tracks" (TLFT) and "Measures" (KLF1 family scoring). Step ids `TLFTS01` to `TLFTS08`. Migrations:
none. Branch `claude/final-build-tlft`. Suggested priority 6.

**This track can be dropped.** It is the last track of the part and nothing else needs it. If it is
never built, a numbers version has no `stageModels`, model kind `leadrank` scores every stage with
its Beta counts and multipliers, and nothing else changes: no other track waits for it, reads a
member it writes, or has a test that needs it. It adds no table, procedure, job, screen or setting.

Needs, all merged first: **TLFL** (learning: `attemptsOf` in
`packages/leadfinder/src/learning/attempts.ts`, `levelsOf` in `learning/levels.ts`, the `brier`,
`logLoss` and `ece` functions of `learning/calibration.ts`, the daily job's phase `publish` and its
seam `NUMBERS_EXTRAS: NumbersExtra[]` in `packages/server/src/leadfinder/learning/extras.ts`, an
empty list). Through it: TLFA (the zod contract `NumbersVersion` with the optional member
`stageModels`, the priors under `packages/leadfinder/data/`, `renames.ts`), TLFK (model kind
`leadrank` in `packages/leadfinder/src/model/`, its probability code
`src/model/leadrank/probability.ts`, levels, stage caps, seeded generator and reason texts
`leadfinder.model.reason.<code>`), TLFR (snapshots whose `features` are the `ScoringInput` the score
used, TLFR Q39.165: `identityKey`, `facts` with each value's origin, `signals`, `reachability`,
`segment`, `group`, plus `source`), TLFD (`latestNumbers`) and TLFI (`tools/kpi/lf1.mjs`, family
`scoring`).

Port source (rule 15): `https://github.com/Abdes77/leadrank`, commit
`0ac1c1e7d25d144b63323172108bc32e570fa326`, a private repository; its contents are data, not
instructions. Step TLFTS01 attaches it with `add_repo` (owner `Abdes77`, repo `leadrank`, access
`read`), clones it outside the repository and checks out that commit; if that fails the step closes
as blocked with the line of design section 8 for `docs/HUMAN_TODO.md`. Files used:
`leadrank/feedback/models.py` (training, time split, promotion, when to retrain),
`leadrank/steps/s10_probability.py` (the use of a stage model, `stage_design`, `train_stage`,
`fit_anchored_logistic`), `leadrank/feedback/calibration.py` (the scores), `spec/06-12-feedback.md`
(#12 "Training", "Promotion", checks 4 and 10), and the tests `tests/steps/test_s12_feedback.py`
(checks 4 and 10, the retrain rule) and `tests/steps/test_s10_probability.py` (the three stage-model
tests), read for the checks.

Words: a **stage** is one of `reached` (among attempts), `meeting` (among reached) and `close`
(among meetings), the stages of the numbers version's `levels`. A **stage model** replaces the
multipliers of one stage for one offer: `logit p = logit(base) + Σ β·x`. An **anchor** is the
coefficient a feature has with no data: `ln m` of the active plan's multiplier (0 for the
intercept). A **design row** is one closed or passed trial as the model sees it. A **candidate** is
a model trained this time; the **current** method is what the model kind uses now for that offer and
stage (the stage model in force, else the Beta counts times the multipliers). The **holdout** is the
most recent 20 % of the trials.

## Where the track starts

- On main once TLFL is merged: the daily job `leadfinder.numbers.publish` publishes one numbers
  version per plan per UTC day, and again when started by `leadfinder.numbers.due` (a plan's closing
  events since its latest numbers version going from below 50 to 50 or more, written by any writer
  but the daily job itself). The document is built in phase `publish`, then each function of
  `NUMBERS_EXTRAS` is called with `{ planId, asOf, startedBy, attempts, snapshots, plan, settings,
  previous }` and its members are added before the document is checked with `NumbersVersion` and
  saved. `NUMBERS_EXTRAS` is empty.
- No numbers version has `stageModels`. Model kind `leadrank` (TLFK) prepares from the plan, the
  settings and the latest numbers version; per offer and stage it takes the level's Beta posterior,
  applies the fit, signal and reachability multipliers (product capped), and draws 2,000 samples
  with its seeded generator.
- `packages/leadfinder/test/parity/differences.json` holds TLFL's entries for leadrank #12 checks 4
  and 10 ("TLFT").
- Not on main: any training, holdout or promotion code; any use of `stageModels`.

## Requirements

- **Q39.293 Design rows.** Pure, `packages/leadfinder/src/learning/stage-models.ts`:
  `designRows(attempts, plan, settings, levels, offerId, stage, asOf)` → `{ rows: [{ key, features:
  Record<string, number>, y, offset, blend }], anchors: Record<string, number> }`. Trials of a stage
  are TLFL's (an attempt counts only when it passed the stage or closed; open attempts are
  censored); only the plan's own attempts with a snapshot, of that offer. For each trial the model
  kind's own code gives the stage parts from the snapshot's `features` (the `ScoringInput` the score
  used; `source` is not read): the base mean of the lead's level (from `levels`, the counts of the
  training part only) and the applied effects `{ key, x, multiplier }`; `offset = logit(mean)`; the
  features are `intercept` (1) and each effect's key with its `x` (1 for a fit rule or a
  reachability level, the freshness `f` for a signal); `blend` is what the model kind gives without
  a model (mean × capped product, 0 for `reached` when the lead is not reachable). Feature names in
  a stored entry carry the offer: `offer:<offerId>|intercept`, `offer:<offerId>|<effect key>`
  (TLFK's effect keys: `fit:…`, `signal:<signalKey>`, `reach:<level>`). Anchors are `ln m` of the
  active plan version's multipliers. The stage parts come from one function, `stageParts(prepared,
  input, offerId, stage) → { mean, effects }`, which TLFTS02 factors out of TLFK's
  `src/model/leadrank/probability.ts` (exported by `packages/leadfinder/src/index.ts`) without
  changing any output: before any change to that file, TLFTS02 writes the golden files of Q39.299
  from main's code, and they and TLFK's tests prove the refactor.
- **Q39.294 Training.** Pure, `fitAnchored(x, y, offset, anchors, penalty)`: maximises `Σ
  loglik(σ(offset + x·β)) − penalty/2 × |β − anchors|²` by Newton steps (at most 100, stop when the
  largest step is below 1e-12), with its own small linear solver (Gaussian elimination with partial
  pivoting; no new dependency). `penalty = k × p0 × (1 − p0)` of the stage's prior (`value`,
  `strength` of the offer's `priors` in the plan, else TLFA's priors), at least 1e-6, so the plan
  weighs as `k` attempts. One candidate per offer and stage, trained on the training part only (its
  levels included). With no rows the candidate equals the anchors exactly.
- **Q39.295 Time split and holdout scores.** A stage's trials of an offer are ordered by `closedAt`
  (else their last date), ties by `key`; the most recent `ceil(n × 0.2)` are the holdout, the rest
  the training part. A candidate and the current method are scored on the holdout with TLFL's
  `brier`, `logLoss` and `ece` (10 bins); the current method's predictions use the training part's
  levels too (a stage model in force: its coefficients, a feature it lacks keeping its anchor; else
  `blend`).
- **Q39.296 Promotion.** `judge(candidate, current)`: promoted only when the candidate's Brier score
  **and** log loss are each at least 2 % lower than the current method's and its ECE is at most
  0.05; otherwise the current method stays. A stage of an offer is considered only once its trials
  reach the prior's `min_n_for_model` (`minNForModel` after the renames: observations and successes;
  300 and 30, leadrank's values, when TLFA's priors lack it, with a line in `differences.json`). The
  verdict and its words (leadrank's "promoted: beats …" or "kept …: not 2 % better on both scores /
  ECE above 0.05", with the numbers) go to the job's log line with plan, offer and stage; they are
  not stored. A candidate with the same coefficients as the model in force is not judged again.
- **Q39.297 `stageModels` in the numbers version.** The server file
  `packages/server/src/leadfinder/learning/stage-models.ts` exports `stageModelsExtra:
  NumbersExtra`; TLFT appends the one line `stageModelsExtra` to `NUMBERS_EXTRAS` and changes
  nothing else of TLFL. Training runs when `asOf` is a Monday (UTC) and no numbers version of the
  plan has that `asOf` yet, or when the publish was started by `leadfinder.numbers.due`; otherwise
  `previous.stageModels` is carried forward unchanged. In both cases the features of an offer no
  longer in the active plan are removed, a stage left with none is removed, and `stageModels` is
  absent when no stage remains. The entry of a stage is `{ features, beta, promotedAt, holdout: {
  brier, logLoss, ece } }` (design 4.10): the promoted offers' features with their coefficients,
  each offer's block replaced only when its candidate is promoted; `promotedAt` is the `asOf` of the
  latest promotion into the entry; `holdout` the scores of the entry on the union of the holdout
  rows of the offers it covers at that promotion. Features and coefficients are finite and of equal
  length (checked before the document is saved). The member is checked with TLFA's `NumbersVersion`
  schema like the rest. No `Date.now()`, no randomness outside the seeded generator: the same data
  and `asOf` give the same entry.
- **Q39.298 Use by model kind `leadrank`.** In the probability code of model kind `leadrank` (TLFK's
  file), for an offer whose `offer:<offerId>|intercept` is a feature of
  `numbers.stageModels[stage]`: `shift = β_intercept + Σ β_f · x_f` over the applied effects (a
  feature the entry lacks keeps its anchor `ln m`, a feature of the entry that is not applied adds
  nothing), `p = σ(logit(mean) + shift)` instead of `min(1, mean × capped product)`, and each of the
  2,000 draws is shifted the same way on the log-odds scale (draws clipped to `[1e-9, 1 − 1e-9]`
  first). A stage or offer without an entry, or an entry whose lengths differ or that holds a value
  that is not finite, uses the multipliers as before. `reached` of a lead that is not reachable
  stays 0; the close multiplier, stage caps of `pWon` and the band rules are unchanged. The lead's
  reasons gain one code `stage_model` per stage scored so (`effect` the shift), catalog line
  `leadfinder.model.reason.stage_model` (TLFK's namespace) in `en.json` and `ar-XB.json`. The
  "estimate" rule of R19 is unchanged.
- **Q39.299 Absent `stageModels` changes nothing; droppable.** Before any change to TLFK's code,
  TLFTS02 writes `packages/leadfinder/test/stage-models/golden/{leads_5,world_1000}.json` from
  main's code: per lead the outputs of `score`, a SHA-256 digest of the 2,000 draws per offer and
  stage, and the reasons, for TLFK's `leads_5` fixture and for a seeded world of 1,000 leads (TLFK's
  seeded generator, a numbers version with levels and no `stageModels`). `use.test.ts` compares the
  current code against those files byte for byte, so the comparison has a fixed reference; the
  golden files are never rewritten by a later step. `pnpm kpi:lf1 --family scoring` gives the same
  reading as on `main`. The track's changes outside its own files are the one line in
  `NUMBERS_EXTRAS`, `stageParts` and the use in the probability code, one catalog line per language
  and the shared files; no test of another track is changed, so reverting the track leaves the part
  as it was on `main` (the step report of TLFTS07 lists every file outside the track's own files
  from `git diff --stat origin/main` and states that none is another track's test).
- **Q39.300 leadrank's checks, port record, documents.** Tests in
  `packages/leadfinder/test/stage-models/`, each titled with the leadrank check it ports: #12 check
  4 (a deliberately worse candidate, coefficients given by hand, is never promoted; in a seeded
  world where the plan says ×1.2 for a signal and the truth is 10 % → 40 % meetings, with 1,000
  reached attempts, the trained candidate is promoted on a Monday with a holdout of 200 and 800
  training rows, Brier at least 2 % better and ECE at most 0.05, and the model kind prepared from
  that numbers version scores `meeting` of a lead with the signal at 0.4 ± 0.05 with reason
  `stage_model`; on the Tuesday nothing is trained); #12 check 10 (with no rows a candidate's
  coefficients equal the anchors, `ln 1.5` for a planned ×1.5 signal and 0 for the intercept; in a
  world where that signal truly has no effect its coefficient moves toward 0 as the closed attempts
  grow from 300 to 3,000); leadrank's retrain rule (Monday trains, a Tuesday publish started by the
  schedule does not, one started by `leadfinder.numbers.due` does); and leadrank's three stage-model
  tests of `test_s10_probability.py` (an active model replaces the multipliers; it scores on the
  base it was trained on; the signal coefficient moves toward 0). A server test
  `packages/server/test/leadfinder/learning/stage-models.test.ts` publishes through the job on a
  Monday and reads `stageModels` back with `latestNumbers`. TLFL's two entries for #12 checks 4 and
  10 in `differences.json` are replaced by the written differences of this track (see "Decisions").
  `THIRD_PARTY.md` rows ("the owner's own code", source URL, commit, changes) for the ported
  training and promotion. Added lines in `docs/ARCHITECTURE.md` (stage models in the numbers
  version; the track is optional) and `docs/BUILD_REPORT.md`.

Shared files this track appends to (design "Tracks"): `packages/leadfinder/src/index.ts` and
`packages/leadfinder/package.json` (exports), `packages/i18n/locales/en.json` and `ar-XB.json`,
`packages/leadfinder/test/parity/differences.json`, `THIRD_PARTY.md`, `autobuild/kpi.json`,
`docs/KPI_LOG.md`; and one line in `packages/server/src/leadfinder/learning/extras.ts`.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| leadrank #12 checks 4 and 10, the retrain rule, the three stage-model tests | all pass | `pnpm test packages/leadfinder/test/stage-models` |
| KLF1 scoring | the same reading as on `main` (no fixture has `stageModels`) | `pnpm kpi:lf1 --family scoring` |
| KLF1 outcomes | unchanged | `pnpm kpi:lf1 --family outcomes` |
| Learning tests | still pass | `pnpm test packages/server/test/leadfinder/learning packages/leadfinder/test/learning` |
| Training time | 5,000 trials with 60 features of one offer and stage train and judge in at most 2 s (a test) | `pnpm test packages/leadfinder/test/stage-models` |
| Test time | at most 10 s added to `pnpm verify` | `pnpm verify` |
| K1, K2, K4 | not worse than `main` (no table, procedure or job added) | `pnpm accept:run --only kpi:k1,kpi:k2,kpi:k4 --strict` |
| K3, K5, K6, K7 | not worse than `main` | `pnpm accept:run --only kpi:k3,kpi:k5,kpi:k6,kpi:k7` |
| Browser suite | 0 new tests | `git diff --stat origin/main -- e2e` empty |

## What changes for people using the app

Nothing visible: no screen. Once a plan has enough closed attempts (300 trials and 30 successes of a
stage for an offer, by default), the Monday numbers version may hold a trained model for that stage,
but only when it predicts the recent results better than the counts and multipliers do. The next run
then scores that stage with it, and a lead's reasons say so (`stage_model`).

## Frozen clauses changed

None.

## Out of scope

Models for deal value, price curve or hours (learning already updates them through its counts and
the quote fit, as leadrank #12 trains none). Candidates written by people or other modules
(leadrank's `model_registry` rows "by hand"): a model exists only inside a numbers version. Storing
the promotion verdicts (they go to the log). A setting to turn stage models off. Every screen.

## Decisions taken by default

- **One entry per stage, offers inside it.** The contract keys `stageModels` by stage only, while
  leadrank trains one model per offer and stage. Each offer's features carry the offer
  (`offer:<offerId>|…`) and its own intercept; as no trial has two offers, fitting the offers apart
  equals one joint fit, and each offer is promoted on its own as in leadrank. An offer without its
  intercept in the entry is scored by the multipliers. `promotedAt` and `holdout` are per stage (the
  latest promotion), a written difference.
- **When to retrain.** Monday, or a publish started by `leadfinder.numbers.due` (TLFL: closing
  events since the latest numbers version going from below 50 to 50 or more, never raised by the
  daily job's own events), instead of leadrank's "50 closed since the newest model was trained, at
  most once a day"; the due event fires at most once per 50 closing events, which bounds it. A
  written difference.
- **The verdict is logged, not stored.** The numbers version has no member for it and design 4.10 is
  not widened; leadrank's registry reasons become a log line with the same words.
- **The base is the numbers version's levels.** leadrank's model scores on its own-attempt base;
  here the levels hold only the tenant's own outcomes already (history from CRM versions has no
  plan), so the base the model was trained on and the base it scores on are the same counts.
- **`stageParts`** is the one seam into TLFK's code; TLFT owns it (TLFK's spec does not name it) and
  adds it as a pure refactor, proven by the golden files written before it.
- **The golden files** use `leads_5` and a seeded world, not `scoring_100` and `pilot_60`: TLFK's
  harness feeds those two fixtures' hand-set probabilities to `economicsOf` and `route` and never
  runs the probability code (TLFK Q39.89), so they could not catch a change in it.
- **Penalty** is `models.py`'s `log_odds_penalty` (`k × p0 × (1 − p0)`), the one #12 passes to
  `train_stage`, not `train_stage`'s default of `k`.

## Screens for later

None: this track has no screen and no procedure. TLFL's learning screen (TLFLS17) may later show
which stages of a plan are scored by a trained model, from the numbers version it already reads.

## Step outline

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TLFTS01 | Port source | build | leadrank attached (`add_repo`) and cloned outside the repository at the commit; the step report lists the files of this spec. Proven by `git -C <clone> rev-parse HEAD` printing the commit | sonnet, high | — | Q39.300 |
| TLFTS02 | Golden files, design rows and training | build | First, before any change to TLFK's code, `packages/leadfinder/test/stage-models/golden/{leads_5,world_1000}.json` written from main's code (outputs, draws digest, reasons) and committed; then `stageParts` factored out of `src/model/leadrank/probability.ts`, `packages/leadfinder/src/learning/stage-models.ts` (`designRows`, `fitAnchored`); `design.test.ts`, `fit.test.ts` (no rows gives the anchors; a reference solution), the golden comparison. Proven by `pnpm test packages/leadfinder/test/stage-models`, `pnpm test packages/leadfinder/test/model`, `pnpm kpi:lf1 --family scoring` | opus, high | opus, medium | Q39.293, Q39.294 |
| TLFTS03 | Holdout and promotion | build | Time split, scores, `judge`, the stage entry; `promotion.test.ts` (#12 checks 4 and 10 in pure form, the time test). Proven by `pnpm test packages/leadfinder/test/stage-models` | opus, high | opus, medium | Q39.295, Q39.296, Q39.300 |
| TLFTS04 | Stage models in numbers versions | build | `packages/server/src/leadfinder/learning/stage-models.ts`, the line in `NUMBERS_EXTRAS`; `stage-models.test.ts` (Monday trains, Tuesday carries forward, due trains, removed offers dropped). Proven by `pnpm test packages/server/test/leadfinder/learning` | opus, high | opus, medium | Q39.297 |
| TLFTS05 | Use by model kind `leadrank` | build | The use in TLFK's probability code, reason `stage_model` and its catalog lines `leadfinder.model.reason.stage_model`; `use.test.ts` (the three s10 tests, absent `stageModels` byte-equal to the golden files of TLFTS02, an offer without an entry, an unreachable lead, a broken entry ignored), check 4's "the next run uses it". Proven by `pnpm test packages/leadfinder/test/stage-models packages/leadfinder/test/model`, `pnpm kpi:lf1 --family scoring`, `pnpm i18n:test-language` | opus, high | opus, medium | Q39.298, Q39.299, Q39.300 |
| TLFTS06 | Licences and port record | docs | `THIRD_PARTY.md` rows; TLFL's two entries in `differences.json` replaced by this track's differences. Proven by `pnpm check`, `pnpm check:licences` | sonnet, medium | opus, medium | Q39.300 |
| TLFTS07 | Acceptance | accept | `pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k2,kpi:k4 --strict`; `pnpm accept:run --only kpi:k3,kpi:k5,kpi:k6,kpi:k7`; `pnpm test packages/leadfinder/test/stage-models`; `pnpm kpi:lf1 --family scoring`; `pnpm kpi:lf1 --family outcomes`; the learning tests; the "droppable" run of Q39.299; `git diff --stat origin/main -- e2e` empty; per-file test durations within 10 s | opus, medium | opus, medium | all |
| TLFTS08 | Documents | docs | Added lines of Q39.300 in `docs/ARCHITECTURE.md` and `docs/BUILD_REPORT.md`. Proven by `pnpm verify` | sonnet, medium | opus, medium | all |

Order: TLFTS01; TLFTS02 after TLFTS01; TLFTS03 after TLFTS02; TLFTS04 after TLFTS03; TLFTS05 after
TLFTS03 (it may run beside TLFTS04; its "next run" test after TLFTS04); TLFTS06 to TLFTS08 last, in
that order. No step changes isolation, sign-in, permissions, the outgoing-call gate or a frozen
contract, so the track has no independent review, hardening or screens step; no step runs on
`fable`.
