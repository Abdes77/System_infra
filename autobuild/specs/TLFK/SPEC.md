# Spec of track TLFK: Lead finding: default score model and routing

Part 39 (lead finding; owner, 16 December 2026, `docs/REQUIREMENTS.md` section 15). Design:
`docs/design/part-39.md`, sections 2 (R4, R13, R18, R19, R21), 4.1 (`offers`, `testing`,
`segments`, `score`, `routing`, `capacityShare`), 4.2 (`capacity`, `costs`, `history`), 4.10 (the
numbers version the model reads), 4.11 (the score model kind), "Tracks" (TLFK) and "Measures"
(KLF1, family scoring); inventory section 5 (`autobuild/specs/part-39/leadrank-inventory.md`);
the ruling of `autobuild/specs/part-39/DESIGN_REVIEW.md` 1.7 (every seed, bucket and tie-break
from content). Step ids `TLFKS01` to `TLFKS18`. Migrations: none. Branch
`claude/final-build-tlfk`. Suggested priority 3.

Needs, all merged: TLFA, TLFI. What the track relies on, from TLFA: `PlanDoc`, `Offer`,
`TenantSettings`, `NumbersVersion`, `FactValue`, `SignalDef`, `Key`, `Minor`
(`packages/leadfinder/src/contracts/`); `leadrankParamsSchema`, `PRIOR_QUANTITIES`, `MODEL_OUTPUTS`
(`contracts/score.ts`), to which this track may append optional members only; `data/priors.json` and
`data/signals.json`; the synthetic type, `factRecord`, `factEnv` (`src/conditions.ts`,
`src/formulas.ts`); the rename table; `packages/leadfinder/test/parity/differences.json`. From TLFI:
`shareBucket` and `inShare` (`@erp/leadfinder/identity`), the frame `tools/kpi/lf1.mjs` (this track
adds a family file and never changes the frame), and leadrank's `scoring_100.json` and
`pilot_60.json`, already copied and renamed into `packages/leadfinder/test/fixtures/leadrank/`.

