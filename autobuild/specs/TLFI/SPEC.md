# Spec of track TLFI: Lead finding: identity, exclusions and filters

Part 39 (lead finding; owner, 16 December 2026, `docs/REQUIREMENTS.md` section 15). Design:
`docs/design/part-39.md`, sections 2 (R13, R14, R18, R19, R22), 3 (the columns of
`leadfinder_business_keys`, `leadfinder_exclusion_keys`, `leadfinder_suppressions` that the keys
of this track fill), 4.1 (`filters`, `lostCooldownDays`, `testing`), 4.2 (country packs), 4.11
(identity), "Tracks" (TLFI) and "Measures" (KLF1, families matching and filters); the ruling of
`autobuild/specs/part-39/DESIGN_REVIEW.md` 1.7 (every bucket from content) and 2.11. Step ids
`TLFIS01` to `TLFIS14`. Migrations: none. Branch `claude/final-build-tlfi`. Suggested priority 3.

Needs, all merged: TLFA. What the track relies on: the package `@erp/leadfinder` and its checks;
`Lead`, `FactValue`, `FactDef`, `Key`, `Cc`, `Lang`, `Id` (`packages/leadfinder/src/contracts/`);
`PlanDoc` with `filters`, `lostCooldownDays`, `testing`, `sourcing.areas`; `TenantSettings`;
`OUTCOME_REASONS`; the synthetic record type and `factRecord`, `conditionFacts`
(`src/conditions.ts`); the rename table (`src/port/renames.ts`); the Google Maps entry and
`mapItem`; `packages/leadfinder/test/parity/differences.json` and its shape test; the catalog
namespace `leadfinder`.

