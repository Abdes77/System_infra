# TADCS04 · What may leave, with what, and when

- Mark: **free**: it uses only what `main` had on 23 December 2026, and leaves it green alone (section 2). It may be built
  beside one of TADCS06, 09b, 10a; they own no file in common but `docs/DECISIONS.md` (from a worktree your lines stand in the
  report).
- Requirements: Q41.1710, Q41.1711, Q41.1712, Q41.1713, Q41.1717. Print them: `node autobuild/steps/tadc-checks.mjs req Q41.1710
  Q41.1711 Q41.1712 Q41.1713 Q41.1717`

## Outcome

For a result it is decided in five small files whether it may leave at all, whether hashes of the person may go with it, what
the request holds, what value it names, how old it may be, when it is due and whether it may be sent a second time. Every wire
is called only with their answer.

## Read

- the rules and types this step needs: `node autobuild/steps/tadc-checks.mjs part 1 2 3 4.11 4.12 4.31 4.37 5.wire-shape
  5.consent 5.value` (of `autobuild/steps/TADC-common.md`; "section" and "default" below mean its sections and the points of its
  section 4)
- with `req`: Q41.1710, Q41.1711, Q41.1712, Q41.1717, Q41.1713 (from "`ready_at` is the latest" to its end), Q41.1715 (first
  table)
- `packages/server/test/advertising/results/oracle.ts`, `oracle/{consent,doubt}.json` (frozen)
- `packages/tax/src/countries.ts` (`isEuCountry`), `packages/server/src/inbox/leads-resolve.ts` lines 64 to 85
  (`normalizePhoneKey`), `packages/server/package.json`
- `packages/ads-wire-meta/src/hash.ts` lines 30 to 70 (`holdsPhone`: read it, write our own) and `src/results.ts` lines 74 to 95
  (which form of `fbclid` the wire takes)
- `packages/money/src/convert.ts`, `packages/server/src/money/rates.ts` lines 1 to 60

## Owns

- `packages/server/src/advertising/results/{consent,countries,value,payload,rules}.ts`
- `packages/server/test/advertising/results/{consent,countries,payload,value,rules}.test.ts`
- `packages/server/package.json`
- `pnpm-lock.yaml`
- `docs/DECISIONS.md` (lines at its end only)

## Do not change

- `packages/server/test/advertising/results/attacks/`: frozen, written before the code; the specification of every later step
- `packages/server/test/advertising/results/oracle.ts`, `oracle/`, `planted.json`: frozen, the second opinion
- what "Never edited" in section 3 lists, unless "Owns" names it; in `autobuild/` only your report, `FINDINGS.md` and what
  "Owns" names

## Interfaces and what is settled

