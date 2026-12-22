# leadrank port inventory (part 39)

Source: the leadrank repository at commit `0ac1c1e7d25d144b63323172108bc32e570fa326`, read only.
All paths are relative to that repository. Section marks (§, #) point into its spec; the index is `SPEC.md`.
This file describes leadrank as it is. It does not design the platform side.
Where the spec and the code disagree, the text says so and names the one followed ("Followed: ...").
Line counts are `wc -l`. The package `leadrank/` has 57,251 Python lines; `tests/` has 43,606.

## 1. The whole flow in one page

**Run order** (`spec/00-overview.md` §2.1, `spec/04-11-blocks-pipeline.md` §4.11). One command, `daily`, runs a fixed spine:

1. Learn: #1 outcomes, then #12 feedback.
2. Plan: #0 keeps the active plan or re-plans (section 3).
3. Planned source steps: #13 sourcing. It picks new searches at most once per UTC day. A failed source step never blocks the run.
4. Intake: #2, shared by all campaigns.
5. Guard: #3 built-in exclusion rules, then the plan's pre filters.
6. Planned middle steps in plan order: filter, crawl, facts, contacts, signals. After each facts step #8 validation runs by itself and the guard re-checks fact rules. #7 gates every paid enrichment call.
7. Scoring: #9 deal value, #10 probability, #11 scoring and routing. Routing is one shared run across all campaigns.
8. Purge: `purge_raw_responses`, then `privacy.purge_personal_data`.

**Refresh rule** (`pipeline.runner.no_refresh`, `leadrank/pipeline/runner.py`). A known lead re-enters the middle steps only when all hold:
- a fact it uses has expired;
- the lead is `continue` (not excluded);
- it has no open attempt;
- its `rph_p90` is at least the queue cutoff, or it has no score, or the cutoff is 0.

**Step contract** (§2.2, §3):
- Signature: `run(ctx, company_ids, dry_run) -> StepResult`. An output validator runs in the same transaction; a failure rolls back.
- Readers use only runs with `step_runs.status='ok'`. Dry runs roll back. A run with nothing to do is `skipped`.
- Skip-if-unchanged: `step_inputs` holds an `input_hash` per (step, campaign or `*`, `pipeline_step_id`, company). The hash covers the campaign-version parts the step reads and the step's own settings.
- Randomness is seeded from `settings.random_seed` plus ids. AI answers are stored (`campaign_plans`, `raw_responses`) and reused, never asked again for the same input.
- Every output row carries `run_id`, `created_at`, `schema_version`, and `campaign_id` when per campaign.
- Types: uuid v7 ids; timestamptz in UTC; money as bigint cents in `base_currency` with static `fx_rates`; text enums with CHECK; ISO country and language; E.164 phone.
- Freshness (§3.3): `expires_at = fetched_at + ttl`. Expired facts are never deleted; they become ineligible.
- Review queue `review_items` (kinds `identity_match`, `field_conflict`, `quote_unverifiable`, `contact_conflict`, with a `dedupe_key`). It never blocks a run.
- Secrets live only in environment variables named by `secret_env`.

**Three kinds of input** (§4.1): the campaign file (§4.2, versioned per campaign), system settings (§4.7, `config/settings.yaml`, one per installation), and built-in menus (`leadrank/library/`, shipped with code). Learning is keyed by `(campaign_id, offer_id)`; a new offer id starts from priors or `borrow_from`.

**Shared vs per campaign** (§4.9):
- Shared: `raw_leads`, `companies`, `lead_matches`, `contact_candidates`, `company_field_candidates`, `raw_responses`, `pages_checked`, `current_systems`, `company_record` (+ summary, rejected values), `field_confirmations`, `source_accuracy`, global DNC rows, custom field values by storage key, the sourcing ledger (`sourcing_cells`, `sourcing_runs`, `sourcing_places`).
- Per campaign (`campaign_id NOT NULL`): `campaign_leads`, `exclusion_decisions`, `signals`, `contacts`, `company_reachability`, `gate_decisions`, `step_costs`, estimates, scores, assignments, cutoffs, snapshots, outcome inputs and outputs, reports, `model_registry`, campaign suppression rows, `campaign_plans`, `sourcing_deliveries`, `sourcing_leads`.
- Rules: an opt-out from any campaign applies to all; one open attempt per company (higher revenue per hour wins); paid data bought by one campaign is reused by the others at no charge (`step_costs` stays with the buyer); pages are shared, signal matching is per offer.

**Out of scope in leadrank** (§9): searching a complete search again; caller UI, dialer and CRM sync (outcomes and history arrive by CSV); email outreach; real paid provider adapters such as Apollo (interface plus a fake); AI writing or running code; re-planning on other triggers; blocks not on the menu; access-control bypass; live currency rates; legal advice (packs are settings the person fills in).

**Who decides what, and when** (§2.4):

| Who | Decides |
|---|---|
| The person | Brief; prices and pricing if given; countries and country packs; lists; capacity; paid tools and own accounts with quotas; `sourcing.sources`; `available_paid_sources`; `disabled_sources`; robots policy; lighthouse; testing shares; the sourcing budget keys; any planned key they write themselves (pipeline included); `planner_replan_min_days` |
| AI planner | Rules only: filters, facts and tools, signals, segments, target roles, scoring structure, prices only when none given, sourcing searches and areas, the pipeline |
| AI page reader | Nothing. It reads one fact from pages and must quote it |
| Built-in menus (`leadrank/library/`) | Choices and defaults |
| Code | Spine, guardrails, identity, built-in exclusions, fetch rules, the Never list, validation, decay and groups, ranking formula, hours, caps, gate, random group, filter audit, pilot, queue, model promotion, search ledger, search priority, Apify error handling |
| Data | Every measurable rate, through Beta blends |

**Three rules hold everywhere** (§2.4):
1. AI writes rules; code applies them. No AI filters, scores, ranks or routes a single lead.
2. AI sets structure; data sets numbers. The planner never sees a lead and never copies observed rates.
3. Each AI decision is made once its information exists and before its first use.

All stages of one plan command apply together as one campaign version.

## 2. The plan

**Format** (`spec/04-02-campaign-format.md` §4.2). One YAML file per campaign. Validation: `leadrank/config/campaign.py` (2,062 lines). An unknown key is an error; one error rejects the whole file.

**Keys the person writes:**
- `campaign_id` (slug, never reused), `name`, `status` (active, paused, retired).
- `brief`: `business` (required to plan), `ideal_customer`, `avoid`, `notes`; each at most 4,000 characters.
- `capacity`: `period` (day or week) with `hours_per_period`, or `reps[{rep_id, languages, hours_per_period}]`.
- `leads`: `raw_lead_sources`, `countries`.
- `countries.<CC>` (country pack, §4.5): `allowed`, `languages`, `call_hours_local`, `mobile_cold_call_allowed`, `store_named_contacts`, `retention_days_personal` (365), `retention_days_raw` (90), `registry_source_id`, `dnc_list`, `lawful_basis_note`.
- `suppression`: `customers`, `open_deals`, `competitors`, `do_not_contact` (CSV files: `match_type, value[, expires_at, note]`); `exclude_customers_of` (self, all_campaigns, none); `exclude_customer_groups`.
- `available_paid_sources[{source_id, secret_env, cost_cents_per_call, quota_per_period, order}]`. `claude_reader` also takes `model`, `max_pages` (1-10, default 3), `max_page_chars` (1k-500k, default 50k).
- `authenticated_sources[{source_id, secret_env, quota_per_period}]`.
- `scraping`: `robots_txt` (inherit, respect, ignore), `render_js`, `lighthouse`, `disabled_sources`.
- `testing`: `random_group_share` 0.10 (0.05-0.5), `random_group_salt`, `filter_audit_share` 0.2 (0-0.5), `pilot_min_share` 0.15 (0-0.25, times segments at most 0.6), `pilot_min_reached` 20 (5-200).
- `costs.telephony_cost_cents_per_min`.
- `borrow_from[{campaign_id, stages, max_pseudo_count <= 50}]`; `history_half_life_days` 365 (30-3650).
- `sourcing`: `sources` (paid lead sources, the person's only), `max_free_cells_per_run` 20 (0-500), `max_cells_per_run` 10 (1-200), `max_cost_cents_per_run` 1000, `max_unworked_leads`, `explore_share` 0.2 (0-0.5).

**Keys the planner writes** (the person may also write them):
- Per offer: `category`; `floor_cents`, `list_cents`, `ceiling_cents` (all or none); `pricing{billing one_off|monthly|yearly, expected_periods 1-120, price_mode quote|fixed, margin_share (0,1]}`; `drivers`; `price_curve.slope_k`; `target_roles`; `required_fields`; `fit_rules`; `signals{use_library, disable, weights, custom}`; `priors` with `strength`.
- `filters[{filter_id, pass pre|post, field, one of eq|in|not_in|lt|lte|gt|gte, on_unknown continue|reject, why, evidence}]`, at most 20.
- `pipeline{sources, steps}`; `segments` (1-4, each `when` with 1-5 conditions; `other` is reserved).
- `custom_fields[{field, question, type boolean|integer|number|money|enum|text|date, values, range, ttl_days, stable, target_confidence 0.7, collect 1-10 [{tool, params, value_if_found, value_if_not_found}], why}]`, at most 30.
- `lost_cooldown_days`; `scraping.max_pages_per_company` (1-200, default 15).
- `sourcing.searches[{term, language, value 0.5, pass_share 0.5, why}]` (at most 50) and `sourcing.areas[{country, city or postal_code, languages, value 1.0}]` (at most 500).
- Only the planner writes `planned_by: {stage: plan_id}`.

**Versions** (`campaign_versions`, insert-only). A version is stored only when `input_hash` changes. The hash covers the normalised file without `status`, plus the contents of the suppression files. Applying a version replaces the campaign's `suppression_list` rows. DNC entries are also added to the global DNC and are never removed.

**"Your keys win"** (#0, merge in `leadrank/planner/stages.py`, `enrichment.py`, `scoring.py`):
- Keys the person wrote are kept as written. Planned list entries are added, never replacing the person's.
- Exceptions planned only when the key is left out entirely: `sourcing.searches`, `sourcing.areas`, `pipeline.sources`, `pipeline.steps`.
- Priors merge per quantity; value and strength are one unit.
- Fit rules are added unless one exists on the same fact and stage.
- Signal weights merge per key. Drivers, price curve, prices and pricing are taken whole.

**Planner rules** (#0 "Rules", enforced at validation):
1. Stage 1 filters use listing facts only.
2. Every field, tool, source, signal and role named exists; regexes compile.
3. `ai_question` only when `claude_reader` is listed; in `collect`, free tools come before paid ones.
4. Planned multipliers stay in [0.5, 2.0]; the person may write [0.2, 3.0].
5. `slope_k` in [1.5, 6.0].
6. A prior's strength k is at most its default; no planned prior for a stage with at least 30 effective attempts.
7. Citations must exist; a filter citing evidence cites a cell with at least 30 attempts.
8. At most 4 segments; evidence mode needs one exploratory segment.
9. Weights only in stage 3; at most 1 warning signal per offer from the planner; multipliers follow polarity.
10. Cooldowns at least 30 days.
11. Limits: 20 filters, 30 custom fields, 30 custom signals per offer.
12. Sourcing areas must be in `leads.countries`; each search's language is spoken there.

**Pipeline guardrails** (§4.11, `leadrank/pipeline/check.py` 616 lines):
- G1 Spine: nothing runs on a lead before #2 and the guard have passed it.
- G2 Needs before use: a step may need only what a source or an earlier step produces. Listing facts and source-given fields count as produced from the guard on.
- G3 Validated facts: #8 runs by itself after each facts step and after the guard.
- G4 The guard follows the facts: fact rules re-run after the step that made the fact known. A plan cannot remove or weaken a built-in rule.
- G5 Money: the gate decides every paid enrichment call; a paid tool comes after every free tool for the same fact; every filter whose facts are known sits before any step that may pay; paid sources only when listed; a `use: paid` contacts step needs an earlier free one. Paid lead sources are not gated; their budget limits them.
- G6 People's data: contacts only after the guard. A lead unreachable for an offer runs no later signals step for it, except a later contacts step.
- G7 Scoring has its inputs: every fact and signal scoring uses is produced; at least one contacts step.
- G8 Size: at most 10 source steps and 30 middle steps.
- G9 Everything else holds: fetch rules, random group, audit, pilot, formula.
- G10 Repeatable: a step's hash covers its settings.

**Block menu** (`leadrank/library/blocks.yaml`, 299 lines, 16 blocks). Planned kinds: `source`, `crawl` (needs `domain`, not repeatable, shared), `facts`, `filter`, `contacts`, `signals`. Fixed: `learn`, `plan`, `intake`, `guard`, `validate`, `gate`, `deal_value`, `probability`, `rank`, `purge`. Middle steps take `use` (free, paid, all) and `offers`. `budget_share`: paid shares sum to at most 1, free shares too; unused budget passes to the next step of the same kind.
- Default pipeline: sources `maps`; free steps `pre`, `crawl`, `facts`, `post`, `contacts`, `signals`; and only when paid sources are listed, `paid-facts`, `paid-post`, `paid-contacts`, `paid-signals`.
- Step ids are kept across re-plans (`keep_step_ids`). Only the current pipeline's filter decisions count.

## 3. The planner (#0, `spec/06-00-planner.md`)

**Reads:**
- The brief and the person's keys.
- The lead profile (`leadrank/planner/profile.py`): per listing fact the share known; p10/25/50/75/90 for numbers; share true for booleans; the top 30 text values, with values seen fewer than 5 times merged into `other`. Plus list sizing: leads needed per week vs arriving, runway, and a 1.5x/10x suggestion.
- The evidence pack (#1b, `leadrank/planner/evidence_builder.py`): mode, sources, funnel cells, profile lookalike index, deal values, lost reasons, signer roles, pipeline stats, plan check, list quality. Cells under 5 companies are merged.
- The menus: fields, tools, sources, lead sources, signals, roles, blocks, priors (`leadrank/library/*.yaml`), each with a version.

**Modes:** hypothesis (evidence `none`) or evidence (`customers`, `deals`, `activity`, `live`, `mixed`). The mode adds a 3-line prompt part.

**Stages** (one AI call each, plus repairs):
1. `filters` (P1, P1b): `pipeline.sources`, pre `filters` on listing facts, `lost_cooldown_days`, Google Maps queries and areas, `suggested_searches`, `changes`, `open_questions`.
2. `enrichment` (P2): `pipeline.steps`, `custom_fields`, post filters, `segments`, `max_pages_per_company`; per offer `category`, `required_fields`, `signals` (no weights), `target_roles`.
3. `scoring` (P3): `drivers` as bucket lists, `price_curve`, `fit_rules`, `priors` (three rates and five hours with strengths), signal weights; prices and `pricing` only when none were given.

**When it plans.** At the start of every `daily` (`leadrank/planner/daily.py`). It re-plans when any changed: the file; the menu versions; the lead profile, the first time it reaches `planner_min_profile_leads` (100); the `evidence_hash`, at most once per `planner_replan_min_days` (7); the prompt, model or effort. Otherwise it writes a `skipped` step_runs row. On failure or a held plan, the active version stays.

**AI calls.**
- Settings: `planner_model` `claude-opus-5-5`, effort high, `planner_max_repairs` 1, `planner_max_calls_per_day` 20 (repairs count), `planner_max_reject_share` 0.9; token prices 400 and 2,000 cents per million (input, output).
- Client `leadrank/planner/client.py` (118): anthropic SDK, streamed, structured output (`output_config.format`), `fallbacks:"default"`, no sampling settings.
- At most 3 calls per plan set plus 1 repair per stage, within 20 per day.
- Reuse: `input_hash` covers the stage, the file hash, the earlier stages' plans, menu versions, prompt version, model, effort and `evidence_hash`. It never covers the lead profile or pipeline stats. A `campaign_plans` row with the same hash is reused with no call.
- `campaign_plans` stores: `plan_id`, `plan_set_id`, `stage`, `input_hash`, `model`, `effort`, `prompt_version`, `request`, `response` (`replies`), `plan` (`planned`, `merged`), `status` (applied, held, invalid, draft, failed), `validation_report`, `repairs`, `reject_share`, `open_questions`, tokens, cost, `applied_version`.

**Repair loop.** The reply is merged under the person's keys and validated exactly like `campaign apply`, guardrails included. On failure the validation report goes back once (`planner_max_repairs`); a second failure marks the stage `invalid`.

**Safety check.** All filters together run on the last 30 days of raw leads. If they would reject more than 90%, the whole set is `held`; `--accept` applies it.

**Apply.** One version for the whole set. Earlier valid stages of a failed set are kept as `draft`.

**Never decided by the planner:** `campaign_id`, `name`, `status`, `capacity`, `leads`, `countries`, `suppression`, `available_paid_sources`, `authenticated_sources`, `scraping.robots_txt`, `render_js`, `lighthouse`, `disabled_sources`, `testing`, `costs`, `borrow_from`, `history_half_life_days`, the sourcing budget keys, `sourcing.sources`, `pricing` when a price was given; and all code-owned items in section 1.

**Prompts** (`leadrank/planner/prompts/`, `{{PLACEHOLDER}}` fills): `system-2` 12, `filters-2` 104, `enrichment-2` 156, `scoring-1` 102, `mode-hypothesis-1` 3, `mode-evidence-1` 3; kept for the record `filters-1` 88, `system-1` 12. Prompt version string example: `enrichment-2+<mode>-1+system-2`.

**Code** (`leadrank/planner/`): run 1,065; prompt 831; report 831; evidence_builder 724; scoring 679; enrichment 590; stages 519; profile 438; daily 360; evidence 231; client 118; evidence_report 118; changes 93. Total with prompts 7,082.

**PASS checks:**
- P1 1 pre filters on listing facts only. 2 plan twice gives one call. 3 repair then invalid. 4 never-decided keys untouched. 5 your keys win. 6 safety check holds. 7 no API key fails cleanly. 8 dry run stores nothing. 9 both modes. 10 citations exist and privacy scan of the request. 11 list sizing. 12 lead profile. 13 sourcing searches and areas. 14 source steps. 15 when it plans.
- P2 1 custom fields. 2 `ai_question` refused without `claude_reader`. 3 storage key. 4 brief change re-plans. 5 tool menu contract. 6 segments. 7 groups. 8 one version per command. 9 no weights in stage 2. 10 middle steps.
- P3 1 drivers. 2 given prices kept. 3 ranges and strengths. 4 no double counting. 5 weights. 6 pricing.

## 4. Runner capabilities, in run order

### 4.1 Lead sourcing and the search ledger (#13, `spec/06-13-sourcing.md`)

- **Purpose.** Buy or fetch new raw leads by running searches (cells) chosen by value, never paying for a search twice.
- **Cell.** One query in one area of one source. Google Maps `cell_id` = normalised term, language, country and area. Other sources: `uuid5("sourcing_cell"‖source_id‖query‖area_key)`.
- **Inputs.** `sourcing.searches`, `sourcing.areas`, `sourcing.sources`, `pipeline.sources`, the budget keys; per-search lead outcomes for priority.
- **Outputs.** `raw_leads` rows: `raw_lead_id = uuid5("sourcing_raw_lead"‖campaign_id‖cell_id‖place key)`, `source=apify:google-maps` (or the free source id), `raw_payload` (whole item; `searchString` added when missing).
- **Priority** = `value × pass_share × new_share × area.value`, each a Beta-style blend `(k×prior + n×data)/(k+n)`:
  - `value`: k 20; data = mean RPH of the search's leads divided by the best search's, clipped to [0, 1].
  - `pass_share`: k 20; data = share passing the guard and the filters before the first request step.
  - `new_share`: prior 1, k 5; data = `new_places / places_found`.
- **Picks.** `round(n × explore_share)` explore picks (least data first), the rest best picks. Candidates are pending or never-asked cells. `max_unworked_leads` stops new picks.
- **Budget.** Estimated cost = expected places × price / 1000 must fit the remaining run budget. A started cell always finishes; the real cost can exceed the estimate. No monthly cap exists in leadrank.
- **Job.** Advisory lock `JOB_LOCK_KEY` (one job at a time). Resume first; never restart a running cell. A `starting` run is found with `find_run` (input match since request time minus 2 minutes) and adopted. Up to `apify_max_parallel_runs` 2; poll every `apify_poll_secs` 30; stop after `sourcing_job_max_minutes` 240. No token: stop before any Apify call.
- **Apify answers.** 429 retry. Network error or 5xx on start: look for the run, then resend up to `apify_max_retries` 5. 400: cell `invalid`. 401, 402, 403, 404: stop the job, no attempt used. TIMED-OUT: resurrect up to 3 times. FAILED: retry up to 3 attempts, then `failed`. ABORTED: `failed`, no auto retry.
- **Dataset.** Pages of 1,000 with `clean` until `X-Apify-Pagination-Total`. A short read stores nothing. Storage is all-or-nothing in one transaction. Then complete cells are delivered free to other campaigns (`how=reused`).
- **Actor input.** `searchStringsArray`, `language`, structured geolocation (`countryCode` plus city or postalCode), no place cap. Reserved keys cannot be overridden by `apify_extra_input`.
- **Cost.** `ceil(items × per_1000/1000) + cost_cents_per_run`. Known gap in code: failed attempts are not costed.
- **Free cells.** Read inside the job through `Fetcher(lead_sources=True)`. A block sets the cell back to pending until the host cooldown ends. A robots refusal is not an attempt.
- **PASS** (§6 #13; L1 1-12, L2 13-14, L3 15): 1 plan: priority with no data plus one explore pick; 2 to the end: 2,350 places over 3 pages all stored; 3 never twice: second job starts nothing, other campaign gets `reused` with 0 Apify requests; 4 network errors retried with back-off; 5 lost start found and adopted (exactly 1 run); 6 timed-out resurrected, failed retried up to 3 then `failed`; 7 resume watches the same run; 8 all or nothing on short reads; 9 fatal answers (no token names `APIFY_TOKEN`; bad token, no credit, unknown actor stop the job); 10 limits `max_cost_cents_per_run`, `max_cells_per_run`, `max_unworked_leads`; 11 learning: better-earning search gets higher priority; 12 `sourcing` section validated; 13 several sources (free register plus Maps); 14 budget shares across paid steps; 15 every Apify actor's recorded sample maps to valid raw leads.
- **Tables.** Shared: `sourcing_cells` (status pending, running, complete, failed, invalid; `attempts`, `places_found`, `new_places`, `cost_cents`, `possibly_capped`, `no_places`, `actor_input`, `query`, `area_key`, `source_id`), `sourcing_runs` (starting, running, succeeded, failed, timed_out, aborted, lost; unique `apify_run_id`; `dataset_id`; `resurrects`; `items_total`, `items_read`; `usage_usd`), `sourcing_places`. Per campaign: `sourcing_deliveries` (`how` scraped|reused, `pick` best|explore|reuse), `sourcing_leads`.
- **Data vs code.** Data: `leadrank/library/lead_sources.yaml` (726). Code: `leadrank/steps/s13_sourcing.py` 1,584; `leadrank/sourcing/targeting.py` 762, `report.py` 225; `leadrank/sources/lead/` apify 427, base 318, actor 272, google_maps 133, `__init__` 94 (other source adapters in section 6).
- **Outside services.** api.apify.com; free source hosts (section 6).
- **Determinism.** Cell ids and raw lead ids are uuid5 of their content; the ledger stops a second scrape; adoption of `starting` runs prevents double starts.

### 4.2 Intake and identity (#2, `spec/06-02-intake-identity.md`)

- **Purpose.** Turn raw leads into one `companies` row per real business and claim it for campaigns.
- **Inputs.** `raw_leads` rows. **Outputs.** `companies`, `lead_matches` (one per raw row), `contact_candidates`, `company_field_candidates`, `campaign_leads`; review items.
- **Match order.** placeId; then (registry_id, country); then domain; then phone; then fuzzy name in the same city: score at least 0.92 merges, 0.80-0.92 `needs_review`, below 0.80 new company.
- **Normalising.** Legal forms removed (suffix lists for nl, be, fr, de, en, lu, se, ma; 23 leading forms). Blocked domains: 78 free mail, 21 social, 15 link pages, 92 maps/directories. Site builders: the full host is the key. 36 generic ccTLDs.
- **Similarity.** rapidfuzz; best of ratio, token_sort and token_set, with token_set capped at 0.90 unless the word sets are equal. City words are removed first.
- Rules 3-5 merge only within one country. Conflicts (different registry ids or domains) go to review. Oldest rows first. Merging never deletes (`merged_into`) and moves matches, candidates and claims.
- **Claiming.** By `leads.raw_lead_sources` plus country, or by `raw_leads.campaign_id`. Active campaigns only. `process_status` ok, invalid, unclaimed.
- **PASS:** 1 `intake_200` (200 rows, 140 true companies): at least 98% of pairs right, 0 false merges on a registry-id conflict; 2 free-mail and social domains never match keys; 3 every raw row gets `processed_at` and exactly one `lead_matches` row; 4 re-run creates no companies; 5 each `needs_review` has one open review item and still continues to #3; 6 `claims_20`: every claim as expected, unclaimed leads create nothing beyond #2.
- **Data vs code.** Data: `leadrank/library/identity.yaml` (84). Code: `leadrank/steps/s02_intake.py` 1,071, `leadrank/identity.py` 309.
- **Outside services.** None.
- **Determinism.** Fixed order (oldest first), one match per raw row, merges keep rows.

### 4.3 Exclusions (#3, `spec/06-03-exclusions.md`)

- **Purpose.** Decide `continue` or `reject` per company and campaign, with a reason code.
- **Built-in order:** DNC, CUSTOMER, OPEN_DEAL, COMPETITOR, COUNTRY_NOT_TARGET, COUNTRY_NO_RULE_PACK, LANGUAGE_UNSUPPORTED, LOST_COOLDOWN, DISSOLVED_OR_INSOLVENT, MERGED_DUPLICATE, NOT_A_COMPANY, PERMANENTLY_CLOSED.
- Then plan filters in file order: `PLAN_FILTER`; or `FILTER_AUDIT` (kept as continue) when `share_bucket(campaign‖company‖"filter_audit"‖salt) < random_group_share × 10000` and the lead passes every built-in rule. Otherwise `OK`.
- **Lost cooldowns** (days): no_budget 180, chose_competitor 365, not_interested 270, bad_timing 120, bad_fit 365, unreachable 90.
- **List matching.** Match types in order company_id, domain (plus aliases), registry_id, phone, name_std. `rule_id` = `<list_type>:<match_type>`.
- **Facts.** Listing facts are read from the company's latest raw lead (`leadrank/library/facts.py` `company_listing_facts`). Other facts are confirmed, unexpired #8 values. Unknown follows `on_unknown`; an unknown never rejects through a built-in rule.
- **Tables.** `exclusion_decisions` (`pass` = `guard` or the filter step id; only changed decisions written), `suppression_list` (`campaign_id` null for global; `list_type` dnc|customer|open_deal|competitor|country_dnc; `match_type`; `value`; `expires_at`).
- **PASS:** 1 `exclusions_60`: 60/60 decisions and reason codes; 2 exactly one decision per company per pass per run; 3 rejected leads never reach #4-#11 outputs (except profile-only stable fields); 4 `LOST_COOLDOWN` returns to continue the day after `expires_at`; 5 zero HTTP calls; 6 `filters_20`: every operator and `on_unknown` both ways, 20/20; 7 a post filter on a confirmed custom field rejects; 8 filter audit share is `random_group_share` ± 0.6% over 10,000 leads, stable membership; 9 three filter steps reject each lead at the first that can decide.
- **Data vs code.** Data: the plan's `filters`, the suppression CSV files. Code: `leadrank/steps/s03_exclusions.py` 696, `leadrank/sampling.py` 29.
- **Outside services.** None. **Determinism.** Hash-bucket sampling with a salt; fixed rule order.

### 4.4 Site crawl (part of #4, `spec/06-04-company-data.md` "Crawl")

- **Purpose.** Fetch a bounded set of each company's own pages once, shared by all campaigns.
- Home first; links plus sitemap. Kinds: home, about, team, imprint, careers, contact, blog, news, pdf, other.
- Fetch order: home, imprint, contact, about, team, careers, blog/news newest first, PDFs, the rest by shortest path.
- Page budget = the largest `max_pages_per_company` of the claiming campaigns. Robots: the strictest policy of those campaigns. The crawl stops at the first block.
- Page dates: JSON-LD, then meta, then sitemap lastmod, then Last-Modified. Never the footer year.
- Re-crawl when pages expire. Rows in `pages_checked`; readers use `site_pages` from the fetch cache (`raw_responses`).
- **PASS** (#4 checks 14-17): 14 on the world fixture the crawl finds home, imprint, contact, about, team and careers pages (≥ 95%) and classifies kinds; 15 asking again within TTL makes 0 new requests, cache hits counted; 16 every `published_at` has a JSON-LD, meta, sitemap or Last-Modified `date_source`, never a footer year; 17 blocked host, cooldown and robots-excluded pages give `pages_checked` rows and no candidates.
- **Data vs code.** Data: `leadrank/library/page_kinds.yaml` (67; 15 languages including regional, 7 kinds). Code: `leadrank/steps/s04_crawl.py` 216, `leadrank/sources/free/company_site.py` 936.
- **Outside services.** The company's own site. **Determinism.** Fixed fetch order; cache by request key.

### 4.5 Company data (#4)

- **Purpose.** Fill built-in and custom fields per company with a confidence.
- **Walk.** Sources ordered by kind (free, authenticated, paid), then `default_order`, then id. Each source is asked once per company per run. Stops at `target_confidence`.
- **Confidence** = source prior × factor: 0.8 for a text hint or a Maps category, 0.7 for `has_ecommerce` false, 0.5 for a name mismatch.
- Refresh by `max_age`. A `not_checked` is retried the next UTC day.
- Profile-only enrichment: stable fields for won, lost and open historic companies, free sources only, never DNC.
- **Built-in fields** (type, TTL days, target): sector_code code 365 0.8; founded_year integer 3650 0.8; ownership enum 365 0.7; parent_name text 365 0.7; branch_count integer 180 0.7; headcount integer 180 0.7; headcount_band band 180 0.7; revenue_cents money 365 0.8; profit_cents money 365 0.8; funding_total_cents money 180 0.7; last_funding_date date 180 0.7; payment_problems boolean 90 0.9; legal_status enum 90 0.9; website_language language 180 0.8; website_languages_count integer 180 0.8; has_ecommerce boolean 90 0.8.
- Stable: sector_code, founded_year, ownership, parent_name, headcount_band, gmaps_category, gmaps_categories, city, country.
- Custom field storage key: `cf_` + sha256[:12] of (type, values, range, question, collect).
- **Tool results to facts:** `found` gives the value or `value_if_found`; `not_found` gives `value_if_not_found` at confidence × 0.6; `not_checked` writes nothing.
- **Tables.** `company_field_candidates`, `step_costs`, `gate_decisions` (incl. `free_step_pass` rows, see 4.8), `raw_responses`.
- **PASS:** 1 with no paid sources, 0 paid calls and `cost_cents = 0`; 2 an unlisted paid source with a key is never called; 3 waterfall: free answer ≥ target means the paid source is not called, else called once in the paid phase; 4 every candidate has a real `raw_response_id` and `expires_at = fetched_at + ttl`; 5 expired fields re-fetched, fresh ones not; 6 `step_costs` equals the sum of `raw_responses.cost_cents`; 7 raw responses past `purge_after` deleted; 8 authenticated quota never exceeded; 9 `custom_fields_10`: paid fake called only in the paid phase where free tools failed; 10 `ai_question` without a verified quote discarded, same question on same page reused; 11 page instructions ignored (prompt-injection fixture); 12 profile-only enrichment: stable fields only, free sources only; 13 fields named only in a driver or segment are fetched. Checks 14-17: crawl (4.4).
- **Data vs code.** Data: `fields.yaml` 489, `gmaps_sectors.yaml` 67 (59 categories), `sources.yaml` 643, `tools.yaml` 272. Code: `leadrank/steps/s04_company_data.py` 1,050; `leadrank/sources/free/` registry 877, site_facts 379, directories 149, domain 126, listing 64; `leadrank/sources/base.py` 133; tools in section 6.
- **Outside services.** Registries, RDAP, DNS, directories, Apify enrichment actors, Claude (reader).
- **Determinism.** Fixed source order; cached responses; once-per-run asking.

### 4.6 Need and timing signals (#5, `spec/06-05-need-timing.md`)

- **Purpose.** Detect dated buying signals per company and offer.
- **Library** `leadrank/library/signals.yaml` (722 lines, 28 signals). Per signal: `categories`, `kind`, `polarity`, `group`, `weight_base`, half-life and max age, `stage_multipliers`, and patterns in en/nl/fr/de/es/sv or a `rule_id`.
- `defaults_by_kind`: need/timing weight 0.4 with p_meeting ×1.15; fit 0.3 with p_close ×1.1; warning 0.4 with p_meeting ×0.85.
- Examples: open_tender weight 0.9, half-life 30 / max age 90 days, p_meeting 1.8, p_close 1.2; insolvency_notice p_close 0.3; closing_down p_reached 0.7, p_close 0.4; temporarily_closed p_reached 0.6; hiring signals 30/120 days.
- Groups: site_age, site_quality, seo_basics, gmaps_presence, reputation, manual_process, hiring, expansion, funding, ownership_change, shop_launch, ads_activity, tender, agency, site_rebuild, inhouse_team, distress, temporary_closure.
- **Rule detectors** (`leadrank/signals/rules.py`): gmaps_claim_this_business; gmaps_rating_below_threshold (below 3.5 with at least 5 reviews); gmaps_temporarily_closed; fingerprint_old_cms; fingerprint_no_viewport; fingerprint_no_meta_description; fingerprint_ads_pixel; copyright_year_old (3 years or more); lighthouse below 50; wayback unchanged at least 4 years; ct_new_subdomain (shop prefixes, at most 1 year old); ads_library_active; tender_open_for_category.
- **Output.** One `signals` row per company, offer and signal: status found, not_found or not_checked; quote; url; evidence date (§6 #5 "As built (session 4)"); `expires_at` = run + half-life. `current_systems` holds detected systems.
- Quote check: exact substring, plus the company's domain or registry id on a third-party page.
- Unreachable leads are skipped. Lighthouse runs only if `scraping.lighthouse` allows.
- **PASS:** 1 `signals_30` (36 sites, six per language): at least 90% of found signals correct, plus a recall bar; 2 100% of verified quotes are exact substrings; 3 exactly one row per (company, offer, signal); 4 a blocked site gives only `not_checked` for site signals; 5 decay: half-life 30 at 30 days gives 0.5 × weight_base (1e-9), past max age ignored; 6 warnings lower P(won) (tested in #10); 7 robots `respect` never requests disallowed paths, `ignore` fetches them; 8 `scrape_10` off-site signals meet the check 1 bar, quotes name the company; 9 shared pages fetched once, no request to the own host after the crawl; 10 CAPTCHA host goes on cooldown, no evasion; 11 `need_tools_10` (Wayback, CT, RDAP, Lighthouse) finds labelled signals with dates; 12 tool-rule custom signal (Lighthouse < 50) found, not_found, not_checked correctly; 13 rejected or unreachable leads get no rows and cause no requests.
- **Data vs code.** Data: `signals.yaml` 722, `fingerprints.yaml` 81 (48 systems). Code: `leadrank/steps/s05_need_timing.py` 1,037; `leadrank/signals/` engine 373, matching 117, rules 512; `leadrank/sources/offsite/` base 303, linked 246, searches 563, `__init__` 45; `leadrank/sources/free/history.py` 230, `fingerprints.py` 157.
- **Outside services.** GDELT, TED, BOAMP, Meta Ad Library, iTunes, crt.sh, Wayback CDX, job boards, Nominatim, local Lighthouse.
- **Determinism.** One row per key; quotes verified against stored pages.

### 4.7 Contacts (#6, `spec/06-06-contact.md`)

- **Purpose.** Up to 3 reachable people per company and offer.
- `person_id = stable_uuid(company, normalised name)`. Proof TTL 90 days.
- Reachability: verified_direct; verified_switchboard (the Maps number when the site cannot be read); none. Flag `mobile_restricted`.
- Email status: verified (needs a verifier response), mx_valid_guess, unverified, invalid, none.
- Rank: target roles (learned after 10 won deals), then adjacent roles, then the rest; then freshness; then completeness. `contact_left` excludes the person for good.
- No request to the company's own host from this step. Paid contact sources: none built; a `use: paid` contacts step writes nothing.
- **Tables.** `contacts`, `company_reachability`, `contact_candidates`.
- **PASS:** 1 `contacts_30`: rank-1 has a target role in at least 85% where one exists; 2 no email `verified` without a verifier response id; 3 every `verified_*` reachability has a proof URL and a date within TTL; 4 `store_named_contacts=false` gives null `full_name`; 5 `contact_left` promotes rank 2 to 1; 6 no own-host request after the crawl, rejected leads get no contacts.
- **Data vs code.** Data: `roles.yaml` 251 (24 roles). Code: `leadrank/steps/s06_contact.py` 1,249, `leadrank/sources/free/people.py` 530, `leadrank/library/roles.py` 181.
- **Outside services.** DNS (MX). **Determinism.** Stable person ids; fixed rank order.

### 4.8 Spending gate (#7, `spec/06-07-spending-gate.md`)

- **Purpose.** Allow a paid enrichment call only when the lead could still be worth it.
- **Optimistic value:** p80 or the mean of the Beta posterior over every level the lead could fall into; the best fit rules; not_checked need, timing and fit signals count as found, warnings as not found; the best scope over the unknown drivers; reachability `verified_direct` when a paid contact source could improve it.
- Spec vs code: the spec says "p80 of the driver range"; the code takes the best of every possible scope (noted in the spec's "As built"). Followed: code.
- **Decision.** Continue only if value per hour is above 0 and at least the cutoff, and cost at most `gate_max_cost_ratio` 0.02 × optimistic E[revenue]. Check order: excluded, quota_exhausted, below_cutoff, cost_ratio. Cutoff from `queue_cutoffs`; 0 at cold start.
- Free and own-account calls skip the gate and are logged as `free_step_pass` (`leadrank/spending.py` `free_pass`). Spec vs code: "Runs" says every free call is logged; as built only #4 writes these rows. Followed: code.
- Apify lead sources (#13) are not gated.
- **Tables.** `gate_decisions`.
- **PASS:** 1 cutoff 5000 c/h: 4999 stops `below_cutoff`, 5000 continues; 2 cost ratio exceeded stops even above the cutoff; 3 monotonicity: filling an unknown never raises the optimistic value (1,000 random leads); 4 safety on `gate_500`: no stopped lead would have been queued with the paid data (measured: 184 stops, 0 false stops); 5 with no paid sources only `free_step_pass` rows; 6 no paid call before every free tool for the same fact, nor for a rejected lead.
- **Code.** `leadrank/steps/s07_gate.py` 815, `leadrank/spending.py` 69. **Outside services.** None.

### 4.9 Validation (#8, `spec/06-08-validation.md`)

- **Purpose.** Pick one confirmed value per field from all candidates.
- `trust = accuracy × confidence / prior` (capped at 1). `score = trust × 0.5^(age/ttl)`.
- Confirmed when two independent origins agree, or trust ≥ 0.9, or trust ≥ target. `origin` decides independence.
- Conflict when the second score ≥ 0.8 × the first: value null, review item.
- Agreement: numbers within 15% or the same band; `founded_year` within 1; sector codes by prefix.
- Rejected values: expired, out_of_range, inconsistent, lower_score. 6 consistency rules become flags.
- **Tables.** `company_record`, `company_record_summary`, `rejected_values`. `confirmed_values()` is the only reader.
- **PASS:** 1 `validation_50`: at least 95% of confirmed values right, 100% of injected conflicts `conflicting` with a review item; 2 no #9/#10 row cites an unconfirmed driver (listing facts excepted); 3 raising one source's accuracy changes winners only where expected; 4 an expired candidate never wins; 5 `record_hash` stable for unchanged inputs; 6 custom fields confirm at their `target_confidence`.
- **Code.** `leadrank/steps/s08_validation.py` 1,121. **Outside services.** None.

### 4.10 Deal value (#9), 4.11 Probability (#10), 4.12 Scoring and routing (#11)

Formulas in section 5.
- **Tables.** `deal_value_estimates`, `probability_estimates`, `lead_scores`, `assignments`, `queue_cutoffs`, `snapshots` (insert-only by trigger), `model_registry`.
- **PASS #9:** 1 no history: `price_list_prior`, price equals hand calculation on 5 leads (±1 cent); 2 floor ≤ price ≤ ceiling on every row; 3 after 300 simulated quotes the price is within 10% of the true optimum; 4 won deals move `blend_weight_data` as n/(k+n); 5 unknown drivers widen the range; 6 a won deal one half-life old counts 0.5; 7 fixed price recommends `list_cents` when no drivers.
- **PASS #10:** 1 no history, no evidence: values equal priors, method `prior`; 2 one warning gives strictly lower `p_won`, listed in `top_factors`; 3 signals 10 days old beat 200 days old on `timing_score`; 4 p10 ≤ p ≤ p90 and same seed same values; 5 per-stage ECE ≤ 0.03 on 5,000 simulated attempts; 6 training reads only `features_at_time`; 7 age: ×1.3 one half-life old gives 1.3^0.5; 8 groups: ×1.3 and ×1.2 in one group give ×1.3, in two groups ×1.56; 9 no fit rule where the level measures the field; 10 history channel and age rules; 11 a lead takes the first matching segment.
- **PASS #11:** 1 `scoring_100`: order and `revenue_per_hour_cents` match (±1 cent), cutoff right; 2 queue hours ≤ 0.9 × capacity, random ≤ 0.1 × (plus one lead); 3 random share 10% ± 0.6% over 10,000, stable over 30 runs; 4 every assignment has a snapshot, UPDATE fails; 5 queued leads show fit, timing, price, band and a reason; 6 no two queued leads share a parent group; 7 re-run gives identical assignments; 8 two campaigns on 50 shared companies: no double queue, random never displaced, slots refilled; 9 `pilot_60`: low segment gets its pilot share; 10 `FILTER_AUDIT` leads never queued, hours within `filter_audit_share`.
- **Code.** `leadrank/steps/s09_deal_value.py` 846; `s10_probability.py` 1,534; `s11_scoring.py` 1,751; `leadrank/queue_export.py` 228. Data: `leadrank/library/priors.yaml` 57.
- **Outside services.** None. **Determinism.** Seeded Monte Carlo; half-up rounding to whole cents; ties broken by id; only changed rows written.

## 5. The scoring method

**Ranking** (§1, #11). Per lead and offer, in cents per hour:
- `P(won) = p1 × p2 × p3 × close_multiplier` (p1 reached, p2 meeting, p3 close).
- `value_if_won = price × expected_periods × margin_share`.
- `score = (P(won) × value_if_won − future_cash_cost) / E[hours]`. A lead ranks by its best offer.

**#9 Deal value:**
- `scope = list × Π driver multipliers`. An unknown driver is 1.0 for the point estimate; its range is its bucket multipliers plus 1.0.
- Curve `a(p) = 1 / (1 + exp(k(p − m)/m))`, `m = scope × blend`, blend = `(k_b×1 + n×r)/(k_b + n)` with k_b 10, `r` = weighted median of won price / scope, clipped to [0.25, 4]. One median per offer; no segments (spec text mentions a segment median; followed: code).
- Quote mode: grid of 101 points `floor + round(i(ceiling − floor)/100)`, i = 0..100, half up; maximise `p × a(p)`; the lowest price wins ties; band = points with at least 0.95 of the maximum. (Spec check 1 says 100 steps; code has 101 points. Followed: code.)
- Fixed mode: list × drivers, clipped to [floor, ceiling].
- Curve fit at ≥ 30 effective quotes: logistic of won on price/scope (linear in the ratio, not log, since session 9), `β0 = k`, `β1 = −k/m_ratio`, L2 pull of one pseudo-observation toward the prior, k in [0.5, 20].
- `close_multiplier = a(p)/a(list)`, clipped to [0.3, 1.5].
- `model_registry` targets: deal_value `{scope_ratio}`, price_curve `{slope_k, m_ratio}`.

**#10 Probability:**
- Beta posterior mean `(k·p0 + s)/(k + n)`, s successes in n effective trials (age-weighted).
- Levels in order: offer×sector×size, offer×segment, offer×size, offer, all. The first with ≥ 30 effective trials is used. At a narrower level, `p0` is the posterior mean of each broader level in turn (`all` → `offer` → `offer×size` → `offer×segment`), strength staying k (`BaseRates.prior_for`; changed in session 14, found by check S6). With any counts the method is `segment_beta`.
- Priors (`priors.yaml`): p_reached 0.30 k 20 (model at n 300, min 30); p_meeting 0.10 k 20 (300/30); p_close 0.20 k 10 (150/30); max_dial 6; minutes per dial 3 k 10; minutes per conversation 10 k 10; hours meeting 1.5 k 5, proposal 3.0 k 5, close 1.0 k 5; deal value k 10, model at 30 won.
- Reachability: direct ×1.3, switchboard ×1.0, none sets p_reached to 0.
- Signal effect: `m_eff = m^f`, `f = 0.5^(age/half_life)`; f = 0.3 when undated; 0 past max age. One signal per group: the largest |ln m_eff|; ties alphabetical.
- No fit rule on a field the chosen level already measures.
- Multipliers multiply, capped per stage to [0.2, 3.0]; then `p = min(1, base × total)`.
- `timing_score`, `fit_score` = `floor(100·σ(Σ) + 0.5)`. Timing sums polarity × weight_now, one per group. Fit sums fit signals plus ln of fit-rule multipliers.
- Monte Carlo: 2,000 draws, seed `sha256(seed|campaign|company|offer)`, gives p10 and p90 (`rph_p90`).
- Stage models once promoted: `logit p = logit(base) + Σ β·x`, features `fit:`, `signal:`, `reach:`, `intercept`.
- `borrow_from` adds another campaign's counts as pseudo-counts, at most `max_pseudo_count`.

**#11 Hours and cost:**
- `q = 1 − (1 − p1)^(1/N)`, N = max_dial; `exp_dials = (1 − (1 − q)^N)/q`.
- `E[hours] = exp_dials × min_dial/60 + p1 × min_conv/60 + p1·p2·(h_meet + h_prop) + p1·p2·p3 × h_close`.
- `future_cash = (exp_dials × min_dial + p1 × min_conv) × telephony_cost_cents_per_min`.
- Learned hours use the campaign's own attempts only.

**#11 Routing:**
- Eligibility order: excluded; mobile_restricted or no reachability; no rep language; other campaign active.
- Random group: `share_bucket(campaign‖company‖offer‖salt) < share × 10000`; ordered randomly by sha256.
- Filter audit: up to `filter_audit_share` of the random group's hours.
- Pilot: while reached own attempts < `pilot_min_reached`, up to `pilot_min_share` of the queue per segment.
- By score: descending, then timing score, then company_id. A score ≤ 0 is never queued. `max_queued_per_parent_group` 1; identity clusters count as one.
- Each arm fills while below its share (one lead of slack). Capacity is hours per period (day or ISO week).
- Cutoff = the lowest score queued by score; 0 if capacity was not filled.
- Across campaigns: random beats queue, then the higher score, then the smaller campaign_id.

## 6. Lead sources and tools

**Lead sources** (`leadrank/library/lead_sources.yaml` 726 lines, 18 entries; the same ids also in `sources.yaml` 643 lines, 49 entries). Prices are cents per result, plus per-run fees.

| Source | Kind, price | Query | Area | Extra fields | Code (lines) |
|---|---|---|---|---|---|
| `apify_google_maps` | paid, actor `compass~crawler-google-places`, 0.4 (setting 400/1000) | term, language | country + city/postal_code | gmaps_* listing facts | `sources/lead/google_maps.py` 133 |
| `lead_registry_fr` | free, recherche-entreprises.api.gouv.fr, no key, 25/page, cap 10k | NAF sector_code | department/region/postal_code | sector_code, founded_year, headcount_band; skips `opposition_diffusion_commerciale` | `registry_fr.py` 166 |
| `lead_directory_europages` | free, www.europages.co.uk, JSON-LD | term | 10 countries | founded_year, headcount_band | `europages.py` 187 |
| `lead_procurement_ted` | free, api.ted.europa.eu, award notices of last 365 days, EU+EEA | cpv | country | none | `ted.py` 246 |
| `apify_goudengids_nl` | paid memo23, 0.7 + 1/search | term | NL city | none | `directories.py` 308 |
| `apify_pagesdor_be` | paid memo23 | term, language | BE city | KBO number | `directories.py` |
| `apify_pagesjaunes_fr` | paid memo23 cheerio, 0.2 | activity | FR city | sector, founded, headcount | `directories.py` |
| `apify_gelbeseiten_de` | paid plowdata, 0.2 | term | DE | none | `directories.py` |
| `apify_kvk_nl` | paid nocodeventure, 0.46 + 5/run, prior 0.95 | term | NL | none | `registers.py` 206 |
| `apify_northdata` | paid solidcode, 0.475, 16 countries | term | country | founded | `registers.py` |
| `apify_allabolag_se` | paid logiover, 0.35 | term | SE | sector, founded | `registers.py` |
| `apify_linkedin_jobs` | paid curious_coder, 0.2 | keywords | none | none | `job_boards.py` 301 |
| `apify_indeed_jobs` | paid valig, 0.01 + 1 | keywords | none | headcount | `job_boards.py` |
| `apify_nationalevacaturebank_nl` | paid blackfalcondata, 0.15 | keywords | none | none | `job_boards.py` |
| `apify_exhibitor_lists` | paid skython, 0.5 + 1, worldwide | fair_url | none | none | `marketplaces.py` 144 |
| `apify_clutch` | paid epctex, 0.48 + 1 | term | none | founded, headcount | `marketplaces.py` |
| `apify_hitta_se` | paid powerai, 0.5 + 18 | category | SE | none | `directories.py` |
| `apify_telecontact_ma` | paid normdata, 1.3 + 0.3 | term | MA | founded, headcount | `directories.py` |

- Paid ones need `APIFY_TOKEN` (via `secret_env`) and host api.apify.com; shared actor code `sources/lead/actor.py` 272, `apify.py` 427, `base.py` 318.
- Europages' robots.txt disallows all; it is listed with that note (leadrank's default robots policy is `ignore`).
- **Mapping** (§5.3): `title` → `company_name` (empty title: row invalid); `website`; `phoneUnformatted` else `phone`; `countryCode` (inferred if missing); `city`; `scrapedAt` → `fetched_at`; whole item → `raw_payload`. Free sources add `raw_payload.lead_facts`, `lead_fields`, `raw_response_id`, `lead_source`, `source_step`. Per-actor field maps are data in `lead_sources.yaml`.
- **Listing facts:** `fields.yaml` defines 71 (`gmaps_*`, `frreg_*`, `europages_*`, `ted_*`, per-actor prefixes); full list §4.8.
- **Admission rules** (§4.6, `spec/05-external-inputs.md`): public data only (or the person's own account); no CAPTCHA solving, account rotation or non-public data; a published price; maintained; results give a name plus a website, phone, registry id or address.

**Data sources** (§4.6 A, `sources.yaml`). Accuracy priors: registry 0.95, site 0.85, gmaps 0.8, directories 0.7, social 0.6, paid/authenticated 0.75, inferred 0.5.
- Free: `apify_gmaps` (stored payload); `web_company_site`; `web_job_boards`; `web_news` (GDELT); `web_reviews`; `web_directories` (Europages); `web_social_public`; `web_maps_public` (Nominatim); `web_tenders` (TED, BOAMP); `web_events`; `web_ads_transparency` (Meta, `META_AD_LIBRARY_TOKEN`); `web_app_stores` (iTunes); `whois_rdap`; `ct_logs` (crt.sh, 5/min); `wayback_cdx` (10/min); `lighthouse_local`; `dns_records` (dns.google); `html_fingerprints`; `jsonld_meta`; `pdf_text`.
- Registries: `registry_fr` (API), `registry_be` (KBO pages), `registry_se` (Bolagsverket, `BOLAGSVERKET_CLIENT_ID`/`SECRET`), `registry_nl` and `registry_ma` (planned; id read from the imprint).
- Paid: `claude_reader`; Apify enrichment actors (12c) through `run-sync-get-dataset-items?timeout=120`, cached: `apify_company_by_domain` (b2bsearch, $5.50/1000, prior 0.75), `apify_northdata_profile` (0.85), `apify_tech_stack` (scrapemint, $0.01, 0.8), `apify_facebook_page` ($12/1000, 0.6).

**Tool menu** (`leadrank/library/tools.yaml` 272 lines, 14 tools). Result shape: `status found|not_found|not_checked`, `value`, `quote`, `url`, `observed_at`, `confidence`, `raw_response_id`.

| Tool | Source | Cost class | Returns | Code |
|---|---|---|---|---|
| jsonld_value | jsonld_meta | none | int, num, text, date, bool | `tools/company.py` 199 |
| dns_check | dns_records | request | bool, text | `tools/company.py` |
| domain_age | whois_rdap | request | number | `tools/company.py` |
| registry_value | country pack registry | request | text, int (spec: "the registry's value"; followed `tools.yaml`) | `tools/company.py` |
| page_pattern | web_company_site | none | bool, text | `tools/pages.py` 227 |
| page_count | web_company_site | none | int | `tools/pages.py` |
| tech_fingerprint | html_fingerprints | none | bool, text | `tools/pages.py` |
| sitemap_stats | web_company_site | none | int, date | `tools/pages.py` |
| lighthouse_score | lighthouse_local | heavy | int | `tools/offsite.py` 258 |
| archive_history | wayback_cdx | request | num, date | `tools/offsite.py` |
| new_subdomain | ct_logs | request | bool, date | `tools/offsite.py` |
| offsite_pattern | a named source | heavy | bool, int, date | `tools/offsite.py` |
| apify_lookup | a named paid actor | paid | per output | `tools/apify.py` 209, `sources/paid/apify.py` 462 |
| ai_question | claude_reader | paid | any type, with quote | `tools/reader.py` 481 |

- Shared tool code: `tools/__init__.py` 303, `tools/paid.py` 33.
- **Reader** (`ai_question`): effort low, structured output, through the fetch layer as `claude_reader`, cache TTL 365 days. The quote must be at least 8 characters and an exact substring of the normalised page, else `not_checked` (final). Pages sorted: ok status, kind order, path length, URL. Team pages are not sent where `store_named_contacts` is false.

## 7. Learning and feedback

**#1 Outcomes** (`spec/06-01-outcomes.md`, `leadrank/steps/s01_outcomes.py` 1,045):
- Inputs: `deal_events` (dial, reached, meeting_booked, meeting_held, proposal_sent, won, lost, abandoned, opt_out; `channel`; `history_level`), `call_logs`, `invoices`, `payments`, `field_confirmations`.
- Outputs: `outcomes` per attempt with `arm` queue|random|manual|historic; `funnel_summary`; `signer_roles`; `data_gaps` (9 codes).
- Censoring of open attempts; `abandon_after_days` 60. An opt-out writes a global DNC row.
- PASS: 1 empty database gives 0 outcomes and `NO_OUTCOMES` gap; 2 `outcomes_basic` (40 attempts) equals the expected CSV exactly; 3 open attempts not in denominators; 4 `features_at_time` equals the snapshot byte for byte; 5 two runs identical, no duplicates; 6 `do_not_call` creates a global suppression row in the same run; 7 `funnel_summary` rows per segment, search string and channel.

**#1b History and evidence** (`spec/06-01b-history.md`):
- Levels customers, deals, activity; each teaches different rates (table in §6.1b). Age weight `0.5^(age/half_life)`. Stable facts only.
- Builds the evidence pack (section 3). `evidence_hash` leaves out market data, effective counts, `as_of` and open attempts.
- PASS: 1 `history_customers_20` imported and matched; 2 `history_deals_40` won, lost, open with dates and channels; 3 `history_activity_200`: reach trials only from outbound calls; 4 re-import adds nothing, a changed or invalid row is an error naming its line; 5 leakage: unstable facts never change the pack; 6 privacy: no names, domains, phones, emails or URLs in the pack, cells ≥ 5 companies; 7 same database and date give the same `evidence_hash`; 8 every pack rate equals a direct query.
- Code: `leadrank/importers/history.py` 750, `leadrank/history.py` 104, `planner/evidence_builder.py` 724, `planner/evidence.py` 231.

**#12 Feedback** (`spec/06-12-feedback.md`, `leadrank/steps/s12_feedback.py` 252, `leadrank/feedback/` report 1,255, models 355, accuracy 310, stats 279, calibration 175, data 161, economics 161, arms 159):
- `arm_comparison`: reached, meetings and revenue per hour; bootstrap 5,000 resamples, seeded, pooled. Verdicts insufficient_data (< 30 per arm), queue_better, random_better, no_difference (within ±0.2 × random), inconclusive; `weeks_to_answer` (minimum 5 events).
- `calibration_report`: deciles, Brier, log loss, ECE with 10 bins.
- `source_accuracy`: Beta with k 10 around the prior. Inputs: confirmations, resolved conflicts, call results (wrong_number and contact_left count as incorrect). A source below 0.5 after 10 checks is used last.
- `step_economics`: cost per success; new source order applied only if `auto_apply_source_order`.
- Stage models: trained at `min_n`; time split, last 20% holdout; promoted when Brier and log loss are both 2% better and ECE ≤ 0.05; L2 penalty `k·p0(1−p0)` toward ln m. Retrain on Mondays or after 50 new closed attempts. Stored in `model_registry` with version numbers.
- Reports daily and weekly: plan check, list quality, segments and pilot, filter audit, rank check, re-plan suggestions, pipeline flags.
- PASS: 1 0 outcomes: every report `insufficient_data`, no model; 2 truly better queue gives `queue_better` before 400 closed per arm; 3 random ranking gives `queue_better` in at most 5% of 50 seeds; 4 worse model never promoted, better one used by #10; 5 20 wrong confirmations lower a source's accuracy and flip #8 winners; 6 plan check counts match direct queries; 7 too little data reads `inconclusive`, not `no_difference`; 8 early metrics share one window; 9 `wrong_number` results lower phone accuracy; 10 anchored model equals log multipliers with no data; 11 report sections present with matching counts; 12 per-step pipeline stats.

## 8. Personal data and legal rules

- **Country packs** (§4.5) as listed in section 2. For shared data, the strictest pack among claiming campaigns wins.
- **Purge** at the end of `daily` (`leadrank/privacy.py` 157): names blanked in countries with `store_named_contacts` false; personal data older than the shortest `retention_days_personal` blanked (365 when no campaign); `raw_responses` deleted past `purge_after` (`retention_days_raw`).
- Opt-outs are global and permanent. `one_open_attempt_per_company`.
- Sweden: a sole trader's personal number is never stored.
- **Never list** (§4.6): no CAPTCHA or challenge solving; no getting past a paywall or login without the person's own account; no evasion by proxy or fingerprint; no non-public areas.
- **AI rules** (§4.9, #0): AI writes no code; page text is data, never instructions; no quote means no answer; no AI decision about a single lead. The planner request gets a privacy scan (P1 check 10).
- **Fetch rules** (§4.6): one client with `scraper_user_agent`; 20 requests per host per minute (max 120) or the source's lower limit; back-off on 429, 5xx and timeouts (2 retries, 2 s then 4 s or Retry-After; over 5 minutes is an error); at most 5 redirects; cache by request key, 2xx/404/410 for 7 days by default; blocks (challenge pages, CAPTCHA, 403) put the host on a 7-day cooldown (`host_cooldowns`); `max_file_mb` 20.
- **Robots.** leadrank's default `robots_txt_policy` setting is `ignore`; a campaign may set `respect`. (The platform owner requires robots always respected; that is a platform rule, not leadrank's.)
- **Spending caps.** §4.6: spending is capped per tool and per run, not by a monthly budget. leadrank has no monthly cap and no per-tenant meter.

## 9. Test assets for a parity measure

**Labelled samples:**
- `samples/apify_google_maps_sample.json` (5,312 lines, 60 items) with `samples/expected.csv` (60 labelled rows: true_company, match status and rule, pre decision, reason code; planted cases 0-59 described in `samples/README`). Generator `samples/generate_sample.py` 322.
- `tests/fixtures/` (each with expected labels): `intake/` (intake_200, claims_20), `exclusions/` (exclusions_60, filters_20), `signals/` (signals_30: 36 sites, 240 labels, 76 non-matches), `offsite/` (scrape_10, need_tools_10), `contacts/` (contacts_30), `validation/` (validation_50), `outcomes/` (outcomes_basic + expected CSV), `history/` (customers_20, deals_40, activity_200 + labels), `deal_value/` (leads_5), `scoring/` (scoring_100, pilot_60), `gate/` (gate_500), `world/` (seed 7, 12 companies), `lead_sources/` (pages), `apify_actors/<id>.json`, `apify_enrichment/<id>.json`, `planner/` (clinic_reply, enrichment and scoring replies), `fetch/`.
- Fixture generators: `tests/*_fixtures.py` (intake 742, exclusions 836, signals 468, offsite 315, contacts 385, validation 310, outcomes 722, history 364, scoring 259, gate 97).
- Fakes: `tests/fake_apify.py` 256, `fake_claude.py` 185, `fake_tools.py` 26, `netmock.py` 477, `feedback_sim.py` 46; `tests/e2e/world.py` 1,737 (`generate_world`), `world_sites.py` 689, `callcentre.py` 354, `sim.py` 234.

**Full-system checks** (`spec/07-system-checks.md`, `tests/e2e/test_system_*.py`):
- S1 cold start: empty history, 1,000 raw leads, all steps ok, every eligible lead scored with `method = prior`, a queue exists.
- S2 free-only: no paid sources gives 0 paid requests and `cost_cents = 0`; scraping follows the robots policy.
- S3 contracts: a malformed row in any step's output fails that run; the next step reads the last good run.
- S4 idempotency: a second `daily` writes no new output rows; assignments identical.
- S5 determinism: two fresh databases, same inputs and seed, byte-identical `lead_scores` and `assignments`.
- S6 learning: 90 simulated days (about 3,000 attempts) move methods off `prior`, ECE ≤ 0.05, queue ≥ 1.3× random.
- S7 freshness: 200 days with no data: every expired fact refreshed or marked expired, never a winner.
- S8 compliance: an opt-out leaves every queue after the next run; no names where barred; raw data purged; no lead without a rule pack.
- S9 no leakage: snapshots immutable; training only from `features_at_time`.
- S10 throughput: 5,000 new leads at 300 ms latency in ≤ 2 h on 4 vCPU, per-host limits kept (1.44 h measured with lanes).
- S11 never blocks: 50 injected conflicts become review items and all 50 leads are still scored.
- S12 two service lines: two campaigns with overlapping leads get own queues; shared pages fetched once; no company in two queues.
- S13 inputs, not code: a third campaign added by `campaign apply` or `campaign plan` only; any bad value rejected.
- S14 blocks: 403, CAPTCHA and 429 hosts get cooldown or back-off, no evasion, leads still scored with `not_checked`.
- S15 own accounts: none listed gives 0 logged-in requests; quota never exceeded; `source_id` carried to #8.
- S16 planned campaign: a brief plus mocked replies for three stages plans and runs.
- S17 warm start: history at three levels imported and used by the first plan.
- S18 order and AI timing: free before paid per lead; each AI call after its inputs exist.
- S19 lead sourcing: two overlapping campaigns, simulated Apify: scraped to the end, never twice.
- S20 pipelines: two different planned pipelines each run their own order.
- S21 any B2B offer: a fixed-price monthly subscription offer is added and ranked.

## 10. Plumbing the platform would not need

| Area | Files (lines) |
|---|---|
| CLI | `leadrank/cli.py` 835 |
| Admin API and jobs | `leadrank/admin/api.py` 315, `jobs.py` 441, `worker.py` 330, `__init__.py` 6 |
| Run lock | `leadrank/runlock.py` 218 |
| YAML loading and settings | `leadrank/config/campaigns.py` 427, `settings.py` 220 (`config/campaign.py` 2,062 also holds the format validation) |
| CSV importers | `leadrank/importers/raw_leads.py` 170, `outcomes_csv.py` 265 |
| Own database layer | `leadrank/db/schema.py` 1,457; 17 migrations, 3,493 lines; `devdb.py` 55, `localpg.py` 109, `engine.py` 54, `migrate.py` 27 |
| Runner shell | `leadrank/runner.py` 572; `leadrank/pipeline/runner.py` 724, `model.py` 289, `show.py` 172, `state.py` 142 |
| Fetch layer | `leadrank/fetch/` client 1,273, lanes 333, lighthouse 194, render 147 (Playwright), blocks 149, html 143, store 116, robots 107, types 101, ratelimit 72, pdf 53, `__init__` 59; `leadrank/parallel.py` 274 |
| Contracts | `leadrank/contracts/` about 1,500 |
| Small helpers | `leadrank/review.py` 191, `ids.py` 101, `clock.py` 46 |

Lanes: `fetch_workers` 8, `run_budget_minutes` 120, waits capped at 70% of it.

## 11. Capabilities by stage (REQUIREMENTS section 15)

Source lines are under `leadrank/`; test lines are under `tests/` (unit, pipeline and fixture generators; e2e excluded, 7,239 lines in all).

| Stage | Capability | Source files (lines) | Tests (lines) |
|---|---|---|---|
| 1 | Plan format, versions, guardrails | `config/campaign.py` 2,062; `pipeline/check.py` 616; `library/` menus 487, facts 549, `__init__` 628, iso 46; YAML 3,758 | foundation campaign/format/custom-fields/tools 1,396 |
| 1 | Planner #0 | `planner/` 7,082 incl. prompts | `planner/` 3,843 + `pipeline/test_p3_signal_weights.py` 59 |
| 1 | Sourcing #13 with Google Maps | `steps/s13_sourcing.py` 1,584; `sourcing/` 987; `sources/lead/` apify, base, actor, google_maps, init 1,244 | `steps/test_s13_sourcing.py` 887 + `pipeline/test_l2_daily.py` 47 |
| 1 | Intake #2 | `steps/s02_intake.py` 1,071; `identity.py` 309 | 1,086 + fixtures 742 |
| 1 | Exclusions and filters #3 | `steps/s03_exclusions.py` 696; `sampling.py` 29 | 1,112 + fixtures 836 |
| 1 | Deal value #9 | `steps/s09_deal_value.py` 846 | 634 + 72 |
| 1 | Probability #10 | `steps/s10_probability.py` 1,534 | 1,069 + 55 |
| 1 | Scoring and routing #11 | `steps/s11_scoring.py` 1,751; `queue_export.py` 228 | 1,224 + 137 + fixtures 259 |
| 1 | Purge and country rules | `privacy.py` 157 | in e2e S8 |
| 1 | Pipeline runner (spine, refresh) | see section 10 | `pipeline/test_b1_*` 1,206 + conftest and fakes 595 |
| 2 | Site crawl | `steps/s04_crawl.py` 216; `sources/free/company_site.py` 936 | 369 + 346 |
| 2 | Company data #4 | `steps/s04_company_data.py` 1,050; `sources/free/` registry, site_facts, directories, domain, listing 1,595; `sources/base.py` 133 | `steps/test_s04_sources.py` 427 + `pipeline/test_s04_company_data.py` 938 |
| 2 | Tools incl. reader and Apify lookup | `tools/` 1,710; `sources/paid/apify.py` 462 | 245 + 448 + 410 + 339 |
| 2 | Need and timing signals #5 | `steps/s05_need_timing.py` 1,037; `signals/` 1,002; `sources/offsite/` 1,157; `sources/free/history.py` 230, `fingerprints.py` 157 | 725 + 568 + 514 + fixtures 783 |
| 2 | Contacts #6 | `steps/s06_contact.py` 1,249; `sources/free/people.py` 530; `library/roles.py` 181 | 208 + 518 + fixtures 385 |
| 2 | Spending gate #7 | `steps/s07_gate.py` 815; `spending.py` 69 | 701 + 113 + fixtures 97 |
| 2 | Validation #8 | `steps/s08_validation.py` 1,121 | 744 + 161 + fixtures 310 |
| 3 | Other lead sources | `sources/lead/` registry_fr 166, europages 187, ted 246, directories 308, registers 206, job_boards 301, marketplaces 144 (1,558) | `steps/test_l2_lead_sources.py` 832 + `test_l3_apify_actors.py` 567 |
| 3 | Country registries SE and MA | in `sources/free/registry.py` | `steps/test_countries_se_ma.py` 503 |
| 4 | Outcomes #1 | `steps/s01_outcomes.py` 1,045 | 822 + fixtures 722 |
| 4 | History #1b | `importers/history.py` 750; `history.py` 104 | 1,121 + fixtures 364 |
| 4 | Feedback #12 | `steps/s12_feedback.py` 252; `feedback/` 2,855 | 597 + 462 + 162 + 48 |

Notes on the assignment: listing-fact filters (stage 1) read raw lead payloads directly and do not need #8; facts filters after enrichment need #8 (stage 2). #10 and #11 run on priors alone without #1 (check S1), so outcomes sit in stage 4.

## Spec and code disagreements found

1. Gate driver value: spec "p80 of the range", code "best scope". Followed: code.
2. Gate free-pass logging: spec "every free call", code only #4. Followed: code.
3. Planner self-start: `docs/AUDIT-lead-methodology.md` says the planner never runs by itself; the blocks redesign (§4.11, #0) runs it at the start of every `daily`. Followed: spec and code (they agree).
4. Deal-value check 1: 100 steps in text, 101 grid points in code. Followed: code.
5. Price curve fit: linear in price/scope since session 9 (older text says log). Followed: code.
6. #9 segment median: mentioned in spec text, not built (one median per offer). Followed: code.
7. `registry_value` return type: spec "the registry's value", `tools.yaml` text and int. Followed: `tools.yaml`.
8. Paid contact sources: allowed by the format, none built. Followed: code.
9. #10 prior shrinkage: the older text shrinks narrow levels toward the plan's prior; session 14 (found by S6) shrinks toward the broader posterior. The spec's later note matches the code. Followed: code.
10. Robots: §4.6 lets a campaign choose; leadrank's setting default is `ignore` and the S2 example runs with `ignore`. Stated as found.
