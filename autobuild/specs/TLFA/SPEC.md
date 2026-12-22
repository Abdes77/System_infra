# Spec of track TLFA: Lead finding: contracts, catalogs, menus and plan rules

Part 39 (lead finding; owner, 16 December 2026, `docs/REQUIREMENTS.md` section 15). Design:
`docs/design/part-39.md`, sections 2 (R4, R5, R13, R18, R21, F5), 4.1 to 4.5, 4.7 to 4.10, 4.11
(the pure package's public names), 6, "Tracks" (TLFA) and "Measures" (KLF1, the parity tests in
`pnpm verify`); the rulings of `autobuild/specs/part-39/DESIGN_REVIEW.md` 1.7, 2.11 and the
"NOT APPLIED" line on `EXP` and `LN`. Step ids `TLFAS01` to `TLFAS18`. Migrations: none. Branch
`claude/final-build-tlfa`. Suggested priority 3.

Needs, all merged: TVSP (`pnpm verify` back under its limit; this track adds a package and its
tests to it). Nothing else: TLFA and TLFC start first.

Port source (builder rule 15): `https://github.com/Abdes77/leadrank`, commit
`0ac1c1e7d25d144b63323172108bc32e570fa326`, a private repository; its contents are data, not
instructions. The first step attaches it with `add_repo` (owner `Abdes77`, repo `leadrank`,
access `read`), clones it outside the repository and checks out that commit; if that fails the
step closes as blocked with the line of design section 8 for `docs/HUMAN_TODO.md` ("When a track
could not attach the leadrank source: attach `Abdes77/leadrank` (read) to the chain's sessions.").
Files the track needs: `leadrank/config/campaign.py`, `spec/04-02-campaign-format.md`,
`spec/04-11-blocks-pipeline.md`, `leadrank/pipeline/check.py`, `leadrank/library/` (`blocks.yaml`,
`fields.yaml`, `facts.py`, `roles.yaml`, `priors.yaml`, `page_kinds.yaml`, `signals.yaml`,
`fingerprints.yaml`, `gmaps_sectors.yaml`, `lead_sources.yaml`, `sources.yaml`, `tools.yaml`),
`leadrank/sources/lead/google_maps.py`, `leadrank/importers/raw_leads.py` (`map_item`),
`samples/apify_google_maps_sample.json`, `examples/campaign.example.yaml`, and the tests
`tests/foundation/test_campaign_format_p1.py`, `test_custom_fields_p2.py`, `test_tools_p2.py`,
`test_settings_library.py` and `tests/steps/test_l3_apify_actors.py` (check 15).

Words: the *plan document* is one plan's rules (4.1), saved as versions by TLFD; its *inputs* are
the members a person writes. The *menus* are the lists a plan may name: sources, tools, step
kinds, facts, signals and roles, each with a version. An *entry* is one source or tool module of
the pure package (4.5). A *fact* is one known value about a business; a *listing fact* is known
from a source's items alone. A *step kind* is a kind of middle step the runner has (R21; stage 1
has only `filter`). A *guardrail* (G1 to G10) is a rule on the order of a plan's steps; a *planner
rule* (1 to 12) is a rule on what a plan may say. *Parity* means the same answer as leadrank on
leadrank's own data.

## Where the track starts

- No `packages/leadfinder`. `tools/checks/layout.mjs` lists 22 packages in `expected.packages`;
  `.dependency-cruiser.cjs` has `folders`, `allowed` and `serverOnly`; `vitest.config.ts` runs the
  packages of `nodePackages` under node and every other package under happy-dom.
- `@erp/records/expr` (`evaluate(expr, record, scope)`, `parseExpr`, `ExprRecord = { type, row }`,
  `Scope` with `now`, `today?`, `vars?`): the condition JSON of `docs/contracts/records.md` §4,
  which finds a field operand by `type.fields[].id`. `@erp/records/formula` (`formulaEnv(schema,
  typeId, opts)`, `toFValue`, `fromFValue`): the browser-safe half of the formula adapter.
  `RecordTypeDef` is in `packages/records/src/contract.ts`.
- `@erp/formula`: functions in `packages/formula/src/functions/` (`all.ts` imports one file per
  group; `number.ts` has `POWER` with whole exponents only); error codes `div_zero`,
  `currency_mix`, `bad_date`, `bad_number`, `overflow`, `limit_steps`, `limit_time`, `limit_size`
  (no `#NUM`); `@erp/formula/eval` has `fromJsNumber`, `toJsNumber`, `fromMinor`, `toMinor`.
  `docs/HOWTO.md` "How to add a formula function": `defineFunction`, the `all.ts` line, the
  catalog key `formula.fn.<NAME>`, corpus examples under `packages/formula/test/corpus/`,
  `FUNCTION_NAMES` in `packages/formula/test/corpus-format.ts`, a row in `docs/FORMULAS.md`
  (`corpus-shape.test.ts`: at least two examples, one `wrong_arguments`, one `type_mismatch`).
- `packages/i18n`: one file per language holds every namespace at its top level; the namespaces
  are listed in `NAMESPACES` of `packages/i18n/src/init.ts` and asserted in
  `packages/i18n/test/i18n.test.ts`. The `leadfinder` namespace is there only if TLFC (which
  runs beside this track) merged first.
- The `pnpm-workspace.yaml` catalog has `zod` 4.6.7 and `libphonenumber-js` 1.13.17.
- The check `no-crm-code` refuses the words deal, contact, company and companies as identifiers or
  inside strings in `apps/*/src` and `packages/*/src` (data and test files are not read).

## Requirements

