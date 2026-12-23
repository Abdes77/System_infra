# TADCS04a · Consent and protected countries

- Mark: **free**: it uses only what `main` had on 23 December 2026, and leaves it green alone (section 2). It may be built
  beside one of TADCS04b, 05a, 06, 09b, 10a; they own no file in common but `docs/DECISIONS.md` (from a worktree your lines
  stand in the report).
- Requirements: Q41.1710. Print them: `node autobuild/steps/tadc-checks.mjs req Q41.1710`

## Outcome

One pure function says for a result whether it may leave at all, and whether hashes of the person may go with it. Every wire is
called only with its answer.

## Read

- the rules and types this step needs: `node autobuild/steps/tadc-checks.mjs part 1 2 3 4.12 5.wire-shape 5.consent` (of
  `autobuild/steps/TADC-common.md`; "section" and "default" below mean its sections and the points of its section 4)
- with `req`: Q41.1710
- `packages/server/test/advertising/results/oracle.ts` and `oracle/consent.json` (frozen)
- `packages/tax/src/countries.ts` (`isEuCountry`), `packages/server/src/inbox/leads-resolve.ts` lines 64 to 85
  (`normalizePhoneKey`)
- `packages/server/package.json`

## Owns

- `packages/server/src/advertising/results/consent.ts`
- `packages/server/src/advertising/results/countries.ts`
- `packages/server/test/advertising/results/consent.test.ts`
- `packages/server/test/advertising/results/countries.test.ts`
- `packages/server/package.json`
- `pnpm-lock.yaml`
- `docs/DECISIONS.md` (lines at its end only)

## Do not change

- `packages/server/test/advertising/results/attacks/`: frozen, written before the code; the specification of every later step
- `packages/server/test/advertising/results/oracle.ts`, `oracle/`, `planted.json`: frozen, the second opinion
- what "Never edited" in section 3 lists, unless "Owns" names it; in `autobuild/` only your report, `FINDINGS.md` and what
  "Owns" names

## Interfaces and what is settled

- The signatures of section 5. The table of Q41.1710, decided in this order: a "no" (`deniedBy`, or the origin's own `denied`):
  nothing leaves, `denied`, wherever the person lives and whatever else was granted; `granted`: ids and hashes; `unknown` and
  protected: `consent_missing`; `unknown`, not protected, Microsoft: `consent_missing` (its wire refuses it); else own ids only,
  `hashes: false`.
- **Protected** when any holds: the origin's country is protected; one of the phones has a protected country; the origin has no
  country and one of the firm's countries is protected; the origin has no country and the campaign's countries are not known
  (null), are an empty list, or hold a protected one. The firm's country never frees a person, a phone number never frees one.
- `countries.ts`: the 27 of `isEuCountry` (`@erp/tax`, allowed for the server by `.dependency-cruiser.cjs`; add `"@erp/tax":
  "workspace:*"` to the server's dependencies, `pnpm install`), and `IS`, `LI`, `NO`, `GB`, `CH`, `AX`, `GF`, `GP`, `MQ`, `RE`,
  `YT`, `MF`: 39. A country in another form (lower case, three letters, empty) is not known, so it counts like none.
- `isProtectedPhone`: text that begins with `+` or `00` is read with `libphonenumber-js` (in the server's dependencies);
  protected by its country, and also when its calling code belongs to a protected country, valid or not (default 12). Other text
  says nothing.
- Unknown input (a consent that is none of the three) is treated as `denied`. Nothing here logs or throws with a value in the
  text.

## Done when

- `consent.test.ts`: every row of `oracle/consent.json`, expanded, agrees with `mayLeave`; the test counts the combinations and
  fails when one is left out
- `countries.test.ts`: each of the 39 codes by name and a phone number of each; `+1`, `+61`, `+81` not protected; Jersey,
  Svalbard and an invalid `+49` number protected; the table holds no other code
- these pass: `node autobuild/steps/tadc-checks.mjs free`, `pnpm install --frozen-lockfile`, `node
  autobuild/steps/tadc-checks.mjs tests packages/server/test/advertising/results/consent.test.ts
  packages/server/test/advertising/results/countries.test.ts`, `pnpm check:licences`, `node autobuild/steps/tadc-checks.mjs
  attacks TADCS04a`, `node autobuild/steps/tadc-checks.mjs scope TADCS04a`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; last, **in the main checkout only** (section
  1; not below `/home/user/wt/`), `node autobuild/steps/tadc-checks.mjs save TADCS04a` ends with exit 0 (the full `pnpm verify`)
  and the report has its line `Verify: exit 0 in <s> s`; the report also has `Rule 14:`, `Provides:`, `Deviations:`

## Out of scope

- Where the facts come from (TADCS09a, 12a); what the request holds (TADCS04b).

## Review

By an agent that did not see the work, on Opus at high effort. Every way a person's data gets past this rule. Compute twenty
combinations by hand, then try values the types do not promise: undefined members, an empty string as country, a number with
letters. Do not run the full `pnpm verify` (section 1).