- The signatures of section 5.
- **`mayLeave`**, in this order: a "no" (`deniedBy`, or the origin's own `denied`, or a consent that is none of the three):
  nothing leaves, `denied`, wherever the person lives and whatever else was granted; `granted`: ids and hashes; `unknown` and
  protected: `consent_missing`; `unknown`, not protected, Microsoft: `consent_missing` (its wire refuses it); else own ids only,
  `hashes: false`.
- **Protected** when any holds: one of `originCountries` or `originCountry` is protected (default 37); one of the phones has a
  protected country; `originCountry` is null and one of the firm's countries is protected; `originCountry` is null and the
  campaign's countries are not known (null), are an empty list, or hold a protected one. The firm's country never frees a
  person, a phone number never frees one.
- `countries.ts`: the 27 of `isEuCountry` (`@erp/tax`, allowed for the server by `.dependency-cruiser.cjs`; add `"@erp/tax":
  "workspace:*"` to the server's dependencies, `pnpm install`), and `IS`, `LI`, `NO`, `GB`, `CH`, `AX`, `GF`, `GP`, `MQ`, `RE`,
  `YT`, `MF`: 39. A country in another form (lower case, three letters, empty) counts like none. `isProtectedPhone`: text that
  begins with `+` or `00` is read with `libphonenumber-js`; protected by its country, and also when its calling code belongs to
  a protected country, valid or not (default 12). Other text says nothing.
- **`payload.ts` is the only place that builds a `WireResult`.** Only the click ids of this platform go in: Google `gclid`,
  `gbraid`, `wbraid`; Meta `fbclid`; Microsoft `msclkid`; TikTok `ttclid`; LinkedIn `li_fat_id`. `email` and `phone` are null
  unless `leave.hashes`. No name, address, record id, title or free text can be handed in: the input has no member for it.
  `value` is null for `qualified`.
- An id (click or lead) is left out when it holds `@` or `%40` in any case, or when its digits **contain** the digits of the
  phone number, with or without country code and leading zeros. The phone is given for this test also when no hashes may leave;
  it then stands in no output. A bare `fbclid` becomes `fb.1.<ms>.<fbclid>` with `landedAt`, else `originAt`, never `at`; a
  ready one stays. Nothing left to find the person by: `no_id`; TikTok without a lead id always.
- `value.ts`: the amount in the account's currency; another currency with the rate given (`convertAmount`, half away from zero);
  no rate, no amount, below 0 or no safe integer: null. It never throws.
- `rules.ts`, one table, members per platform: oldest `at` in days (Google, Microsoft, LinkedIn 90, Meta 6, TikTok 27); longest
  from origin to result (90, 90, 90; TikTok 28; Meta none); hours a new target needs (Google 6, Microsoft 2, else 0); targets
  `each` or `both` (Meta, TikTok); second send: Google to the same target of the same account, Meta and TikTok also within 40
  hours of `maybeTakenAt`, Microsoft when `msclkid` was in it, LinkedIn never; corrections only at Google. For every platform a
  second send needs `sameTarget` and `sameAccount`.
- `readyAt`: the latest of `at` + 2 hours, `originAt` + `waitMinutesAfterClick`, `targetMadeAt` + the hours above. `nextLook` by
  `looks` (0 first): `billing` 24 hours; `account` 1, 6, then 24; `target` and `order` 1; `transient` 1, 1, 6, 12, then 24
  (default 31). `doubtUntil(attempt)`, counted claims with this one: 5 minutes, then 1, 6 and 12 hours. Exactly at a bound
  counts as inside for ages, as outside for the 40 hours.

## Done when

- `consent.test.ts`: every row of `oracle/consent.json`, expanded, agrees with `mayLeave`; the test counts the combinations and
  fails when one is left out
- `countries.test.ts`: each of the 39 codes by name and a phone number of each; `+1`, `+61`, `+81` not protected; Jersey,
  Svalbard and an invalid `+49` number protected; the table holds no other code
- `payload.test.ts`: a table per platform; with `hashes: false` no output holds any part of the e-mail or phone (searched in the
  JSON, five spellings of the number, also inside ids); every member of the output is named in the test
- `rules.test.ts`: agrees with every row of `oracle/doubt.json` that says `decidedBy: rules`, and names how many there are and
  how many are left to TADCS12a; each age one second before and after its bound; each line of `nextLook`, `doubtUntil`
- `value.test.ts`: JPY, KWD and EUR, a rate missing, a negative, an unsafe amount
- these pass: `node autobuild/steps/tadc-checks.mjs free`, `pnpm install --frozen-lockfile`, `node
  autobuild/steps/tadc-checks.mjs tests packages/server/test/advertising/results/consent.test.ts
  packages/server/test/advertising/results/countries.test.ts packages/server/test/advertising/results/payload.test.ts
  packages/server/test/advertising/results/value.test.ts packages/server/test/advertising/results/rules.test.ts`, `pnpm
  check:licences`, `node autobuild/steps/tadc-checks.mjs attacks TADCS04`, `node autobuild/steps/tadc-checks.mjs scope TADCS04`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; the report has `Rule 14:`, `Provides:`,
  `Deviations:`, and no line `Verify:`: **the full `pnpm verify` is made after you by the track session (section 1), never by
  you**

## Out of scope

- Where the facts, the record, the rate and the account come from (TADCS09a, 12a).

## Review

By an agent that did not see the work, on Opus at high effort. Every way a person's data gets past `mayLeave` or into a
`WireResult`. Compute twenty combinations by hand; then values the types do not promise: undefined members, an empty string as
country, a number with letters. Hand over an e-mail as `gclid`, encoded twice; a phone as `msclkid` with blanks, dots, a leading
zero, inside a longer number; a name in the currency. Do not run the full `pnpm verify` (section 1).