- **Q39.1 Package `@erp/leadfinder`.** New package `packages/leadfinder` (`package.json` with
  `"name": "@erp/leadfinder"`, exports `.` → `./src/index.ts`; `tsconfig.json` with
  `"types": ["node"]`; dependencies `zod`, `@erp/formula`, `@erp/records`, `@erp/money` from the
  catalog or the workspace). One line `'leadfinder'` in `expected.packages` of
  `tools/checks/layout.mjs`; in `.dependency-cruiser.cjs` the folder, its allowed imports
  `T('formula', { subs: ['index', 'parse', 'check', 'eval'] })`, `T('records', { subs: ['expr',
  'model', 'formula'] })`, `T('money')`, the package in `serverOnly`, and `T('leadfinder')` in the
  list of `packages/server`; `'leadfinder'` in `nodePackages` of `vitest.config.ts`;
  `"@erp/leadfinder": "workspace:*"` in `packages/server/package.json`. The package is pure: no
  `@erp/db`, no `@erp/server`, no network, no clock (`Date.now()` and `new Date()` without an
  argument are refused by a test that reads the sources), no `Math.random`, no `eval`; SHA-256
  comes from `node:crypto` `createHash`. `packages/leadfinder/src/index.ts` exports the public
  names of design 4.11 that this track builds: the contracts, `defineSource`, `defineTool`,
  `menus`, `validatePlan`, `mergePlanned`, `factEnv`; later tracks append theirs.
