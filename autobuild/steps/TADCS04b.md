# TADCS04b · Value, payload, ages and second sends

- Mark: **free**: it uses only what `main` had on 23 December 2026, and leaves it green alone (section 2). It may be built
  beside one of TADCS04a, 05a, 06, 09b, 10a; they own no file in common but `docs/DECISIONS.md` (from a worktree your lines
  stand in the report).
- Requirements: Q41.1711, Q41.1712, Q41.1717, Q41.1713. Print them: `node autobuild/steps/tadc-checks.mjs req Q41.1711 Q41.1712
  Q41.1717 Q41.1713`

## Outcome

What a request holds about a person, what value it names, how old it may be, when it is due and whether it may be sent a second
time is decided in three small files, as data where it differs by platform.

## Read

- the rules and types this step needs: `node autobuild/steps/tadc-checks.mjs part 1 2 3 5.wire-shape 5.consent 5.value` (of
  `autobuild/steps/TADC-common.md`; "section" and "default" below mean its sections and the points of its section 4)
- with `req`: Q41.1711, Q41.1712, Q41.1717, Q41.1713 (from "`ready_at` is the latest" to its end), Q41.1715 (first table)
- `packages/ads-wire-meta/src/hash.ts` lines 30 to 70 (`holdsPhone`: read it, write our own) and `src/results.ts` lines 74 to 95
  (which form of `fbclid` the wire takes)
- `packages/money/src/convert.ts`, `packages/server/src/money/rates.ts` lines 1 to 60
- `packages/server/test/advertising/results/oracle.ts`, `oracle/doubt.json` (frozen)

## Owns

- `packages/server/src/advertising/results/value.ts`
- `packages/server/src/advertising/results/payload.ts`
- `packages/server/src/advertising/results/rules.ts`
- `packages/server/test/advertising/results/payload.test.ts`
- `packages/server/test/advertising/results/value.test.ts`
- `packages/server/test/advertising/results/rules.test.ts`
- `docs/DECISIONS.md` (lines at its end only)

## Do not change

- `packages/server/test/advertising/results/attacks/`: frozen, written before the code; the specification of every later step
- `packages/server/test/advertising/results/oracle.ts`, `oracle/`, `planted.json`: frozen, the second opinion
- what "Never edited" in section 3 lists, unless "Owns" names it; in `autobuild/` only your report, `FINDINGS.md` and what
  "Owns" names

## Interfaces and what is settled

- The signatures of section 5.
- `payload.ts` is the only place that builds a `WireResult`. Only the click ids of this platform go in: Google `gclid`,
  `gbraid`, `wbraid`; Meta `fbclid`; Microsoft `msclkid`; TikTok `ttclid`; LinkedIn `li_fat_id`. `email` and `phone` are null
  unless `leave.hashes`. No name, address, record id, title or free text can be handed in: the input has no member for it.
  `value` is null for `qualified`.
- An id (click or lead) is left out when it holds `@` or `%40` in any case, or when its digits **contain** the digits of the
  phone number, with or without country code and leading zeros. The phone is given for this test also when no hashes may leave;
  it then stands in no output. A bare `fbclid` becomes `fb.1.<ms>.<fbclid>` with `landedAt`, else `originAt`, never `at`; a
  ready one stays.
- Nothing left to find the person by: `no_id`. TikTok without a lead id is always `no_id` (its `crm:` target takes no click id).
- `value.ts`: the amount in the account's currency; another currency with the rate given (`convertAmount`, half away from zero);
  no rate, no amount, below 0 or no safe integer: null. It never throws.
- `rules.ts`, one table, members per platform: oldest `at` in days (Google, Microsoft, LinkedIn 90, Meta 6, TikTok 27); longest
  from origin to result (90, 90, 90; TikTok 28; Meta none); hours a new target needs (Google 6, Microsoft 2, else 0); targets
  `each` or `both` (Meta, TikTok); second send: Google to the same target of the same account, Meta and TikTok also within 40
  hours of `maybeTakenAt`, Microsoft when `msclkid` was in it, LinkedIn never; corrections only at Google. For every platform a
  second send needs `sameTarget` and `sameAccount`.
- `readyAt`: the latest of `at` + 2 hours, `originAt` + `waitMinutesAfterClick`, `targetMadeAt` + the hours above. `nextLook`:
  `billing` 24 hours; `account` 1, 6, then 24; `target` and `order` 1. `doubtUntil`: 5 minutes, then 1, 6 and 12 hours.
- Exactly at a bound counts as inside for ages, as outside for the 40 hours.

## Done when

- `payload.test.ts`: a table per platform; with `hashes: false` no output holds any part of the e-mail or phone (searched in the
  JSON, five spellings of the number, also inside ids); every member of the output is named in the test
- `rules.test.ts`: agrees with every row of `oracle/doubt.json`; each age one second before and after its bound; each line of
  `nextLook`, `doubtUntil`
- `value.test.ts`: JPY, KWD and EUR, a rate missing, a negative, an unsafe amount
- these pass: `node autobuild/steps/tadc-checks.mjs free`, `node autobuild/steps/tadc-checks.mjs tests
  packages/server/test/advertising/results/payload.test.ts packages/server/test/advertising/results/value.test.ts
  packages/server/test/advertising/results/rules.test.ts`, `node autobuild/steps/tadc-checks.mjs attacks TADCS04b`, `node
  autobuild/steps/tadc-checks.mjs scope TADCS04b`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; last, **in the main checkout only** (section
  1; not below `/home/user/wt/`), `node autobuild/steps/tadc-checks.mjs save TADCS04b` ends with exit 0 (the full `pnpm verify`)
  and the report has its line `Verify: exit 0 in <s> s`; the report also has `Rule 14:`, `Provides:`, `Deviations:`

## Out of scope

- Reading the record, the rate or the account (TADCS12a).

## Review

By an agent that did not see the work, on Opus at high effort. Every way a person's data gets into a `WireResult`. Hand over an
e-mail as `gclid`, encoded twice; a phone as `msclkid` with blanks, dots, a leading zero, inside a longer number; a name in the
currency. Do not run the full `pnpm verify` (section 1).
