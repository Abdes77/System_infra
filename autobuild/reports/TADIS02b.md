STATUS: DONE

# TADIS02b: leads of Meta and LinkedIn, and what must come out of them

New in `packages/server/test/advertising/leads/fixtures/`: `meta.json` (20 cases), `linkedin.json` (23 cases), `read.ts`,
`fixtures.test.ts`. No full `pnpm verify`, as the brief says; the next step's full run covers it.

## Done when

- `fixtures.test.ts` passes; no real person, address or number:
  `pnpm test packages/server/test/advertising/leads/fixtures/fixtures.test.ts`: `Test Files 1 passed (1)`, `Tests 16 passed (16)`
  (the test checks that every address is at `example.com` or `example.test` and every number is `+1 202 555 01xx`).
- `node autobuild/steps/tadi-checks.mjs free`: `tadi-checks free: ok`
- `node autobuild/steps/tadi-checks.mjs scope TADIS02b`: `tadi-checks scope: ok`
- `node tools/verify.mjs --only typecheck`: `verify: ok`, exit 0
- `node tools/verify.mjs --only lint`: `verify: ok`, exit 0
- `node tools/verify.mjs --only check`: `verify: ok`, exit 0

Rule 14: nothing to search for: the step writes data, a reader and a test. `libphonenumber-js` (installed) was tried to confirm
that the invented `+1 202 555 01xx` numbers read as valid; it also takes a number out of a sentence by default, see Deviations.

Provides: `packages/server/test/advertising/leads/fixtures/read.ts`:
`leadFixtures(platform: LeadPlatform): LeadFixture[]`; `UNNAMED = 'Unnamed'`; types `LeadPlatform = 'meta' | 'linkedin'`,
`LeadField { name; value }`, `FixtureLead` (the members of `WireLead`), `ExpectedLead { name: string; email, phone,
postalCode, city, message: string | null; left: LeadField[] }`, `LeadFixture { id; title; source; country: string | null;
lead: FixtureLead; expect: ExpectedLead }`.
For TADIS06a: the comment at the head of `read.ts` states the rules behind `expect`. `expect.name` is the literal `Unnamed`
where there is no name, e-mail or phone, so the mapper is given `UNNAMED` (or the test puts it in).

Sources: the fixtures of `packages/ads-wire-meta/test/fixtures/listLeads/` (`answer.json`, `answer-more-ids.json`) and of
`packages/ads-wire-linkedin/test/fixtures/listLeads/` (`answer.json`, `answer-named.json`, `answer-test-lead.json`), with the
vendor page each names and its date read there (2026-12-22); both `readLead` functions; Q41.1626 for the question names.

Deviations:
- Every changed file is under "Owns" (`fixtures/*`, lines at the end of `docs/DECISIONS.md`).
- No vendor page was read by me (only the npm registry and GitHub are reachable). The lead shapes all come from wire fixtures;
  question names that no wire fixture holds (`phone_number`, `post_code`, `work_email`, `zip_code`) are those of Q41.1626.
- Rules that Q41.1626 does not state were decided (DECISIONS, `read.ts`), among them: a phone number is read only when the whole
  value is one, so TADIS06a must not use the extracting default of `libphonenumber-js`.
- The Meta wire replaces control characters by blanks before a lead leaves it. The Meta case still carries them, as the brief
  asks of both platforms.