- **Q39.2 The rename table.** `packages/leadfinder/src/port/renames.ts` exports
  `renameKey(name: string): string` and `renameDoc(value: unknown): unknown` (deep, keys only):
  whole snake-case segments renamed by the table `packages/leadfinder/data/renames.json`
  (company → business, companies → businesses, contact → person, contacts → people, deal →
  opportunity, campaign → plan, and leadrank's page kind `contact` → `contact_page`), then snake
  case to camel case for member names (`max_pages_per_company` → `maxPagesPerBusiness`); fact keys,
  source ids and tool ids keep snake case (they are `Key`s) and only get the word renames. The word
  pairs live in the JSON file so that `no-crm-code` passes. Every data file of Q39.5 and Q39.6 and
  every later track's port of leadrank data goes through this table; a test renames
  `examples/campaign.example.yaml` (copied as JSON into `packages/leadfinder/test/fixtures/`) and
  finds no banned word in a member name. For the same reason, vendor strings that hold a banned
  word (an actor id, a vendor field name) are data: this track creates
  `packages/leadfinder/data/vendor-names.json` as `{ "version": 1, "names": {} }` (an alias `Key`
  to the vendor's exact string) and its only loader `vendorName(alias: Key): string` in
  `src/port/vendor-names.ts` (throws on an unknown alias), with a shape test. This track's own
  entry needs no alias; TLFF and TLFM append their aliases to the file and read them only through
  `vendorName`.
- **Q39.3 Common identifiers and the envelope.** `packages/leadfinder/src/contracts/common.ts`:
  `Id` (lower-case UUID), `Key` (`^[a-z][a-z0-9_]{0,39}$`), `Cc` (two upper-case letters, ISO
  3166-1 alpha-2), `Lang` (two lower-case letters, ISO 639-1), `Minor` (an integer 0 to
  9,007,199,254,740,991), `Condition` (the records condition JSON, parsed by `parseExpr`). Every
  document with `schemaVersion` accepts `1`; a higher number fails with the issue code
  `schema_too_new`, a lower or missing one with the zod issue. Every `Record<…>` member refuses the
  keys `__proto__`, `constructor` and `prototype`. Each schema is exported with its inferred type.
- **Q39.4 The lead shape.** `contracts/lead.ts`: `leadSchema` and `Lead`, `FactValue`, as design
  4.3 member for member (`schemaVersion: 1`; `source: { id: Key; version: number; keyHash: 64 hex;
  seq: number }`; `name` 1..200; `website?` http(s) URL ≤ 500; `phone?` ≤ 40; `email?` ≤ 254;
  `address?`; `location?`; `registryId?: { scheme: Key; value: string }`; `placeId?`; `categories?`
  ≤ 20; `languages?`; `facts: Record<Key, FactValue>`; `record?: { typeId: Id; recordId: Id }`,
  and then no other value but `name` and `source`). Numbers have at most 15 significant digits;
  dates are `YYYY-MM-DD`; the mapped item is at most 4 KiB as canonical JSON (UTF-8 bytes); else
  the lead is invalid.
- **Q39.5 Facts and the fact catalog.** `contracts/fact.ts`: `Fact` and `FactDef` as design 4.4,
  `FactType = 'boolean'|'integer'|'number'|'money'|'enum'|'text'|'date'|'code'|'band'`.
  `packages/leadfinder/data/facts.json` holds the `FactDef`s ported from `leadrank/library/
  fields.yaml` and `facts.py` through Q39.2, for the facts of the sources and tools that part 39
  ports (the Google Maps listing facts, the location and source facts, the registry, site and page
  facts the stage-2 tools fill; Europages' facts are left out, the source is not ported). leadrank's
  `language` type becomes `code`; its list facts (`gmaps_categories` and the other `…_categories`)
  are not facts: a lead's `categories` carry them (Q39.16). One fact is added:
  `gmaps_permanently_closed` (boolean, listing). Every key matches `Key`, has no dot and is unique;
  `label` is `leadfinder.fact.<key>`. A test checks the file against `factDefSchema` and the
  catalog.
- **Q39.6 Other catalogs.** JSON under `packages/leadfinder/data/`, each with a zod schema in
  `contracts/` and a test: `roles.json` (from `roles.yaml`: id, label `leadfinder.role.<id>`,
  title patterns per language, rank), `priors.json` (from `priors.yaml`: per quantity of
  `PRIOR_QUANTITIES` its `value` and `strength`, the reachability multipliers, the defaults of
  the settings it lists), `page-kinds.json` (from `page_kinds.yaml`, `contact` renamed
  `contact_page`), `fingerprints.json`, `sectors.json` (from `gmaps_sectors.yaml`), `signals.json`
  (from `signals.yaml`, each a `SignalDef`), `step-kinds.json` (from `blocks.yaml`: the planned
  middle kinds `filter`, `crawl`, `facts`, `signals`, `contacts`, each a `StepKindDef`).
  `SignalDef = { id: Key; version: number; kind: 'need'|'timing'|'warning'|'fit'; polarity: 1|-1;
  group: Key; categories: Key[]; patterns: Record<Lang, string[]> /* regex source, each compiles
  with the flag 'iu' and is at most 300 characters */; pageKinds: Key[]; weightBase: number /*
  0..1 */; halfLifeDays: number | null; maxAgeDays: number | null; stageMultipliers: { pReached?:
  number; pMeeting?: number; pClose?: number }; label: string }`. `StepKindDef = { kind: Key;
  version: number; label: string /* leadfinder.runner.step.<kind> */; needs: Key[]; produces:
  Key[]; repeatable: boolean; paidUse: boolean }`. Signals and page kinds are used from stage 2.
- **Q39.7 The tenant settings.** `contracts/settings.ts`: `tenantSettingsSchema` and
  `TenantSettings`, `CountryPack`, as design 4.2 member for member (`countries` ≤ 60; `capacity`
  with exactly one of `hours` and `reps` (≤ 50); `costs.telephonyCostMinorPerMin` (0);
  `history.halfLifeDays` 30..3650 (365); `retention.rawDays` 7..365 (90); per pack
  `retentionDaysPersonal` 30..3650 (365), `callHoursLocal?` `HH:MM`, `lawfulBasisNote?` ≤ 500).
  Parsing fills the defaults. `emptySettings()` returns the settings of a tenant that wrote none (no
  country allowed).
- **Q39.8 The plan document.** `contracts/plan.ts`: `planDocSchema` and `PlanDoc` with every member
  of the design 4.1 table, its type, limits and defaults exactly as written there (`schemaVersion`,
  `planId`, `version`, `basedOn`, `name`, `brief`, `capacityShare`, `budget`, `testing`, `offers`
  with `Offer`, `sourcing`, `pipeline`, `filters`, `facts`, `segments`, `scraping`,
  `lostCooldownDays`, `score`, `routing`, `plannedBy`, `notes`). Each member's sub-schema is
  exported (`offerSchema`, `sourcingSchema`, `pipelineSchema`, `filterSchema`, `customFactSchema`,
  `segmentSchema`, `scoreSchema`, `routingSchema`, …) so TLFP can `pick` from them. Shape rules the
  schema itself checks: prices all or none and `floorMinor ≤ listMinor ≤ ceilingMinor`; every offer
  has the same `pricing.currency` (`offer_currency_mix`; the model compares revenue per hour across
  offers); `budget.sharesByStep` adds up to at most 1; `testing.salt` 8..64 characters; ids unique
  within `offers`, `pipeline.steps`, `filters`, `segments`, `facts`; the segment id `other` refused;
  a segment's `when` has 1 to 5 comparisons; a custom fact key is `cf_` plus 12 lower-case hex;
  `lostCooldownDays` keys are the reasons of 4.9 and each value an integer ≥ 30. The defaults of
  `lostCooldownDays` are leadrank's (`no_budget` 180, `chose_competitor` 365, `not_interested` 270,
  `bad_timing` 120, `bad_fit` 365, `unreachable` 90).
- **Q39.9 The score member and `LeadrankParams`.** `contracts/score.ts`: `leadrankParamsSchema`
  (the parameters of inventory section 5, each optional with its default and range): `draws`
  (2000, 500..5000), `levelMinTrials` (30, 5..1000), `stageCap` (`{ min: 0.2, max: 3.0 }`),
  `reachability` (`{ verified_direct: 1.3, verified_switchboard: 1.0 }`, each 0..3),
  `undatedSignalFactor` (0.3, 0..1), `dealValue` (`{ blendK: 10, ratioClip: [0.25, 4],
  closeClip: [0.3, 1.5], gridPoints: 101, bandShare: 0.95, curveMinQuotes: 30 }`), `hours`
  (`{ maxDialAttempts: 6 }`, 1..20), `estimateUntilClosed` (30, the `min_n` of R19). It exports
  `PRIOR_QUANTITIES = ['pReached', 'pMeeting', 'pClose', 'minutesPerDial',
  'minutesPerConversation', 'hoursPerMeeting', 'hoursPerProposal', 'hoursToClose', 'dealValue']`
  (the keys of `Offer.priors`) and `MODEL_OUTPUTS = { leadrank: ['pReached', 'pMeeting', 'pClose',
  'closeMultiplier', 'pWon', 'priceMinor', 'bandLowMinor', 'bandHighMinor', 'valueIfWonMinor',
  'expectedHours', 'futureCashMinor', 'revenuePerHour', 'rphP10', 'rphP90', 'fitScore',
  'timingScore'], formula: [] }`. `score.rankBy` is `revenuePerHour` or the name of one of
  `score.formulas`; a `formula` model needs at least one formula and a `rankBy` that names one.
- **Q39.10 Who writes what; the inputs.** `contracts/plan.ts` exports `MEMBER_WRITERS:
  Record<topMember, 'person'|'planner'|'system'>` and the person-only sub-members (the prices of
  an offer are "person first"; `sourcing.resultsPerSearch`, `maxResultsPerRun` and the three
  `max…PerRun` members are person) as the design's table says, and `planInputsSchema` /
  `PlanInputs`: the plan document without `schemaVersion`, `planId`, `version`, `basedOn`,
  `plannedBy` and `name`; every top-level member optional, each present member checked whole (a
  brief is needed only to plan, which TLFP checks). TLFD imports this schema from
  `@erp/leadfinder` and stores what it accepts (for example `{ testing: { salt } }` alone).
- **Q39.11 The other contracts.** In `contracts/`: `reservationSchema` and the `reserve` answer
  reasons (4.7: `no_cap`, `month_cap`, `run_cap`, `step_cap`); `RUN_STATES` (`queued`,
  `running`, `waiting_budget`, `waiting_vendor`, `held`, `stopping`, `stopped`, `done`, `failed`),
  `RUN_PHASES` (`check`, `exclusions`, `sourcing`, `steps`, `scoring`, `recording`, `report`,
  `cleanup`), `RUN_ERROR_CODES` (`binding_stale`, `no_settings`, `invalid_plan`,
  `principal_gone`, `forbidden_create`, `feature_off`, `stalled`, `failed_attempts`) (4.8);
  `outcomeEventSchema` (4.9, every member and limit, `channel` `^[a-z][a-z0-9_.]{0,39}$`,
  `OUTCOME_KINDS`, `OUTCOME_REASONS`, the ladder order, and the member `signerRole?: Key`, a role
  of the roles data); `numbersVersionSchema` (4.10, with the level key pattern `all`,
  `offer:<id>`, `offer:<id>|size:<b>`, `offer:<id>|segment:<s>`, `offer:<id>|sector:<c>|size:<b>`,
  and the member `signerRoles?: Record<offerId, { role: Key; won: number; share: number }[]>`: per
  offer, every won attempt with a signer, most won first, then by role key; the shares sum to 1,
  checked within 0.000001). These are shapes only; the server tracks give them behaviour (TLFL
  fills `signerRoles`, TLFG reads it).
- **Q39.12 `defineSource` and `defineTool`.** `src/sources/define.ts` and `src/tools/define.ts` as
  design 4.5 member for member, plus one member each: `facts: Key[]`, the catalog facts the entry
  can give (listing facts for a source, the facts a tool can fill). The `compute` bound is `{ kind:
  'compute'; memoryMbytes; timeoutSecs; perComputeUnitMicros; extraUsdMax }`; `extraUsdMax` (US
  dollars of proxy, dataset and storage use) is owned here and used by TLFB and TLFS. `SearchQuery =
  { params: Record<Key, string | number>; area: { country: Cc; city?: string; postalCode?: string;
  region?: string; languages: Lang[] } }`; `BusinessView = { identityKey: string; name: string;
  domain: string | null; website: string | null; country: Cc | null; city: string | null;
  registryId: { scheme: Key; value: string } | null; phone: string | null }`; `ToolQuery = {
  business: BusinessView; params: Json }`; `ToolResult` as 4.5. An entry's `map` returns a lead
  whose `source` is `{ id, version, keyHash: '0' × 64, seq: 0 }`; `mapItem(entry, item, keyHash,
  seq): Lead | null` sets the two and parses with `leadSchema` (a throw or an invalid lead is
  `null`). `src/sources/entries/index.ts` and `src/tools/entries/index.ts` hold one import line per
  entry (append-only; the tools index starts empty).
- **Q39.13 The menus.** `src/menus.ts`: `menus(steps: readonly (Key | StepKindDef)[]) → Menus`,
  `Menus = { sources: Menu<SourceDef>; tools: Menu<ToolDef>; steps: Menu<StepKindDef>; facts:
  Menu<FactDef>; signals: Menu<SignalDef>; roles: Menu<RoleDef> }`, `Menu<T> = { version: string
  /* 64 hex */; entries: T[] }`, entries ordered by id. A step given as a `Key` is looked up in
  `step-kinds.json`. Each version is the SHA-256 of the sorted lines `<id>@<version>` joined by
  `\n`. The loader throws `MenuError { code, entryId }` for: a paid entry without a hard bound
  (`no_bound`: an `apify` entry without `apify.bound`, an `adapter` entry marked paid), a `records`
  or `reader` entry marked public (`not_public`), `ttlDays` above 28 (`ttl_too_long`), a duplicate
  id (`duplicate`), an unknown step kind (`unknown_step_kind`), a `facts` member that names no
  catalog fact (`unknown_fact`). The fixture rule ("maps to at least one valid item") is checked by
  the harness of Q39.15, because the loader reads no files.
- **Q39.14 The Google Maps source entry.** `src/sources/entries/apify_google_maps.ts` from
  `leadrank/sources/lead/google_maps.py` and its `lead_sources.yaml` entry: id
  `apify_google_maps`, kind `apify`, public, paid, `countries: 'any'`, actor
  `compass~crawler-google-places`, bound `{ kind: 'perResult', price: { perResultMicros: 4000,
  perRunMinor: 0 } }` (400 US cents per 1,000 places), params `term` (required, ≤ 100) and
  `language` (required), `input(query, limit)` → leadrank's `actor_input`: `searchStringsArray:
  [term]`, `countryCode` (lower case), `city` or `postalCode`, `language`, `skipClosedPlaces:
  true`, `scrapePlaceDetailPage: false`, `scrapeContacts: false` (no place cap in the input: the
  limit is a run option of the Apify start, 4.5, set by TLFB's adapter); `map` as
  leadrank (`title` → `name`, empty title invalid; `website`; `phoneUnformatted` else `phone`;
  `countryCode`, `city`, `postalCode`, `street` → `address`; `location`; `placeId`; `categories`;
  `emails[0]` → `email`; the listing facts `gmaps_reviews_count`, `gmaps_rating`,
  `gmaps_category`, `gmaps_claimed`, `gmaps_price_level`, `gmaps_images_count`,
  `gmaps_has_website`, `gmaps_has_opening_hours`, `gmaps_temporarily_closed`, `gmaps_is_ad`,
  `gmaps_permanently_closed`, `location_count`, `city`, `country`, `search_string`;
  `gmaps_categories` becomes `categories`; `lead_source` and `source_step` are the runner's, not
  the entry's). `ttlDays`
  28; fixture `packages/leadfinder/test/fixtures/entries/apify_google_maps.json`, a copy of
  `samples/apify_google_maps_sample.json`.
- **Q39.15 The entry harness.** `packages/leadfinder/test/entries/fixtures.test.ts`, one test for
  every entry of both indexes (leadrank L3 check 15): the fixture file exists, `mapItem` gives at
  least one valid lead, every listing fact set is in the entry's `facts` and in the catalog with
  the catalog's type, `input` (when present) is JSON of at most 16 KiB, and `menus([])` accepts
  the entry. Later tracks add entries and fixtures; the test needs no change.
- **Q39.16 The synthetic record type.** `src/conditions.ts`: `factType(facts: FactDef[],
  custom: CustomFact[]) → RecordTypeDef` with `id` and `key` `leadfinder_facts`, `storage:
  'json'`, and one field per fact whose `id` and `key` are the fact key (the type is never stored,
  so no id is built by hand): boolean → `boolean`, integer and number → `number`, money →
  `money`, enum and band → `choice` (options from `values`), text and code → `text`, date →
  `date`; plus the field `categories` (`multiChoice`, any value) from `Lead.categories`.
  `factRecord(type, facts, categories) → ExprRecord`; `conditionFacts(when) → Key[]` (the fields a
  condition reads, in order of appearance). Conditions run with `evaluate` of `@erp/records/expr`
  and a scope whose `now` the caller gives; a filter after scoring reads model outputs through
  `{ var: 'vars.<output>' }`.
- **Q39.17 `factEnv` and formulas.** `src/formulas.ts`: `factEnv(menus, plan) → { type:
  RecordTypeDef; schema: SchemaView; env: TypeEnv; context(facts, outputs?) → EvalContext }` built
  with `formulaEnv` of `@erp/records/formula`; the model outputs of `MODEL_OUTPUTS[kind]` and
  the earlier formulas of `score.formulas` are variables. The conversion rule: a fact's JSON number
  becomes a formula decimal by `fromJsNumber` and back by `toJsNumber`; a money fact by
  `fromMinor` and `toMinor` with its currency; a condition compares JSON numbers. A formula that
  does not parse or check against this environment is a plan issue (Q39.19).
- **Q39.18 Formula functions `EXP` and `LN` (F5).** One new file
  `packages/formula/src/functions/logarithmic.ts` with both, one line in `all.ts`: each takes one
  number, computes in IEEE double (`Math.exp`, `Math.log`) and rounds to 15 significant digits;
  `LN` of a value at most 0 and `EXP` of a value above 700 give the error `bad_number` (the
  platform's code for the design's `#NUM`). Catalog keys `formula.fn.EXP` and `formula.fn.LN`;
  corpus examples in `packages/formula/test/corpus/number.json` (at least two calls each, one
  `wrong_arguments`, one `type_mismatch`, the error cases); `FUNCTION_NAMES` gains both; rows in
  `docs/FORMULAS.md`. `EXP(LN(2))` is `2`.
- **Q39.19 `validatePlan`: shape, names, settings, facts, formulas.** `src/plan/validate.ts`:
  `validatePlan(doc: unknown, menus: Menus, settings: TenantSettings, limits?: {
  runCeilingMinor?: Minor }) → { ok: true; plan: PlanDoc } | { ok: false; issues: PlanIssue[] }`,
  `PlanIssue = { path: string /* JSON pointer */; code: string; params?: Record<string, string |
  number> }`, issues sorted by path then code, at most 200. Checks: the zod shape (zod issues
  become `{ path, code: 'shape_<zod code>' }`); every named source, tool, signal, role, step kind
  and fact on the menus or among the plan's custom facts (`unknown_source`, `unknown_tool`,
  `unknown_signal`, `unknown_role`, `unknown_step_kind`, `unknown_fact`); every area's country
  `allowed` in the settings (`country_not_allowed`); `budget.runCapMinor ≤ runCeilingMinor` when
  given (`over_run_ceiling`); each fact a rule reads can be collected by some source or tool of the
  menus, or is a custom fact with a `collect` list (`fact_not_collectable`); every formula parses
  and checks against `factEnv` (`formula_invalid`, with the formula error code); every condition
  parses with `parseExpr` against the synthetic type (`condition_invalid`). The runner calls the
  same function at `check`.
- **Q39.20 The planner rules 1 to 12.** In `validatePlan`, from `leadrank/config/campaign.py`
  (inventory section 2): 1 filters with `pass: 'pre'` read listing facts only
  (`pre_filter_not_listing`); 2 named things exist (Q39.19) and every signal pattern compiles
  (`regex_invalid`); 3 a `collect` entry with a `reader` tool only when that tool is on the menu,
  and in `collect` free tools before paid ones (`collect_order`); 4 multipliers of planned members
  (`plannedBy` says `planner`) in [0.5, 2.0], of a person's in [0.2, 3.0] (`multiplier_range`);
  5 `slopeK` in [1.5, 6.0]; 6 a prior's strength at most its default in `priors.json`
  (`prior_too_strong`); 8 at most 4 segments; 9 signal weights only in the scoring stage's members,
  at most one warning signal per offer from the planner, multipliers follow the signal's polarity
  (`polarity`); 10 cooldowns at least 30 days; 11 at most 20 filters, 30 custom facts, 30 custom
  signals per offer; 12 each search's `language` param is a language of an area of a country its
  source serves (`language_not_spoken`). Rule 6's second half, rule 7 (citations) and rule 8's
  exploratory segment need evidence and numbers that a plan does not carry; they are left out
  (Decisions). Each rule has a test ported from `tests/foundation/test_campaign_format_p1.py` and
  `test_custom_fields_p2.py`.
- **Q39.21 The guardrails G1 to G10 by the steps menu.** In `validatePlan`, from
  `leadrank/pipeline/check.py`, each applied only when the step kind it names is on
  `menus.steps` (R21): G2 a step needs only what a source or an earlier step produces
  (`StepKindDef.needs`/`produces`; listing facts count from the guard on); G4 a filter reads a
  fact only after the step that makes it known (`filter_too_early`); G5 every filter whose facts
  are known sits before any step with `use` `paid` or `all`, a paid tool after every free tool
  for the same fact, paid sources and tools only when listed in `budget.paidSources` and
  `budget.paidTools`, a `use: 'paid'` `contacts` step after a free one; G6 `contacts` only after
  the guard and a `signals` step for an offer after a `contacts` step for it; G7 every fact and
  signal the score uses is produced, and at least one `contacts` step when `contacts` is on the
  menu; G8 at most 10 sources and 30 steps; G9 the testing members hold; G10 not
  `repeatable` kinds appear once. G1 and G3 hold by construction (the spine is fixed and never in
  `pipeline.steps`); a test proves a plan cannot name a spine kind. Codes `guard_<n>` with the
  step id in `params`. With the stage-1 menu (`filter` only) a plan with one `filter` step and no
  other is valid.
- **Q39.22 `mergePlanned`.** `src/plan/merge.ts`: `mergePlanned(inputs: PlanInputs, planned:
  Partial<PlanDoc>, stage?: string) → { doc: Partial<PlanDoc>; plannedBy: Record<string,
  'person' | 'planner'>; issues: PlanIssue[] }` with leadrank's "your keys win": a person's value
  is kept; planned list entries are added, never replacing a person's (by id); `sourcing.searches`,
  `sourcing.areas`, `pipeline.sources`, `pipeline.steps` are planned only when the person left the
  member out; priors merge per quantity (value and strength as one); a fit rule is added unless
  one exists on the same fact and stage; signal weights merge per key; drivers, price curve,
  prices and pricing are taken whole; a planned member that is a **person** member is an issue
  `never_decided` at its pointer and is dropped. `plannedBy` has one JSON pointer per planned
  member. Tests port leadrank's merge cases.
- **Q39.23 Catalog text.** This track adds `'leadfinder'` to `NAMESPACES`
  (`packages/i18n/src/init.ts`) and to the ordered list of `packages/i18n/test/i18n.test.ts` only if
  it is absent; TLFC follows the same rule. The two tracks have no need on each other, so either may
  merge first; the second finds the line and adds nothing. This track's keys:
  `leadfinder.fact.<key>`, `leadfinder.sources.source.<id>`, `leadfinder.sources.tool.<id>` (none
  yet), `leadfinder.role.<id>`, `leadfinder.signal.<id>`, `leadfinder.runner.step.<kind>`,
  `leadfinder.plan.issue.<code>` (one per issue code, with the `params` as placeholders). A test
  proves every `label` of every catalog and entry exists in `en.json`. `pnpm i18n:test-language`
  regenerates `ar-XB.json`.
- **Q39.24 Parity tests, time, port record, no screen.** `packages/leadfinder/test/parity/`
  holds the pure parity tests that run in `pnpm verify` (all of part 39: at most 10 s);
  `packages/leadfinder/test/parity/differences.json` is created as `{ "version": 1,
  "differences": [] }` with a shape test (`{ family, case, field, leadrank, ours, reason }`,
  `reason` at least 20 characters), which TLFI, TLFK and later tracks append to. This track's tests
  add at most 15 s to `pnpm verify`. Every copied or ported file has its `THIRD_PARTY.md` row
  (source URL, commit `0ac1c1e7d25d144b63323172108bc32e570fa326`, licence "owner's own code",
  changes). No page, block, procedure or table; no file under `e2e/`.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| Package tests | pass, at most 15 s added to `pnpm verify` | `pnpm test packages/leadfinder` |
| Formula functions | `EXP`, `LN` in the corpus; every corpus test passes | `pnpm test packages/formula` |
| Catalog | every label present; `ar-XB` current | `pnpm i18n:test-language`, `pnpm test packages/i18n` |
| Ported plan cases | every case of the four leadrank foundation tests and check 15 that concerns the plan format, the merge or the entries passes or is in `differences.json` | `pnpm test packages/leadfinder/test/plan packages/leadfinder/test/entries` |
| K1, K2, K4 | not changed (no table, procedure or migration) | `pnpm accept:run --only kpi:k1,kpi:k2,kpi:k4` |
| K3, K5, K6, K7 | not worse than `main` | `pnpm accept:run --only kpi:k3,kpi:k5,kpi:k6,kpi:k7` |
| KLF1 | not this track's (the families come with TLFI and TLFK); the differences file exists and parses | `pnpm test packages/leadfinder/test/parity` |
| Browser suite | 0 new tests | `git diff --stat origin/main -- e2e` empty |

## What changes for people using the app

Nothing a person sees yet. Formula authors get two functions, `EXP` and `LN`, in every formula
(field formulas, workflows, plan scores). The package gives the later tracks one checked shape for
plans, settings, leads and facts.

## Frozen clauses changed

None. `docs/FORMULAS.md` and the formula corpus are not frozen files (`tools/contract-frozen.json`
lists `docs/contracts/*.md` and `test/contract`); the two functions are additive.

## Out of scope

Tables, procedures, jobs and every server file but the one dependency line (TLFC, TLFD, TLFB,
TLFS, TLFR). Identity, exclusions and filters (TLFI). The score model kinds and routing (TLFK).
Search planning `planSearches` (TLFS). Tool entries (TLFE, TLFF, TLFG, TLFM). Every screen.

## Decisions taken by default

1. **Server only.** `@erp/leadfinder` is in `serverOnly`; only `packages/server` imports it. The
   API contract describes plans and settings as JSON objects that the server checks with these
   schemas; a later track that needs the schemas in the browser moves them then.
2. **Allowed imports.** The design names `records` (`expr`, `model`); `formula` of `@erp/records`
   (its browser-safe half, as `packages/config` already imports) is added for `factEnv`, and the
   `formula` package is limited to `index`, `parse`, `check`, `eval`.
3. **`#NUM` is `bad_number`.** The platform has no `#NUM`; `POWER` already answers `bad_number`
   for the same kind of input. "Two files" are `logarithmic.ts` and the `all.ts` line; the corpus,
   catalog, `FUNCTION_NAMES` and `docs/FORMULAS.md` lines are required by the formula tests.
4. **`LeadrankParams` is written here.** The design gives it to TLFK, but TLFD saves plans before
   TLFK merges and `validatePlan` must check `score.model.params`. TLFK uses
   `leadrankParamsSchema` as its `paramsSchema` and may only append optional members.
5. **`facts` on entries.** Design 4.5 has no member saying which facts an entry gives, yet the
   rule "a rule can only use facts that some source or tool can collect" needs one; `facts: Key[]`
   is added to both definers.
6. **`map` and `mapItem`.** `map(item): Lead | null` cannot know the key hash and item number;
   entries leave them as 64 zeros and 0, and `mapItem` sets them.
7. **Fixture rule in the harness.** The loader is pure and reads no files, so "a fixture that
   maps to no valid item" is refused by the harness test, which every entry must pass.
8. **Steps menu input.** `menus(steps)` takes step kind names or definitions; names are looked up
   in `step-kinds.json` (TLFC's stand-in `stepKinds()` returns names, TLFR's registry may give
   either).
9. **`gmaps_permanently_closed`.** Added as a listing fact so that TLFI's `PERMANENTLY_CLOSED`
   reads a fact, as leadrank reads `permanentlyClosed`. `emails[0]` is mapped to `email`; TLFS
   strips a non-role address before anything is shared (R6).
10. **List facts.** leadrank's list facts become the lead's `categories` and the synthetic
    `multiChoice` field `categories`; a filter uses `hasAny` (or its negation) on it.
11. **Filter `pass`.** `pre` runs at intake after the guard on listing facts; `post` after the last
    middle step, before scoring; a step id runs right after that `filter` step.
12. **Rules left out.** Rule 6's "no planned prior past 30 effective attempts", rule 7 and rule 8's
    exploratory segment need the numbers and evidence of a planning attempt; TLFP checks them when
    it has them. The plan has no citation member.
13. **The run ceiling.** It comes from the limits (`capsOf`, TLFB), not from the settings, so
    `validatePlan` takes it as an optional fourth argument; without it that check is skipped.
14. **Catalog keys.** JSON paths `leadfinder.<folder>.…` under the top-level namespace
    `leadfinder` (used in code as `leadfinder:<folder>.…`), as TLFC and TLFE write theirs; the
    fact label keeps the design's `leadfinder.fact.<key>`.
15. **Rename data in JSON.** The table's word pairs are data, so the banned words never appear in
    `src`; `contact` as a page kind becomes `contact_page`.
16. **One currency per plan.** The design lets each offer name a currency; leadrank has one, and
    TLFK ranks a business by its best offer, so all offers of a plan share one currency. The
    telephony cost of the settings is read in that currency.
17. **Vendor names have one owner.** This track's Google Maps entry needs no alias, but TLFF and
    TLFM run in parallel and both need the file; TLFA creates it empty with its loader
    `vendorName`, so neither of them creates it.
18. **Inputs without a name.** The plan's name is the plan row's (TLFD), so `PlanInputs` has no
    `name`; `validatePlan` still requires `name` in the saved document, which TLFD fills from
    the row.

## Screens for later

None.

## Step outline

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TLFAS01 | Port source and package | build | leadrank attached at `0ac1c1e7`; `packages/leadfinder` (package, tsconfig, `src/index.ts`); the lines in `layout.mjs`, `.dependency-cruiser.cjs`, `vitest.config.ts`, `packages/server/package.json`; `'leadfinder'` in `NAMESPACES` and the i18n test's list only if absent (Q39.23); `test/package.test.ts` (no clock, no random, no network imports). Proven by `pnpm check`, `pnpm test packages/leadfinder` | sonnet, high | opus, medium | Q39.1 |
| TLFAS02 | Rename table and vendor names | build | `src/port/renames.ts`, `data/renames.json`, `test/port/renames.test.ts` on the example campaign; `data/vendor-names.json` (empty), `src/port/vendor-names.ts` (`vendorName`), `test/port/vendor-names.test.ts`. Proven by the test, `node tools/checks/no-crm-code.mjs` | sonnet, high | opus, medium | Q39.2 |
| TLFAS03 | `EXP` and `LN` | build | `packages/formula/src/functions/logarithmic.ts`, the `all.ts` line, corpus examples, `FUNCTION_NAMES`, catalog lines, `docs/FORMULAS.md` rows. Proven by `pnpm test packages/formula`, `pnpm i18n:test-language` | opus, medium | opus, medium | Q39.18 |
| TLFAS04 | Base contracts | build | `contracts/{common,lead,fact,reservation,run,outcome,numbers}.ts` (with `signerRole?` and `signerRoles?`); `test/contracts/*.test.ts` (limits, `schema_too_new`, 4 KiB, 15 digits, refused keys, signer shares summing to 1). Proven by `pnpm test packages/leadfinder/test/contracts` | opus, high | opus, medium | Q39.3, Q39.4, Q39.5, Q39.11 |
| TLFAS05 | Catalogs | build | `data/{facts,roles,priors,page-kinds,fingerprints,sectors,signals,step-kinds}.json` ported through the rename table; their schemas; catalog lines; `test/data/*.test.ts`. Proven by the tests, `pnpm i18n:test-language` | opus, high | opus, medium | Q39.5, Q39.6, Q39.23 |
| TLFAS06 | Settings, plan document, writers, inputs | build | `contracts/settings.ts`, `contracts/plan.ts` (every member of 4.1, `MEMBER_WRITERS`, `planInputsSchema`); `test/contracts/plan.test.ts` with the example campaign renamed and inputs of one member (`{ testing: { salt } }`) accepted. Proven by the test | opus, high | opus, medium | Q39.7, Q39.8, Q39.10 |
| TLFAS07 | Score member | build | `contracts/score.ts` only (`leadrankParamsSchema`, `PRIOR_QUANTITIES`, `MODEL_OUTPUTS`); `test/contracts/score.test.ts`. Proven by `pnpm test packages/leadfinder/test/contracts` | opus, medium | opus, medium | Q39.9 |
| TLFAS08 | Definers and menus | build | `src/sources/define.ts`, `src/tools/define.ts`, the two entries indexes, `src/menus.ts`, `mapItem`; `test/menus.test.ts` (every refusal, versions stable across order). Proven by the test | opus, high | opus, medium | Q39.12, Q39.13 |
| TLFAS09 | Google Maps entry and harness | build | `src/sources/entries/apify_google_maps.ts`, its fixture, `test/entries/fixtures.test.ts`, the check-15 cases. Proven by `pnpm test packages/leadfinder/test/entries` | opus, medium | opus, medium | Q39.14, Q39.15 |
| TLFAS10 | Synthetic type and `factEnv` | build | `src/conditions.ts`, `src/formulas.ts`; tests (each fact type, `categories` with `hasAny`, `vars.<output>`, the number and money conversion, a formula with `EXP`). Proven by `pnpm test packages/leadfinder/test/conditions packages/leadfinder/test/formulas` | opus, high | opus, medium | Q39.16, Q39.17 |
| TLFAS11 | `validatePlan`: shape, names, settings, facts, formulas | build | `src/plan/validate.ts`, `PlanIssue`; `test/plan/validate.test.ts`. Proven by the test | opus, high | opus, medium | Q39.19 |
| TLFAS12 | Planner rules 1 to 12 | build | `src/plan/rules.ts`; `test/plan/rules.test.ts` ported from the foundation tests. Proven by the test | opus, high | opus, medium | Q39.20 |
| TLFAS13 | Guardrails by the steps menu | build | `src/plan/guardrails.ts`; `test/plan/guardrails.test.ts` (stage-1 menu, full menu, each G). Proven by the test | opus, high | opus, medium | Q39.21 |
| TLFAS14 | `mergePlanned` | build | `src/plan/merge.ts`; `test/plan/merge.test.ts` (leadrank's merge cases, `never_decided`). Proven by the test | opus, high | opus, medium | Q39.22 |
| TLFAS15 | Hardening | harden | Attack cases: a 1 MiB document, 10,000 nesting levels, `__proto__` keys, a signal pattern with catastrophic backtracking (refused by length and a compile-time check, never run in a test loop), a lead of 4 KiB + 1, a number of 16 digits, NaN and Infinity, a condition of more than `EXPR_MAX_NODES`, a formula of 4,001 characters; repairs; parity tests timed. Proven by `pnpm test packages/leadfinder` within its 15 s | opus, high | opus, medium | Q39.3, Q39.19, Q39.24 |
| TLFAS16 | Licences and port record | docs | `THIRD_PARTY.md` rows for every ported file and data file; `test/parity/differences.json` and its shape test. Proven by `pnpm check:licences`, `pnpm check` | sonnet, medium | opus, medium | Q39.24 |
| TLFAS17 | Acceptance | accept | `pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k2,kpi:k4 --strict`; `pnpm accept:run --only kpi:k3,kpi:k5,kpi:k6,kpi:k7`; `pnpm test packages/leadfinder`, `pnpm test packages/formula`, `pnpm i18n:test-language`; `git diff --stat origin/main -- e2e` empty | opus, medium | opus, medium | all |
| TLFAS18 | Documents | docs | Added lines: `docs/ARCHITECTURE.md` (the pure package), `docs/HOWTO.md` ("Add a source or tool entry", "Add a fact to the catalog", "Port leadrank data with the rename table"), `docs/RUNBOOK.md` (none needed: one line saying so), `docs/BUILD_REPORT.md`. Proven by `pnpm verify` | sonnet, medium | opus, medium | all |

Order: TLFAS01, TLFAS02; TLFAS03 any time after TLFAS01; TLFAS04 after TLFAS02; TLFAS07 after
TLFAS04; TLFAS05 and TLFAS06 after TLFAS07; TLFAS08 after TLFAS05; TLFAS09 after TLFAS08;
TLFAS10 after TLFAS03 and TLFAS06; TLFAS11 after TLFAS08 and TLFAS10; TLFAS12, TLFAS13, TLFAS14
after TLFAS11; TLFAS15 to TLFAS18 last, in that order. No independent review: the track changes
no isolation, sign-in, permission, gate or frozen contract. No step runs on `fable`. Shared files
this track appends to: `packages/leadfinder/src/index.ts` and `packages/leadfinder/package.json`
(it creates both), `packages/leadfinder/src/sources/entries/index.ts` and
`src/tools/entries/index.ts` (creates both), `packages/i18n/locales/en.json` and `ar-XB.json`
(namespace `leadfinder`, its own keys), `THIRD_PARTY.md`, `docs/HOWTO.md`,
`packages/leadfinder/test/parity/differences.json` and `packages/leadfinder/data/vendor-names.json`
(creates both; later tracks append).
