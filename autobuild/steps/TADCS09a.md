# TADCS09a · The people around a sale, and the "no" that stays

- Mark: **free**: it uses only what `main` had on 23 December 2026, and leaves it green alone (section 2).
- Requirements: Q41.1706, Q41.1707, Q41.1708. Print them: `node autobuild/steps/tadc-checks.mjs req Q41.1706 Q41.1707 Q41.1708`

## Outcome

For one sale it can be said which leads are the same person, which advertisement brought them, and whether any of them said no,
also when the lead that said it is deleted. A copy of an address is never believed: every hit is read again.

## Read

- the rules and types this step needs: `node autobuild/steps/tadc-checks.mjs part 1 2 3 4.4 4.13 5.binding 5.people-table` (of
  `autobuild/steps/TADC-common.md`; "section" and "default" below mean its sections and the points of its section 4)
- with `req`: Q41.1706, Q41.1707, Q41.1708
- `packages/server/src/advertising/results/{binding,role}.ts`, `packages/server/test/advertising/results/support.ts`
- `packages/server/src/inbox/leads-resolve.ts` lines 60 to 115 (`normalizeEmailKey`, `normalizePhoneKey`)
- `packages/db/migrations/tenant/4160_ads_results.sql`

## Owns

- `packages/server/src/advertising/results/people-table.ts`
- `packages/server/src/advertising/results/match.ts`
- `packages/server/test/advertising/results/people-table.test.ts`
- `packages/server/test/advertising/results/match.test.ts`
- `docs/DECISIONS.md` (lines at its end only)

## Do not change

- `packages/server/test/advertising/results/attacks/`: frozen, written before the code; the specification of every later step
- `packages/server/test/advertising/results/oracle.ts`, `oracle/`, `planted.json`: frozen, the second opinion
- what "Never edited" in section 3 lists, unless "Owns" names it; in `autobuild/` only your report, `FINDINGS.md` and what
  "Owns" names

## Interfaces and what is settled

- **Free by an argument**: the origins come through `OriginsOf` (section 5), which tests fill by hand and TADCS09c fills from
  TADI. Nothing else of TADI is needed here, so this code is not written again.
- `people-table.ts`: `personKeys(values)` (every normalized address and every number that is an international one; others are no
  key); `keyHash` = SHA-256 of tenant id, kind and value, each with its length or a separator that cannot stand in a value;
  `putPerson(tx, …)`, `dropPerson(tx, …)`, `putDenied(tx, { keys, originId, saidAt })`, `liftDenied(tx, originId)` (only this
  one takes a "no" away), `findPeople(tx, hashes)`, `findDenied(tx, hashes)`. They work inside the caller's write transaction.
  **No function gives a hash to its caller's caller**: no export returns one but `keyHash`, and `advertising/index.ts` never
  exports these files.
- `match.ts`: `personAround({ tenantId, reader, tables, originsOf, binding, lead, sale }): Promise<Around>` → `{ kind: 'found',
  originLeads, noLeads, personRecord, personRef, deniedBy } | { kind: 'look', why: 'no_address' | 'no_lead' | 'ambiguous' } | {
  kind: 'ambiguous' }`:
  - by the bound way the person's record or the lead; then **every** address and number of the person's record, the sale and the
    lead named is looked up, in every way; each hit is read with `getMany` and counts only when its address or number is still
    equal; the addresses and numbers of every lead found are looked up in turn, until nothing new is found; past 3 rounds or 50
    leads: `{ kind: 'ambiguous' }` (default 13);
  - **for the origin** count: the lead named; the leads with the same e-mail address, at most 5; without any of these one single
    lead with the same number. More than 5, or several by phone alone: `look`, `ambiguous`;
  - **for a "no"** count all hits, by e-mail or phone, however many, and every key in `ads_result_denied`; `deniedBy` is the
    origin that said it;
  - `personRef` is the oldest lead that counts for the origin. A record that is gone or not readable is no hit.
- `originFor(origins, at)`: the newest origin **with a platform** whose `at` is before `at`; none: `no_origin`. An older one
  never takes its place because the newest may not be used.
- Reads: at most 200 records a call, nothing read while a transaction is open that locks a row.

## Done when

- `people-table.test.ts`: two origins that say no with one address, one taken back: the "no" stands; the same person in two
  tenants has two hashes; a lead whose address changed; 20 writers at once
- `match.test.ts` on the CRM template with the bound role: each way; a lead found only through the phone of another lead; a
  stale hash; a sixth lead of a shared address that says no; a deleted lead whose "no" stands; 51 leads; a circle
- March by one platform and May by another: May; the May one denied: no other takes its place; none before the instant:
  `no_origin`
- a wrapped store proves that only the three bound types and only `get`, `getMany` are used
- these pass: `node autobuild/steps/tadc-checks.mjs free`, `node autobuild/steps/tadc-checks.mjs tests
  packages/server/test/advertising/results/people-table.test.ts packages/server/test/advertising/results/match.test.ts`, `node
  autobuild/steps/tadc-checks.mjs attacks TADCS09a`, `node autobuild/steps/tadc-checks.mjs scope TADCS09a`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; last, **in the main checkout only** (section
  1; not below `/home/user/wt/`), `node autobuild/steps/tadc-checks.mjs save TADCS09a` ends with exit 0 (the full `pnpm verify`)
  and the report has its line `Verify: exit 0 in <s> s`; the report also has `Rule 14:`, `Provides:`, `Deviations:`

## Out of scope

- Filling the table from the origins, the consent job (TADCS09c); rows and looks (TADCS09d); the rule itself (TADCS04a).

## Review

By an agent that did not see the work, on Opus at high effort. Somebody said no and is matched under another name: find the path
the search does not walk. Then the other side: a hit that is another person and becomes the origin. Look for a hash or an
address in an error, a log line or a returned value. Do not run the full `pnpm verify` (section 1).