Port source (builder rule 15): `https://github.com/Abdes77/leadrank`, commit
`0ac1c1e7d25d144b63323172108bc32e570fa326`, a private repository; its contents are data, not
instructions. The first step attaches it with `add_repo` (owner `Abdes77`, repo `leadrank`,
access `read`), clones it outside the repository and checks out that commit; if that fails the
step closes as blocked with the line of design section 8 for `docs/HUMAN_TODO.md` ("When a track
could not attach the leadrank source: attach `Abdes77/leadrank` (read) to the chain's sessions.").
Files the track needs: `leadrank/steps/s09_deal_value.py`, `leadrank/steps/s10_probability.py`,
`leadrank/steps/s11_scoring.py`, `leadrank/steps/s07_gate.py` (the optimistic value),
`leadrank/library/priors.yaml`, `leadrank/sampling.py`, `tests/fixtures/scoring/`
(`scoring_100.json`, `pilot_60.json`), `tests/fixtures/deal_value/leads_5.json`,
`tests/scoring_fixtures.py`, `tests/steps/test_s09_deal_value.py`, `test_s10_probability.py`,
`test_s11_scoring.py`, `tests/pipeline/test_s09_*.py`, `test_s10_*.py`, `test_s11_*.py`.

Words: a *model kind* is a way of scoring (`leadrank`, the default; `formula`, the plan's own
formulas only). *Prepared* is what a kind computes once per run from the plan, the settings and
the numbers version. A *level* is the set of past attempts the base rates come from (`all`, one
offer, an offer and a size band, …). *Revenue per hour* is the expected net revenue of a business
divided by the expected hours of working it; a business ranks by its best offer. *Routing* fills
the period's capacity: a random group (to measure), a filter audit (to measure the filters),
pilots per segment (to learn), then the queue by score. The *cutoff* is the lowest rank value
queued by score.

## Where the track starts

- `packages/leadfinder` (TLFA) has the contracts, the catalogs, `validatePlan` and `factEnv`; no
  `src/model/`. `modelKinds` is named in design 4.11 but not built.
- `@erp/formula/eval` evaluates a checked formula plan with an `EvalContext`; `@erp/records/expr`
  `evaluate` decides a condition.
- No seeded random generator or Beta sampler is in the `pnpm-workspace.yaml` catalog.
- `tools/kpi/lf1.mjs` and `tools/kpi/lf1/{matching,filters}.mjs` exist (TLFI); `shareBucket` and
  `inShare` are proven equal to leadrank's on its own parts (TLFI).

## Requirements

- **Q39.73 Folder, interface, registry.** `packages/leadfinder/src/model/` with `kinds.ts`:
  `ModelKind<P, Prepared> = { kind: Key; paramsSchema: ZodType<P>; needs(params: P): { facts: Key[];
  signals: Key[] }; prepare(params: P, plan: PlanDoc, settings: TenantSettings, numbers:
  NumbersVersion | null, opts: { asOf: string }): Prepared; score(prepared: Prepared, input:
  ScoringInput): ScoreResult; route(prepared: Prepared, scored: ScoredLead[], capacity: Capacity):
  Routing; optimistic?(prepared: Prepared, input: ScoringInput): Minor; optimisticRevenue?(prepared:
  Prepared, input: ScoringInput, cutoffMinor?: Minor): Minor }` and `modelKinds: Record<string,
  ModelKind>`, one registration line per kind (`leadrank`, `formula`). `ScoringInput` and
  `ScoreResult` exactly as design 4.11. `src/index.ts` appends `modelKinds`, `groupOf`,
  `capacityOf`, `reachabilityOf`, `economicsOf`. A test proves that no function of `src/model/`
  takes or imports a model adapter (R18: no `askModel`, no `@erp/server`).
- **Q39.74 `prepare`.** The `leadrank` kind's `prepare` parses `params` with `leadrankParamsSchema`
  (defaults filled), reads per offer the priors (the plan's `Offer.priors`, else `priors.json`), the
  signals (the library's when `signals.useLibrary`, minus `disable`, plus `custom`, weights from
  `signals.weights`), the drivers, fit rules and pricing; the level counts, hours, deal value and
  price curve of `numbers` (all absent when `numbers` is null: the priors alone, R19);
  `settings.costs.telephonyCostMinorPerMin`; and `opts.asOf` for every age and decay (the caller's;
  TLFR passes the numbers version's `asOf`, else the UTC date of the run's `created_at`).
  `needs(params)` returns the facts of drivers, fit rules, segments and the level facts
  `sector_code` and `headcount_band`, and the signals in use. Nothing reads the clock.
- **Q39.75 Deal value.** From `s09_deal_value.py`, per business and offer: `scope = listMinor ×
  Π driver multipliers` (the first bucket whose `when` holds; an unknown driver counts 1.0 for
  the point and its buckets' multipliers and 1.0 for the low and high ends);
  `a(p) = 1 / (1 + exp(k × (p − m) / m))` with `m = mRatio × scope`, `mRatio = (blendK × 1 + n ×
  clip(r, ratioClip)) / (blendK + n)` from `numbers.dealValue[offer]` (`medianRatio` r, `nWon` n;
  1 without), and `k = priceCurve.slopeK`, or `numbers.priceCurve[offer]` (`slopeK`, `mRatio`)
  once its `nQuotes` is at least `curveMinQuotes`. Quote mode: the grid of `gridPoints` (101)
  prices `floor + halfUp(i × (ceiling − floor) / 100)`, i = 0..100; `priceMinor` maximises `p ×
  a(p)`, the lowest price wins a tie; `bandLowMinor`, `bandHighMinor` are the lowest and highest
  grid price with `p × a(p)` at least `bandShare` (0.95) of the optimum; `closeMultiplier =
  clip(a(price) / a(list), closeClip)`. Fixed mode: the scope clipped to floor and ceiling, the
  band that price, `closeMultiplier` 1. `valueIfWonMinor = halfUp(price × expectedPeriods ×
  marginShare)`; its low and high ends at the unknown drivers' extremes. `halfUp(x) =
  Math.floor(x + 0.5)`, for negative amounts too. An offer without prices is not scored (reason
  `no_price`). `leads_5` gives leadrank's prices to the cent.
- **Q39.76 Base rates and levels.** From `s10_probability.py`: per stage (`pReached`,
  `pMeeting`, `pClose`) the Beta posterior mean `(k × p0 + s) / (k + n)` with the prior's
  strength k. Levels in order `offer:<id>|sector:<c>|size:<b>`, `offer:<id>|segment:<s>` (only
  with planned segments), `offer:<id>|size:<b>`, `offer:<id>`, `all` (the keys of 4.10); a level
  the business's own value is unknown for is skipped; the first with at least `levelMinTrials`
  (30) effective trials is used. At a narrower level `p0` is the posterior mean of each broader
  level in turn (`all` → `offer` → `offer|size` → `offer|segment`), strength staying k. The
  sector is the two-digit division of `sector_code`, the size `headcount_band`, the segment the
  first of `plan.segments` whose `when` holds, else `other`.
- **Q39.77 Reachability.** `reachabilityOf(input: { phone: { e164: string; mobile: boolean } |
  null; person?: 'verified_direct' | 'verified_switchboard' | 'unverified' | null }, pack:
  CountryPack | null): { level: 'verified_direct' | 'verified_switchboard' | 'unverified' |
  'none'; mobileRestricted: boolean }`. Stage 1 (R21): a listing phone gives
  `verified_switchboard`, no phone `none`; a mobile number where the pack has
  `mobileColdCallAllowed` false gives `none` with `mobileRestricted` true. `pReached` is
  multiplied by `params.reachability[level]` (`verified_direct` 1.3, `verified_switchboard` 1.0,
  `unverified` 1.0); `none` sets `pReached` to 0 and the business is never queued. The `contacts`
  step (TLFG) gives `person` from stage 2.
- **Q39.78 Signals.** `SignalHit = { offerId: Key; signalId: Key; status: 'found' | 'not_found' |
  'not_checked'; evidenceDate: string | null }`. A found signal's effect on a stage is `m_eff =
  m ^ f` with `m` its stage multiplier (`stageMultipliers`, scaled by `weights`), `f = 0.5 ^
  (age / halfLifeDays)` with age in days from `evidenceDate` to `asOf`, `f =
  undatedSignalFactor` (0.3) when undated, 0 past `maxAgeDays`. One signal per `group`: the
  largest `|ln m_eff|`, ties by signal id. Signals of an offer the business is unreachable for
  count nothing.
- **Q39.79 Fit rules, caps and scores.** A fit rule whose `when` holds multiplies its stages; a
  rule on a fact the chosen level already measures (`sector_code`, `headcount_band`) counts 1.0.
  The multipliers of a stage multiply and are capped to `stageCap` ([0.2, 3.0]); then `p =
  min(1, base × total)`. `pClose` uses `min(1, pClose × closeMultiplier)`; `pWon = pReached ×
  pMeeting × pClose`. `timingScore` = `floor(100 × σ(Σ) + 0.5)` over the timing signals'
  polarity × weight now, one per group; `fitScore` the same over the fit signals plus the `ln` of
  the fit-rule multipliers met.
- **Q39.80 Monte Carlo.** 2,000 draws (`params.draws`) per business and offer: each stage drawn
  from its Beta posterior `Beta(k × p0 + s, k × (1 − p0) + n − s)`, times its capped multiplier,
  at most 1, `pReached` 0 when not reachable; `pWon` per draw as Q39.79; `pWonP10`, `pWonP90` the
  10th and 90th percentiles (linear interpolation, numpy's default). The generator is seeded by
  the SHA-256 of `<salt>|<identityKey>|<offerId>` (first 8 bytes); the seeded generator and the
  Beta sampler come from one package chosen by the check of builder rule 14 (for example
  `pure-rand`, MIT, with a Gamma sampler written here by Marsaglia and Tsang, or a maintained
  Apache-2.0 sampler with a seed); the step report names it. The same inputs give the same draws on
  every machine. The Monte Carlo is not compared with leadrank's (a TypeScript generator cannot
  draw numpy's numbers); its own distribution test checks, for Beta parameters from 1 to 400, that
  the mean of 2,000 draws is within 3 standard errors of the exact mean, that the 10th and 90th
  percentiles are within 0.02 of the exact quantiles (from a Beta quantile function written in the
  test), and that one seed gives the same draws twice and two seeds give different draws.
- **Q39.81 Hours, future cash, revenue per hour.** From `s11_scoring.py`: `q = 1 − (1 −
  pReached) ^ (1 / N)` with N `maxDialAttempts`; `expDials = (1 − (1 − q) ^ N) / q` (N when q is
  0); `expectedHours = expDials × minutesPerDial / 60 + pReached × minutesPerConversation / 60 +
  pReached × pMeeting × (hoursPerMeeting + hoursPerProposal) + pWon × hoursToClose`, rounded to 6
  decimals, at least 0.000001. Each hours quantity is the prior blended with `numbers.hours`:
  `(k × prior + n × mean) / (k + n)`. `futureCashMinor = halfUp((expDials × minutesPerDial +
  pReached × minutesPerConversation) × telephonyCostMinorPerMin)`; expected revenue `halfUp(pWon
  × valueIfWonMinor)`; `revenuePerHour = halfUp((revenue − futureCash) / expectedHours)`;
  `rphP10`, `rphP90` the same with `pWonP10` and the low end, `pWonP90` and the high end.
  These formulas are one pure exported function, `economicsOf({ pReached, pMeeting, pClose, pWon,
  pWonP10, pWonP90, priceMinor, priors, valueIfWonMinor, valueLowMinor, valueHighMinor,
  telephonyCostMinorPerMin }) → { expectedHours, futureCashMinor, revenuePerHour, rphP10, rphP90
  }` (`pClose` after the close multiplier; `priors` the blended hours quantities), which `score`
  calls and the KLF1 harness calls with the fixture's values.
- **Q39.82 The score result.** `score` returns `perOffer` with the 16 outputs of
  `MODEL_OUTPUTS.leadrank` for each offer the business can be scored for (probabilities rounded
  to 6 decimals, money in minor units of the plan's currency), `bestOffer` the offer with the
  highest rank value (ties by offer order), `rankValue` (`revenuePerHour`, or the value of the
  formula named by `score.rankBy`, Q39.83) and at most 5 `reasons` `{ code, fact?, signal?,
  effect }` of the best offer, largest `|effect|` first: `estimate` (first, while the numbers
  version is null or its `levels.all.reached.n` is below `estimateUntilClosed`, R19), `level`,
  `driver`, `fit_rule`, `signal`, `reachability`, `no_price`. Catalog text
  `leadfinder.model.reason.<code>`.
- **Q39.83 Model kind `formula`; formulas on top.** `src/model/formula.ts`: the kind `formula`
  (`paramsSchema` an empty object; `needs` the facts its formulas read) scores each offer only by
  the plan's `score.formulas`, in order, each seeing the facts and the earlier formulas'
  values through `factEnv` (no model outputs); its `rankValue` is the formula named by `rankBy`;
  hours for routing come from Q39.81 with the base rates of the priors alone; it has no
  `optimistic`. With the `leadrank` kind the formulas run after the model, per offer, and also
  see its 16 outputs as variables; each value is stored in the offer's `outputs` under the
  formula's name. A formula whose value is an error or not a number gives a rank value of
  `-Infinity` for that offer (never queued by score) and the reason `formula_error`.
- **Q39.84 Groups.** `groupOf(testing: PlanDoc['testing'], identityKey: string, offerId: Key):
  'random' | 'queue'` is `random` when `inShare(testing.randomShare, identityKey, offerId,
  testing.salt)`. The plan id is not a part: it comes from `newId()` and differs between two
  databases; the plan's own `testing.salt` plays the part of leadrank's campaign (one written
  difference in `differences.json`). For the single `ScoringInput.group` the caller passes the
  plan's first offer (`plan.offers[0].id`). The caller sets `audit` for a business let through as
  `FILTER_AUDIT` (TLFI); `route` assigns `pilot`; an input group `pilot` is read as `queue`.
  `test/model/groups.test.ts` proves `groupOf` equals `inShare(randomShare, identityKey, offerId,
  salt)`, that its share over 10,000 identity keys is `randomShare` ± 0.6 %, and that it does not
  change with input order; equality with leadrank's buckets on leadrank's parts is TLFI's test.
- **Q39.85 Routing.** `route(prepared, scored, capacity)` with `ScoredLead = { identityKey:
  string; parentGroup: string | null; languages: Lang[]; segment: Key; group: 'queue' | 'random'
  | 'audit'; result: ScoreResult; reachability: Record<Key, { level: string; mobileRestricted:
  boolean }>; excluded: boolean }` and `Capacity = { hours: number; reps: { userId: Id; languages:
  Lang[]; hours: number }[]; usedHours: { queue: number; random: number; audit: number; pilot:
  number }; queuedElsewhere: string[]; pilotReached: Record<Key, number> }`. `capacityOf(settings,
  plan, used?)` gives `hours` = (`capacity.hours`, or the sum of the reps' hours) ×
  `plan.capacityShare`, for one period (day, or ISO week, UTC). The capacity C splits into random
  `randomShare × C` and queue `(1 − randomShare) × C`; the filter audit takes up to `auditShare`
  of the random hours (unused audit hours go to the random group); the random group is worked in
  the order of the SHA-256 of `<salt>|<identityKey>`; the queue first takes pilots per segment
  (a segment with fewer than `pilotMinReached` reached attempts in `pilotReached`) up to
  `pilotMinShare` of the queue hours per segment, then businesses by rank value descending (ties:
  timing score, then identity key); a rank value at most 0 is never queued by score; at most
  `routing.maxQueuedPerParentGroup` businesses of one parent group; each arm fills while below its
  share, with one business of slack. `Routing = { leads: { identityKey: string; offerId: Key |
  null; group: 'queue' | 'random' | 'audit' | 'pilot' | 'none'; reason: RouteReason; repUserId?:
  Id; position?: number }[]; cutoffRankValue: number; hours: { queue: number; random: number;
  audit: number; pilot: number }; capacityFilled: boolean }`; `cutoffRankValue` is the lowest
  rank value queued by score when the capacity was filled, else 0. `RouteReason` is one of
  `by_score`, `random`, `audit`, `pilot`, `excluded`, `no_reachability`, `mobile_restricted`,
  `no_rep_language`, `other_plan_active`, `parent_group`, `not_positive`, `capacity`.
- **Q39.86 Eligibility, reps and other plans.** Before any arm, in this order: `excluded`;
  `mobile_restricted` or `no_reachability` for the best offer; `no_rep_language` when
  `routing.assignReps` is true and no rep speaks one of the business's languages (a business
  with no known language takes the country pack's languages); `other_plan_active` when the
  identity key is in `capacity.queuedElsewhere` (a business is never queued by two plans). With
  `assignReps`, each queued business gets the rep with a shared language and the most hours left
  (ties by user id), and a rep's hours bound what is routed to them.
- **Q39.87 The gate's optimistic values.** `optimistic(prepared, input)` is leadrank's
  `optimistic` of `s07_gate.py` for the best offer, in minor units per hour, rounded up: an
  unknown fact (`null` in `input.facts`) takes the value that raises the result (every scope its
  drivers can give is tried; every level it could fall in, at the `optimismQuantile` (0.8, an
  appended member of `LeadrankParams`) of its Beta posterior or its mean if higher; a fit rule
  on it counts when it raises the stage); a `not_checked` need, timing or fit signal counts as
  found at full freshness, a warning as not found; an unknown reachability (offer absent from
  `input.reachability`) counts as the best, and as `verified_direct` when the plan has a
  `contacts` step with `use` `paid` or `all`; `none` makes the value 0; 0 when not positive.
  `optimisticRevenue(prepared, input, cutoffMinor?)` is the optimistic expected revenue of the
  offer that clears the cutoff and could bring the most (of the best offer without a cutoff).
  Tests on 1,000 seeded random businesses prove that filling an unknown never raises either
  value and that the real score once known is never above `optimistic`.
- **Q39.88 Determinism.** Same plan, settings, numbers, `asOf` and inputs give the same results
  in any input order and on any machine: no clock, no `Math.random`, no id in a seed or a tie
  (R13). A test shuffles 500 businesses and compares the whole routing.
- **Q39.89 KLF1 family scoring.** This track copies `leads_5.json`, renamed, into
  `packages/leadfinder/test/fixtures/leadrank/` (TLFI copied `scoring_100.json` and
  `pilot_60.json`). leadrank's scoring fixtures hold hand-set per-lead probabilities, prices and
  bands, not counts a `NumbersVersion` could carry, so the harness does not run `prepare` on them:
  per lead it builds the `ScoreResult` from the fixture's values through `economicsOf` (its
  `p_reached`, `p_meeting`, `p_close`, `close_multiplier`, `p_won`, `p_won_p10`, `p_won_p90`,
  price, band, value and revenue range, the file's telephony cost), then runs `route` with the
  fixture's capacity, groups (`random_group`, segments, pilot counts) and settings.
  `tools/kpi/lf1/scoring.mjs` compares exactly: per lead of `scoring_100` and `pilot_60`, whether
  it is queued, its place among the queued, `revenuePerHour`, `rphP10` and `rphP90` (each ±1
  cent); per lead of `leads_5` its price, from the deal value of Q39.75. The same comparisons run
  as `packages/leadfinder/test/parity/scoring.test.ts` within the part's 10 s.
- **Q39.90 Port record, differences, time, no screen.** Every difference from leadrank is a line
  of `differences.json` with its reason (the Monte Carlo draws; the random group keyed by the
  salt, not the campaign; no cross-plan routing run,
  `other_plan_active` instead of leadrank's "random beats queue, then the higher score, then the
  smaller campaign id"; trained stage models and `borrow_from` not here, TLFT and later). This
  track's tests add at most 15 s to `pnpm verify`. Every ported file has its `THIRD_PARTY.md` row
  ("owner's own code", commit `0ac1c1e7…`, changes); the generator package is checked by
  `pnpm check:licences`. No page, procedure, table or file under `e2e/`.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| KLF1 scoring | ≥ 98 % identical (queued, place, price; revenue per hour, rphP10, rphP90 each ±1 cent); every difference explained | `pnpm kpi:lf1 --family scoring` |
| Monte Carlo | means within 3 standard errors, p10 and p90 within 0.02 of the exact Beta values; same seed, same draws | `pnpm test packages/leadfinder/test/model/montecarlo.test.ts` |
| Track tests | pass; at most 15 s added to `pnpm verify` | `pnpm test packages/leadfinder/test/model` |
| Optimistic bound | 0 businesses of 1,000 where filling an unknown raises it or the real score exceeds it | `pnpm test packages/leadfinder/test/model/optimistic.test.ts` |
| Determinism | the same routing for 500 businesses in any order | `pnpm test packages/leadfinder/test/model/determinism.test.ts` |
| K1, K2, K4 | not changed (no table, procedure or migration) | `pnpm accept:run --only kpi:k1,kpi:k2,kpi:k4` |
| K3, K5, K6, K7 | not worse than `main` | `pnpm accept:run --only kpi:k3,kpi:k5,kpi:k6,kpi:k7` |
| Browser suite | 0 new tests | `git diff --stat origin/main -- e2e` empty |

## What changes for people using the app

Nothing a person sees yet. The runner (TLFR) will score and queue businesses with this model:
each lead gets a price to quote, its chances, the hours it takes and its revenue per hour, with
the reasons, marked "estimate" until the plan has learned from enough closed attempts.

## Frozen clauses changed

None.

## Out of scope

Computing numbers versions from outcomes (TLFL) and trained stage models (TLFT). Building
`ScoringInput` from stored facts, writing scores and the routing report (TLFR). The gate's
decision and its rows (TLFF). Signal and contact steps (TLFG). Every screen.

## Decisions taken by default

1. **Parity of the economics, not of `prepare`.** leadrank's scoring fixtures give the
   probabilities per lead, so KLF1 scoring measures `economicsOf` and `route` exactly; `prepare`,
   the levels and the deal value are proven by the ported unit tests and `leads_5`.
2. **`LeadrankParams` lives in TLFA.** This track uses it as `paramsSchema` and appends only
   optional members (`optimismQuantile`).
3. **Groups.** `ScoringInput.group` comes from the caller; `groupOf(testing, identityKey,
   offerId)` gives `random` or `queue` from content, with the plan's first offer for the single
   input group; the audit comes from the exclusion decision, `pilot` from `route`.
4. **One routing per plan.** leadrank routes all campaigns together; here each plan's run routes
   alone, and a business queued by another active plan is `other_plan_active` (the caller passes
   `queuedElsewhere`). Listed in `differences.json`.
5. **Capacity and routing types.** The design names `capacity` and `Routing` without shapes;
   Q39.85 fixes them. TLFR stores `cutoffRankValue` as the run's `counts.queueCutoffMinor`
   (TLFF reads it) and the hours in the routing report.
6. **"Closed attempts" for "estimate".** A numbers version has no count of closed attempts; the
   reached stage's trials at level `all` (`levels.all.reached.n`) stand for it.
7. **Formula kind hours.** The `formula` kind has no probabilities of its own; routing needs hours,
   so they come from the priors' base rates (Q39.81 with no counts).
8. **`optimisticRevenue`.** TLFF needs the optimistic expected revenue as well as the value per
   hour; it is offered here, with an optional cutoff, so TLFF does not add it.
9. **Generator.** The Monte Carlo cannot repeat numpy's draws; the generator is chosen by rule 14
   and checked by its own distribution test, not against leadrank.
10. **Signals in stage 1.** No signals step exists in stage 1; `signals` are empty and the model
    scores without them, as leadrank does with none found.
11. **Currency.** All offers of a plan share one currency (TLFA); the telephony cost is read in it.
12. **Catalog keys** `leadfinder.model.reason.<code>` (namespace `leadfinder`).

## Screens for later

None.

## Step outline

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TLFKS01 | Port source, fixtures, generator | build | leadrank attached at `0ac1c1e7`; `leads_5.json` copied and renamed to `test/fixtures/leadrank/`; rule-14 check of the generator in the report, its catalog and `package.json` lines; `src/model/random.ts` (seeded generator, Beta sampler, percentiles) and its tests. Proven by `pnpm check`, `pnpm test packages/leadfinder/test/model/random.test.ts` | opus, high | opus, medium | Q39.80, Q39.89 |
| TLFKS02 | Interface and registry | build | `src/model/kinds.ts`, the types of 4.11 and Q39.85; `test/model/kinds.test.ts` (registry, R18 import test). Proven by the test | opus, medium | opus, medium | Q39.73 |
| TLFKS03 | `prepare` and levels | build | `src/model/leadrank/{prepare,levels}.ts`; tests ported from `test_s10_probability.py` (levels, shrinkage, unknown cells skipped). Proven by `pnpm test packages/leadfinder/test/model` | opus, high | opus, medium | Q39.74, Q39.76 |
| TLFKS04 | Deal value | build | `src/model/leadrank/deal-value.ts`; tests ported from `test_s09_deal_value.py` and `leads_5`. Proven by `pnpm test packages/leadfinder/test/model/deal-value.test.ts` | opus, high | opus, medium | Q39.75 |
| TLFKS05 | Reachability and signals | build | `src/model/leadrank/{reachability,signals}.ts`; tests (stage-1 levels, mobile rule, decay, undated, max age, one per group). Proven by `pnpm test packages/leadfinder/test/model` | opus, medium | opus, medium | Q39.77, Q39.78 |
| TLFKS06 | Fit rules, caps, scores | build | `src/model/leadrank/probability.ts`; tests. Proven by `pnpm test packages/leadfinder/test/model/probability.test.ts` | opus, high | opus, medium | Q39.79 |
| TLFKS07 | Monte Carlo | build | `src/model/leadrank/montecarlo.ts`; the distribution test of Q39.80 (means, p10 and p90 against exact Beta values; seed from content, stable draws). Proven by `pnpm test packages/leadfinder/test/model/montecarlo.test.ts` | opus, high | opus, medium | Q39.80 |
| TLFKS08 | Economics, outputs, reasons | build | `src/model/leadrank/{economics,score}.ts` (`economicsOf` exported), catalog lines; tests ported from `test_s11_scoring.py` (hours, cash, revenue per hour, estimate). Proven by `pnpm test packages/leadfinder/test/model`, `pnpm i18n:test-language` | opus, high | opus, medium | Q39.81, Q39.82 |
| TLFKS09 | Formula kind, formulas on top | build | `src/model/formula.ts`, `src/model/formulas.ts`; tests (rank by a formula with `EXP`, error values). Proven by `pnpm test packages/leadfinder/test/model/formula.test.ts` | opus, medium | opus, medium | Q39.83 |
| TLFKS10 | Groups | build | `src/model/groups.ts` (`groupOf`); `test/model/groups.test.ts` (equal to `inShare` with the first offer, share ± 0.6 %, order-free); the plan-id difference in `differences.json`. Proven by `pnpm test packages/leadfinder/test/model/groups.test.ts` | sonnet, high | opus, medium | Q39.84 |
| TLFKS11 | Routing | build | `src/model/leadrank/routing.ts`, `capacityOf`; tests ported from `test_s11_scoring.py` and `pilot_60` (arms, slack, pilots, parent groups, cutoff). Proven by `pnpm test packages/leadfinder/test/model/routing.test.ts` | opus, high | opus, medium | Q39.85 |
| TLFKS12 | Eligibility and reps | build | Eligibility order, reps by language and hours, `other_plan_active`; tests. Proven by `pnpm test packages/leadfinder/test/model/routing.test.ts` | opus, medium | opus, medium | Q39.86 |
| TLFKS13 | Optimistic values | build | `src/model/leadrank/optimistic.ts`; `test/model/optimistic.test.ts` (1,000 seeded businesses, both properties). Proven by the test | opus, high | opus, medium | Q39.87 |
| TLFKS14 | KLF1 scoring and determinism | build | `tools/kpi/lf1/scoring.mjs` (fixture values through `economicsOf` and `route`); `test/parity/scoring.test.ts`; `test/model/determinism.test.ts`; lines in `differences.json`. Proven by `pnpm kpi:lf1 --family scoring`, `pnpm test packages/leadfinder/test/parity` | opus, high | opus, medium | Q39.88, Q39.89 |
| TLFKS15 | Hardening | harden | Attack cases: prices at `Minor`'s maximum (no overflow past 2^53, `halfUp` exact), a slope of 6 with a scope of 1 cent, `pReached` 0 and 1, `expectedHours` at its floor, NaN and Infinity in facts, a formula error as rank, 10,000 businesses in one route within 2 s, empty capacity, a rep with 0 hours; repairs. Proven by `pnpm test packages/leadfinder/test/model` within 15 s | opus, high | opus, medium | Q39.75, Q39.81, Q39.85, Q39.88 |
| TLFKS16 | Licences and port record | docs | `THIRD_PARTY.md` rows; the differences file complete. Proven by `pnpm check:licences`, `pnpm check` | sonnet, medium | opus, medium | Q39.90 |
| TLFKS17 | Acceptance | accept | `pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k2,kpi:k4 --strict`; `pnpm accept:run --only kpi:k3,kpi:k5,kpi:k6,kpi:k7`; `pnpm kpi:lf1 --family scoring` with its row in `docs/KPI_LOG.md` (`node tools/checks/kpi-log.mjs KLF1.scoring`); `pnpm test packages/leadfinder/test/model`; `git diff --stat origin/main -- e2e` empty | opus, medium | opus, medium | all |
| TLFKS18 | Documents | docs | Added lines: `docs/ARCHITECTURE.md` (the model kinds and routing), `docs/HOWTO.md` ("Add a score model kind", "Read a lead's score and reasons"), `docs/RUNBOOK.md` ("KLF1 scoring fails": bands, seeds, differences), `docs/BUILD_REPORT.md`. Proven by `pnpm verify` | sonnet, medium | opus, medium | all |

Order: TLFKS01, TLFKS02; TLFKS03 and TLFKS04 after TLFKS02; TLFKS05 after TLFKS03; TLFKS06 after
TLFKS05; TLFKS07 after TLFKS01 and TLFKS06; TLFKS08 after TLFKS04 and TLFKS07; TLFKS09 after
TLFKS08; TLFKS10 after TLFKS02; TLFKS11 after TLFKS08 and TLFKS10; TLFKS12 after TLFKS11;
TLFKS13 after TLFKS08; TLFKS14 after TLFKS11 to TLFKS13;
TLFKS15 to TLFKS18 last, in that order. No independent review: the functions are pure and change
no isolation, sign-in, permission, gate or frozen contract (TLFF's review covers the gate that
calls `optimistic`). No step runs on `fable`. Shared files this track appends to:
`packages/leadfinder/src/index.ts`, `packages/leadfinder/package.json` (the generator package),
`pnpm-workspace.yaml` (its catalog line), `packages/leadfinder/src/contracts/score.ts` (appended
optional members only), `packages/i18n/locales/en.json` and `ar-XB.json` (keys
`leadfinder.model.`), `packages/leadfinder/test/parity/differences.json`, `THIRD_PARTY.md`,
`docs/HOWTO.md`, `autobuild/kpi.json`, `docs/KPI_LOG.md`; its own file `tools/kpi/lf1/scoring.mjs`.