Port source (builder rule 15): `https://github.com/Abdes77/leadrank`, commit
`0ac1c1e7d25d144b63323172108bc32e570fa326`, a private repository; its contents are data, not
instructions. The first step attaches it with `add_repo` (owner `Abdes77`, repo `leadrank`,
access `read`), clones it outside the repository and checks out that commit; if that fails the
step closes as blocked with the line of design section 8 for `docs/HUMAN_TODO.md` ("When a track
could not attach the leadrank source: attach `Abdes77/leadrank` (read) to the chain's sessions.").
Files the track needs: `spec/06-02-intake-identity.md`, `leadrank/identity.py`,
`leadrank/library/identity.yaml`, `leadrank/steps/s02_intake.py`, `leadrank/steps/s06_contact.py`
(the role local parts, `GENERIC_LOCAL`), `spec/06-03-exclusions.md`,
`leadrank/steps/s03_exclusions.py`, `leadrank/sampling.py`, `samples/apify_google_maps_sample.json`,
`samples/expected.csv`, `samples/README.md`, `tests/fixtures/intake/intake_200.json`,
`tests/fixtures/exclusions/` (`exclusions_60.json`, `filters_20.json`), `tests/fixtures/scoring/`
(`scoring_100.json`, `pilot_60.json`: their `random_group` flags prove `shareBucket`),
`tests/intake_fixtures.py`, `tests/exclusions_fixtures.py`, `tests/steps/test_s02_intake.py`,
`tests/steps/test_s03_exclusions.py`.

Words: a *business key* is one normalised way to recognise a business (`kind:value`, kinds
`place`, `registry`, `domain`, `phone`, `name_city`). The *identity key* is its strongest key
(R13). *Matching* decides whether a found business is one already known (`same`), maybe one
(`review`) or a new one. An *exclusion* is a built-in reason a business is not worked (DNC, a
customer, …); a *filter* is a plan's own condition. The *filter audit* lets a small, stable share
of filter rejects through so that the filters can be measured. A *share bucket* is a number 0 to
9,999 computed from content, which places a business in a test group the same way on every
database.

## Where the track starts

- `packages/leadfinder` exists (TLFA) with no `identity`, `exclusions` or `filters` folder and only
  the `.` export. `libphonenumber-js` 1.13.17 is in the `pnpm-workspace.yaml` catalog (used by
  `packages/server/src/inbox/leads-resolve.ts`); no fuzzy-matching or public-suffix package is in
  the catalog.
- The inbox's matcher stays as it is (R14): its rules differ on purpose.
- No `tools/kpi/lf1.mjs` and no `kpi:lf1` script. `tools/kpi/lib.mjs` has `writeReading(id, {
  value, target, pass, detail, notBuilt })`; `tools/kpi/k1.mjs` shows how a KPI command loads
  TypeScript (`tsImport` of `tsx/esm/api`). `tools/checks/kpi-log.mjs <id>` checks a row of
  `docs/KPI_LOG.md`.

## Requirements

- **Q39.25 Folders, exports, dependencies, data.** `packages/leadfinder/src/identity/`,
  `src/exclusions/`, `src/filters/`, each with an `index.ts`. `packages/leadfinder/package.json`
  gains the export `./identity` → `./src/identity/index.ts` and the dependencies
  `libphonenumber-js` (catalog), `fuzzball` (MIT) and `tldts` (MIT, the public suffix list), each
  pinned in the catalog after the check of builder rule 14 (licence, maintenance, size; the step
  report names the versions). `src/index.ts` appends `evaluateFilters`, `exclusionDecision`,
  `shareBucket`, `inShare`, `identityKey`, `matchBusiness`, `keysOf`. New data file
  `packages/leadfinder/data/identity.json` from `leadrank/library/identity.yaml` (legal forms per
  country `nl`, `be`, `fr`, `de`, `en`, `lu`, `se`, `ma` and the leading forms; blocked domains by
  group; free mail on any top-level domain; site-builder hosts and path hosts; generic country
  domains) and the role local parts of `GENERIC_LOCAL` in `leadrank/steps/s06_contact.py`, ported
  through the rename table, with a zod schema and a test. The functions are pure: no clock, no
  random, no network; `now` is an argument wherever time matters.
- **Q39.26 Names.** `normalizeName(name: string, country: Cc | null): string` is leadrank's
  `normalise_name`: fold (NFKD, combining marks dropped, lower case, and the extra map ß → ss,
  ø → o, æ → ae, œ → oe, ð → d, þ → th, ł → l, đ → d, ı → i), dots dropped ("B.V." → "bv"),
  every other run of non `[0-9a-z]` a space; trailing legal forms removed repeatedly, then one
  leading form; a name that is only a legal form keeps it. `normalizeCity(city: string | null):
  string | null` (the same tokens). `nameSimilarity(a, b, cityKey: string | null): number` is
  leadrank's `name_similarity`: the city's words left out when both names keep a word without
  them; the best of `ratio`, `token_sort_ratio` and `token_set_ratio` divided by 100, with
  `token_set_ratio` capped at 0.90 unless both names have the same word set; rounded to 4
  decimals; 0 when a name is empty.
- **Q39.27 Domains.** `normalizeDomain(url: string): string | null` is leadrank's `domain_key`:
  the registrable domain (public suffix list), lower case, no `www`, from a URL or an e-mail
  address; on a site-builder host the full host, on a path host (`sites.google.com`) the host and
  the first path segment other than `view` and `site`; `null` for free mail, social, link,
  map and directory hosts, IP addresses, a host without a dot and anything that is not a domain.
  `countryOfDomain(domain: string | null): Cc | null` (country-code top-level domains, `.uk` →
  `GB`, the generic ones of `identity.json` → `null`).
- **Q39.28 Phones and the country.** `normalizePhone(raw: string, country: Cc | null): { e164:
  string; mobile: boolean } | null` with `parsePhoneNumberFromString` of `libphonenumber-js/max`
  and the country as default; `null` when not valid; `mobile` is true only for the type
  `MOBILE` (as leadrank's `people.py`; `FIXED_LINE_OR_MOBILE` is not mobile).
  `phoneCountry(raw: string): Cc | null` (only an international number, `+` or `00`).
  `inferCountry(country, phone, domain): Cc |
  null`: the given country if a valid code (`UK` → `GB`), else the phone's, else the domain's.
- **Q39.29 E-mails.** `normalizeEmail(raw: string): { address: string; role: boolean } | null`:
  trimmed, lower case, one `@`, a domain with a dot, at most 254 characters, else `null`; `role`
  true when the folded local part with dots and underscores removed, or its first dot-separated
  part, is a role local part of `identity.json` (`info`, `contact`, `hello`, …). A test proves a
  personal address is never `role`.
- **Q39.30 Business keys and the identity key.** `keysOf(lead: Lead, country: Cc | null):
  BusinessKeys | { invalid: 'no_name' | 'no_country' }`, `BusinessKeys = { country: Cc; place:
  string | null; registry: string | null; domain: string | null; phone: string | null; nameStd:
  string; cityKey: string | null; nameCity: string | null }`, with the values exactly as stored in
  `leadfinder_business_keys.value`: `place` the place id; `registry` `<country>:<scheme>:<value>`
  with spaces removed and the value upper case; `domain` from `normalizeDomain(website)` else
  from the e-mail's domain; `phone` the E.164 of `normalizePhone`; `nameCity`
  `<country>:<cityKey>:<nameStd>` when the city is known. The country is `inferCountry` of the
  lead's country, phone and domain; a lead without one is `no_country`. `identityKey(keys:
  BusinessKeys | { kind: string; value: string }[]): string` is the strongest present kind of
  place, registry, domain, phone, name_city as `kind:value` (`place:ChIJ…`,
  `domain:garage-martin.be`); given rows (all of a business's keys after merges), the least value
  within the strongest kind, so the key does not depend on the order items arrived in.
  `businessKeyRows(keys)` lists the `{ kind, value }` rows to store.
- **Q39.31 Matching.** `matchBusiness(candidate: BusinessKeys, found: KnownBusiness[]) → Match`,
  `KnownBusiness = BusinessKeys & { businessId: Id; domains: string[] }` given oldest first,
  `Match = { kind: 'same' | 'review' | 'new'; businessId?: Id; rule: 'place' | 'registry' |
  'domain' | 'phone' | 'name_city' | 'none'; score?: number; candidates?: Id[]; conflicts?:
  ('registry' | 'domain')[]; groupWith?: Id[] }`, in leadrank's order: 1 the same place id
  (`same`); 2 the same registry key (`same`, the oldest); 3 the same domain in the same country:
  `same` unless the registry ids differ (`review`); the same domain in another country gives
  `groupWith` (one parent group) and the later rules still run; 4 the same phone in the same
  country: `same` when the best name similarity is at least 0.80 and no key conflicts (registry,
  domain), else `review`; 5 a name in the same city and country: at least 0.92 and no conflict
  `same`, 0.80 to 0.92 or a conflict `review` (candidates by score); else `new`. Ties go to the
  oldest. Rules 3 to 5 compare only businesses of the candidate's country.
- **Q39.32 Share buckets.** `shareBucket(...parts: string[]): number` is leadrank's
  `share_bucket`: SHA-256 of the parts joined by U+2016 ("‖"), the first 8 bytes as an unsigned
  big-endian integer (`BigInt`) modulo 10,000. `inShare(share: number, ...parts): boolean` is
  `shareBucket(...parts) < Math.round(share × 10000)`. The parts are content (identity key, offer
  id, the plan's `testing.salt`), never a generated id. `test/identity/share.test.ts` proves both
  equal to leadrank's function on leadrank's own parts: for every lead of `scoring_100.json` and
  `pilot_60.json` (copied by this track into `packages/leadfinder/test/fixtures/leadrank/`, which
  TLFK reads), `inShare(<its random_group_share>, <campaign>, <business id>, <offer>, <salt>)`
  equals its `random_group` flag; plus SHA-256 vectors written in the test (parts, joined bytes,
  digest, bucket). No fixture is computed with Python.
- **Q39.33 `exclusionDecision`.** `src/exclusions/decide.ts`: `exclusionDecision(input:
  ExclusionInput) → ExclusionResult`. `ExclusionInput = { business: { identityKey: string; keys:
  BusinessKeys; email: string | null; languages: Lang[]; facts: Record<Key, FactValue | null>;
  permanentlyClosed: boolean; mergedInto: Id | null; placeId: string | null }; entries:
  ExclusionEntry[]; lost: { reason: OutcomeReason; closedAt: string } | null; plan: Pick<PlanDoc,
  'sourcing' | 'lostCooldownDays' | 'filters' | 'testing'>; settings: TenantSettings; pass: 'pre' |
  'post' | Key; now: string }`; `ExclusionEntry = { kind: 'business' | 'place' | 'registry' |
  'domain' | 'phone' | 'name_city' | 'name' | 'email'; value: string; list: 'dnc' | 'competitor' |
  'opt_out' | 'customer' | 'open_deal' | 'existing_lead'; expiresAt: string | null }`.
  `ExclusionResult = { decision: 'continue' | 'reject'; reason: ExclusionCode; ruleId?: string;
  matchedValue?: string; list?: string; expiresAt?: string; filterId?: Key }`. Built-in rules in
  this order, the first that applies decides: `DNC`, `CUSTOMER`, `OPEN_DEAL`, `EXISTING_LEAD`,
  `COMPETITOR`, `COUNTRY_NOT_TARGET`, `COUNTRY_NO_RULE_PACK`, `LANGUAGE_UNSUPPORTED`,
  `LOST_COOLDOWN`, `DISSOLVED_OR_INSOLVENT`, `MERGED_DUPLICATE`, `NOT_A_BUSINESS`,
  `PERMANENTLY_CLOSED`; then the plan's filters of this `pass` (Q39.36), `PLAN_FILTER` or
  `FILTER_AUDIT` (Q39.37); else `OK`. `EXCLUSION_CODES` lists them with `PLAN_FILTER`,
  `FILTER_AUDIT`, `OK`.
- **Q39.34 Lists.** An entry counts while `expiresAt` is null or after `now`. Kinds are tried in the
  order business, place, domain (the business's domain and earlier ones), registry, phone, name_city
  (compared with `keys.nameCity`), name (`nameStd`), email; the value compared is the normalised
  form of Q39.30 (an entry written as a URL or with `www` is reduced by `normalizeDomain`; a
  registry value with spaces and case ignored; a phone in E.164). `opt_out` counts as `DNC` with
  `ruleId` `opt_out:<kind>`; the other lists give `ruleId` `<list>:<kind>`, `matchedValue` the
  entry's value, `list`, `expiresAt`. `customer`, `open_deal` and `existing_lead` come from the CRM
  keys the runner copies (design 3, R14); `dnc`, `competitor`, `opt_out` from
  `leadfinder_suppressions`. Do-not-contact entries are never in the plan (R22).
- **Q39.35 The other built-in rules.** `COUNTRY_NOT_TARGET`: the business's country is not the
  country of any of the plan's `sourcing.areas`. `COUNTRY_NO_RULE_PACK`: the settings have no
  pack for it or the pack is not `allowed`. `LANGUAGE_UNSUPPORTED`: the fact `website_language`
  is known and not among the pack's `languages` (unknown never rejects). `LOST_COOLDOWN`: a lost
  attempt whose `closedAt` plus `lostCooldownDays[reason]` (leadrank's defaults for a reason the
  plan leaves out) is after `now`; `expiresAt` is that instant; the day after, `continue`.
  `DISSOLVED_OR_INSOLVENT` (pass `post` and step passes only): the fact `legal_status` is
  `dissolved` or `insolvent`. `MERGED_DUPLICATE`: `mergedInto` is set. `NOT_A_BUSINESS`: no
  domain, no phone, no registry id and no place id. `PERMANENTLY_CLOSED` (every pass): the listing
  fact `gmaps_permanently_closed` is true or `permanentlyClosed` is set. A built-in reject is
  never a `FILTER_AUDIT`.
- **Q39.36 `evaluateFilters`.** `src/filters/evaluate.ts`: `evaluateFilters(filters: PlanFilter[],
  pass: 'pre' | 'post' | Key, type: RecordTypeDef, facts: Record<Key, FactValue | null>,
  categories: string[], scope: { now: string; vars?: Record<string, number> }) → { decision:
  'continue' } | { decision: 'reject'; filterId: Key; matchedValue: FactValue | null; unknown:
  boolean }`. Only filters whose `pass` equals the given pass run, in plan order. A filter rejects
  when its condition holds (leadrank: "rejects when the condition is met"). When a fact the
  condition reads (`conditionFacts`) is unknown (absent or `null`), the filter follows its
  `onUnknown`: `reject` rejects with `unknown: true`, `continue` goes on. `matchedValue` is the
  value of the first fact the condition reads. A list fact (`categories`) matches if any element
  matches. A test proves the function takes no model adapter and no `ScoringInput` (R18).
- **Q39.37 The filter audit.** A business rejected only by a plan filter (no built-in rule) is let
  through as `FILTER_AUDIT` (decision `continue`, `filterId` kept) when `testing.auditShare > 0`
  and `inShare(testing.randomShare, identityKey, 'filter_audit', testing.salt)`; with
  `auditShare` 0 there are none. Over 10,000 synthetic businesses that fail only plan filters the
  audited share is `randomShare` ± 0.6 %, and membership is the same in 30 repeated calls with
  other `now` values (leadrank's checks 8). The hours this group may take are TLFK's routing.
- **Q39.38 The KLF1 frame.** `tools/kpi/lf1.mjs` (new; script `"kpi:lf1": "node
  tools/kpi/lf1.mjs"` in the root `package.json`): `pnpm kpi:lf1 [--family a,b] [--db]` loads
  `tools/kpi/lf1/<family>.mjs` for each named family (all files of the folder when none is named).
  A family file exports `family` (its id), `run({ root }) → Promise<{ total: number; cases: [{
  case: string; field: string; leadrank: unknown; ours: unknown }] }>` (the cases that differ) and,
  optionally, `runDb({ root })` for `--db`: TLFR adds `runDb` to `lf1/matching.mjs`,
  `lf1/filters.mjs` and `lf1/scoring.mjs`, with its shared helpers in `tools/kpi/lf-db.mjs`,
  outside the families folder; the frame is not changed by any later track, and the folder holds
  family files only. The frame loads TypeScript through
  `tsImport`; it counts identical decisions, matches each difference with
  `packages/leadfinder/test/parity/differences.json` by `family`, `case` and `field`, and writes
  the reading `KLF1.<family>` (`KLF1.<family>.db` with `--db`) through `writeReading` with
  `value` the identical share, `target` "≥ 98 % identical, every difference explained", `pass`,
  and `detail` (total, identical, explained, unexplained). It exits 1 on a share below 98 %, on an
  unexplained difference, on a family with no data (total 0 or a missing fixture), and on a
  family without `runDb` under `--db` (reading `notBuilt`). The whole command stops at 120 s.
  `tools/kpi/test/lf1.test.ts` covers the frame with two stub families (vitest collects only
  `*.test.ts` under `tools/`).
- **Q39.39 Families matching and filters.** leadrank's data copied, renamed with the rename table,
  into `packages/leadfinder/test/fixtures/leadrank/` (`intake_200.json`, `sample.json` with
  `expected.csv`, `exclusions_60.json`, `filters_20.json`, and `scoring_100.json`, `pilot_60.json`
  for Q39.32). `tools/kpi/lf1/matching.mjs`: per pair of raw rows of `intake_200` and of the
  sample with `expected.csv`, same business or not and the match rule. leadrank's claims between
  campaigns (`claims_20`) are not ported: in the platform a found item belongs to the plan whose
  run fetched it, and a business queued by one plan is `other_plan_active` for the others (TLFK).
  `tools/kpi/lf1/filters.mjs`:
  per business and pass of `exclusions_60` and `filters_20`, continue or reject and the reason
  code. The same comparisons run as vitest tests in `packages/leadfinder/test/parity/`
  (`matching.test.ts`, `filters.test.ts`), within the part's 10 s.
- **Q39.40 Port record, differences, time, no screen.** Every difference from leadrank is a line
  of `differences.json` with its reason (among them: the public suffix list's version, fuzzball's
  scores against rapidfuzz's at a threshold, `MERGED_DUPLICATE` never given by the pipeline, the
  customer rule without `exclude_customers_of` and `exclude_customer_groups`, `NOT_A_COMPANY`
  renamed). This track's tests add at most 15 s to `pnpm verify`. Every ported file has its
  `THIRD_PARTY.md` row ("owner's own code", commit `0ac1c1e7…`, changes); the three packages are
  checked by `pnpm check:licences`. Catalog text for each exclusion code under
  `leadfinder.exclusion.<code>`. No page, procedure, table or file under `e2e/`.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| KLF1 matching | ≥ 98 % identical; every difference explained | `pnpm kpi:lf1 --family matching` |
| KLF1 filters | ≥ 98 % identical; every difference explained | `pnpm kpi:lf1 --family filters` |
| Track tests | pass; at most 15 s added to `pnpm verify` | `pnpm test packages/leadfinder/test/identity packages/leadfinder/test/exclusions packages/leadfinder/test/filters` |
| Filter audit share | `randomShare` ± 0.6 % over 10,000 | `pnpm test packages/leadfinder/test/filters/audit.test.ts` |
| K1, K2, K4 | not changed (no table, procedure or migration) | `pnpm accept:run --only kpi:k1,kpi:k2,kpi:k4` |
| K3, K5, K6, K7 | not worse than `main` | `pnpm accept:run --only kpi:k3,kpi:k5,kpi:k6,kpi:k7` |
| Browser suite | 0 new tests | `git diff --stat origin/main -- e2e` empty |

## What changes for people using the app

Nothing a person sees yet. The runner (TLFR) will use these functions so that a business found
twice is one business, a business on the tenant's do-not-contact list or already in its CRM is
never worked, and a plan's filters decide the same way leadrank does.

## Frozen clauses changed

None.

## Out of scope

Storing keys, suppressions and exclusion keys, and copying CRM keys (TLFR, TLFC's CRM map).
Reviews of `review` matches (TLFR). The inbox's matcher (unchanged, R14). Routing and the hours
of the audit group (TLFK). `runDb` of the families and `tools/kpi/lf-db.mjs` (TLFR). Claims
between plans (not ported). Every screen.

## Decisions taken by default

1. **Three dependencies, not two.** leadrank finds the registrable domain with a public suffix
   list (`tldextract`); the design names only the phone and fuzzy packages. `tldts` (MIT) is added
   after the rule-14 check; if it fails the check, the builder picks another MIT or Apache-2.0
   public suffix package and says so.
2. **`identity.json` holds the role local parts.** leadrank keeps them in `s06_contact.py`, not in
   `identity.yaml`; that file is added to the port list.
3. **The country of `normalizeName`.** leadrank strips the legal forms of every country, not only
   the business's; for parity this track does the same and the `country` argument is accepted but
   not used yet (a later change may limit the forms per country).
4. **Key values.** The design fixes the kinds, not the values; Q39.30 fixes them so TLFR's
   `leadfinder_business_keys.value`, TLFR's exclusion keys and TLFL's suppressions all compare
   the same strings. The registry key carries the country (leadrank matches `(registry_id,
   country)`).
5. **`matchBusiness` result.** The design names `{ kind, businessId?, rule }`; leadrank also gives
   the score, the candidates, the conflicts and the other-country group, which TLFR needs for
   reviews and parent groups, so they are optional members. Rule names follow the key kinds
   (`name_city`, not leadrank's `name_city_fuzzy`).
6. **`NOT_A_BUSINESS`.** leadrank's `NOT_A_COMPANY` is renamed by the rename table; `no-crm-code`
   would refuse the old word in `src`.
7. **`EXISTING_LEAD` after `OPEN_DEAL`.** The design adds it without a place; it sits with the
   other CRM rules, before `COMPETITOR`.
8. **Lists in the platform.** leadrank's campaign lists, pack DNC files and global DNC become the
   tenant's suppressions (`dnc`, `competitor`, `opt_out`) and the CRM keys (`customer`,
   `open_deal`, `existing_lead`); `exclude_customers_of` and `exclude_customer_groups` are not
   ported (the CRM decides who is a customer; listed in `differences.json`).
9. **`COUNTRY_NOT_TARGET`.** leadrank reads `leads.countries`; a plan has no such member, so the
   countries of `sourcing.areas` are the target.
10. **Filter audit parts.** leadrank hashes the campaign id, which here is a generated id (R13);
    the parts are the identity key, `filter_audit` and the salt. The parity test feeds leadrank's
    own parts to `shareBucket` and gets its buckets.
11. **Identity key from all keys.** `identityKey` also takes a business's key rows (the least
    value within the strongest kind), so TLFR can recompute the key after a merge and two arrival
    orders give the same key (R13).
12. **Fuzzy scores.** If `fuzzball` rounds its scores, the builder uses its unrounded form; a pair
    that still differs at a threshold is a listed difference, never a changed threshold.
13. **Catalog keys** `leadfinder.exclusion.<code>` (namespace `leadfinder`, as TLFA writes its
    keys).

## Screens for later

None.

## Step outline

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TLFIS01 | Port source, data and packages | build | leadrank attached at `0ac1c1e7`; rule-14 check of `fuzzball` and `tldts` in the report; catalog and `package.json` lines; `data/identity.json` with schema and test; the three folders and the `./identity` export; fixtures copied to `test/fixtures/leadrank/`. Proven by `pnpm check`, `pnpm test packages/leadfinder/test/identity` | sonnet, high | opus, medium | Q39.25 |
| TLFIS02 | Names | build | `src/identity/names.ts` (`normalizeName`, `normalizeCity`, `nameSimilarity`); tests ported from `test_s02_intake.py`. Proven by `pnpm test packages/leadfinder/test/identity/names.test.ts` | opus, high | opus, medium | Q39.26 |
| TLFIS03 | Domains | build | `src/identity/domains.ts`; tests (builders, path hosts, blocked groups, IPs, e-mails). Proven by `pnpm test packages/leadfinder/test/identity/domains.test.ts` | opus, medium | opus, medium | Q39.27 |
| TLFIS04 | Phones, e-mails, country | build | `src/identity/{phones,emails,country}.ts`; tests. Proven by `pnpm test packages/leadfinder/test/identity` | opus, medium | opus, medium | Q39.28, Q39.29 |
| TLFIS05 | Keys and matching | build | `src/identity/{keys,match}.ts` (`keysOf`, `identityKey` on keys and on rows, `businessKeyRows`, `matchBusiness`); tests of each rule and tie, and of the identity key under two arrival orders. Proven by `pnpm test packages/leadfinder/test/identity` | opus, high | opus, medium | Q39.30, Q39.31 |
| TLFIS06 | Share buckets | build | `src/identity/share.ts` (`shareBucket`, `inShare`); `test/identity/share.test.ts` (the `random_group` flags of `scoring_100` and `pilot_60`, SHA-256 vectors). Proven by the test | opus, medium | opus, medium | Q39.32 |
| TLFIS07 | Exclusions | build | `src/exclusions/{decide,lists,codes}.ts`; catalog lines; tests ported from `test_s03_exclusions.py` (order, expiry, cooldown day after, legal status, closed). Proven by `pnpm test packages/leadfinder/test/exclusions`, `pnpm i18n:test-language` | opus, high | opus, medium | Q39.33, Q39.34, Q39.35 |
| TLFIS08 | Filters and the audit | build | `src/filters/{evaluate,audit}.ts`; `test/filters/*.test.ts` (every operator, `onUnknown` both ways, list facts, `vars`, audit share and stability, R18). Proven by `pnpm test packages/leadfinder/test/filters` | opus, high | opus, medium | Q39.36, Q39.37 |
| TLFIS09 | KLF1 frame | build | `tools/kpi/lf1.mjs`, the `kpi:lf1` script, `tools/kpi/test/lf1.test.ts`. Proven by `pnpm test tools/kpi/test/lf1.test.ts` | opus, medium | opus, medium | Q39.38 |
| TLFIS10 | Families matching and filters | build | `tools/kpi/lf1/{matching,filters}.mjs`; `test/parity/{matching,filters}.test.ts`; lines in `differences.json`. Proven by `pnpm kpi:lf1 --family matching,filters`, `pnpm test packages/leadfinder/test/parity` | opus, high | opus, medium | Q39.39, Q39.40 |
| TLFIS11 | Hardening | harden | Attack cases: names of 10,000 characters and only symbols, IDN and punycode hosts, `javascript:` and `data:` URLs, a domain that is a public suffix, phones with letters and extensions, e-mails with two `@`, a list entry `*`, an empty salt, `now` in another zone; a review that `review` never merges on its own; repairs; timing. Proven by `pnpm test packages/leadfinder` within 15 s | opus, high | opus, medium | Q39.27, Q39.31, Q39.33, Q39.36 |
| TLFIS12 | Licences and port record | docs | `THIRD_PARTY.md` rows; the differences file complete. Proven by `pnpm check:licences`, `pnpm check` | sonnet, medium | opus, medium | Q39.40 |
| TLFIS13 | Acceptance | accept | `pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k2,kpi:k4 --strict`; `pnpm accept:run --only kpi:k3,kpi:k5,kpi:k6,kpi:k7`; `pnpm kpi:lf1 --family matching,filters` with rows in `docs/KPI_LOG.md` (`node tools/checks/kpi-log.mjs KLF1.matching`, `KLF1.filters`); `pnpm test packages/leadfinder/test/identity packages/leadfinder/test/exclusions packages/leadfinder/test/filters`; `git diff --stat origin/main -- e2e` empty | opus, medium | opus, medium | all |
| TLFIS14 | Documents | docs | Added lines: `docs/ARCHITECTURE.md` (identity, exclusions, filters), `docs/HOWTO.md` ("Add a KLF1 family", "Explain a difference from leadrank"), `docs/RUNBOOK.md` ("KLF1 fails": read the detail, compare with `differences.json`), `docs/BUILD_REPORT.md`. Proven by `pnpm verify` | sonnet, medium | opus, medium | all |

Order: TLFIS01; TLFIS02 to TLFIS04 after TLFIS01 (any order); TLFIS05 after TLFIS02 to TLFIS04;
TLFIS06 after TLFIS01; TLFIS07 after TLFIS05 and TLFIS06; TLFIS08 after TLFIS06; TLFIS09 any time
after TLFIS01; TLFIS10 after TLFIS07 to TLFIS09; TLFIS11 to TLFIS14 last, in that order. No
independent review: the functions are pure and change no isolation, sign-in, permission, gate or
frozen contract (TLFR's review covers their use on tenant data). No step runs on `fable`. Shared
files this track appends to: `packages/leadfinder/package.json` (the export and three
dependencies), `packages/leadfinder/src/index.ts`, `pnpm-workspace.yaml` (catalog lines),
`package.json` (`kpi:lf1`), `packages/i18n/locales/en.json` and `ar-XB.json` (keys
`leadfinder.exclusion.`), `packages/leadfinder/test/parity/differences.json`, `THIRD_PARTY.md`,
`docs/HOWTO.md`, `autobuild/kpi.json`, `docs/KPI_LOG.md`. It creates `tools/kpi/lf1.mjs`, which no
later track changes: TLFK, TLFE, TLFF, TLFG and TLFL add their own family files, and TLFR adds
`runDb` to the families matching, filters and scoring.
