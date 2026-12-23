STATUS: DONE

# TADCS09a: The people around a sale, the "no" that stays, and the free half as one chain

The full `pnpm verify` was not run (TADC-common section 1); the track session makes it.

## Done when

- `people-table.test.ts`, 14 tests: two origins that say no, one taken back (same-person-14); two tenants, two hashes
  (same-person-15); a changed address; an older reading written last; 20 writers at once. With the lock of `people-table.ts` taken out for a
  try, two tests of the file failed with `deadlock detected`; it was put back.
- `match.test.ts`, 33 tests, on the CRM template read as the bound role: the ways person, lead, self and own; a lead found only through the
  phone of another lead; a stale hash; a sixth lead of a shared address that says no; a deleted lead whose "no" stands; 51
  leads; a circle; a "no" on the person record alone and on the sale; a wrapped store that saw only `get` and `getMany` for the three bound
  types. For `lead`, `self` and `own` other types of the template stand in for the sale type.
- March and May, the May one denied, none before the instant: same-person-16, -17, -18. Two leads, the older from Spain:
  same-person-13. These run on the facts of the frozen cases.
- `chain.test.ts`, 5 tests: a person who agreed; an unknown one outside the protected countries (click id only); an unknown one with a
  second lead from Spain (nothing); a "no" on a second lead (nothing, also after that lead is deleted, also when the refusal is forced into
  `resultPayload`); a sale never qualified (both kinds, one second apart); an answer lost and repeated with the same key.
- Commands, all after the last change of code:

| Command | Result |
| --- | --- |
| `node autobuild/steps/tadc-checks.mjs free` | exit 0, `tadc-checks free: ok` |
| `... tests packages/server/test/advertising/results` | exit 0, `Test Files 18 passed (18)`, `Tests 577 passed (577)` |
| `... attacks --free` | exit 0, `Tests 429 passed (429)`, `tadc-checks attacks: ok` |
| `... attacks TADCS09a` | exit 0, `Tests 47 passed (47)`, `tadc-checks attacks: ok` |
| `... scope TADCS09a` | exit 0, `tadc-checks scope: ok` |
| `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` | exit 0 each |

Rule 14: nothing searched on the registry: the step is platform-specific matching over our own tables. Reused from `main`: `normalizeEmailKey`
and `normalizePhoneKey` of the inbox, `node:crypto`, `getMany` of the record store, `principalOf`. Nothing copied.

Provides:
- `results/people-table.ts`
  - `interface PersonKey { kind: 'email' | 'phone'; value: string }`, `interface RecordRef { typeId; recordId }`, `interface Addresses { emails; phones }`
  - `addressesOf(typeId: string, values: Values, binding: ResultBinding, lead: LeadShape): Addresses` (as stored; none for a type that is not bound)
  - `personKeys(addresses: Addresses): PersonKey[]`, `keyText(key: PersonKey): string` (plain text, for memory only), `keyHash(tenantId: string, key: PersonKey): string`
  - `putPerson(tx, { typeId, recordId, keys, seenAt }): Promise<void>`, `dropPerson(tx, { typeId, recordId }): Promise<void>`
  - `putDenied(tx, { keys, originId, saidAt }): Promise<void>`, `liftDenied(tx, originId: string): Promise<void>`
  - `findPeople(tx, hashes): Promise<RecordRef[]>` (at most `PEOPLE_HITS_MAX + 1`), `findDenied(tx, hashes): Promise<string[]>` (origin ids, the first that said it first)
  - `interface PersonTables { findPeople(hashes); findDenied(hashes) }`, `personTables(db: TenantDb): PersonTables`, `PEOPLE_HITS_MAX = 1000`
- `results/match.ts`
  - `interface OriginFacts`, `type OriginsOf` as in section 5
  - `type Around`; in `found`: `originLeads: string[]`, `noLeads: string[]` (both oldest first), `others: RecordRef[]`, `personRecord: RecordRef | null` (way `person` only), `personRef: string`, `deniedBy: string | null`, `originCountries: string[]`
  - `personAround({ tenantId, reader, tables, originsOf, binding, lead, sale }): Promise<Around>`; `sale` is `{ id, values }` as the bound role reads it
  - `originFor(origins: readonly OriginFacts[], at: string): OriginFacts | 'no_origin'`
- `results/value.ts`: `amountOf(value: FieldValue | null | undefined): MoneyValue | null`
- `test/advertising/results/support.ts`: `resultsTenant(prefix)` (a tenant on the CRM template with `add`, `change`, `remove`, `note`, `originsOf` and the
  bound role's `store`), `originOf`, `WEBSITE`

For the writers (09c, 13a): the four writing functions take one lock per tenant that lasts to the end of the transaction. Call them **before** rows of
`ads_results` are locked, in every transaction, so that two never wait for each other. `seenAt` is the instant the record was **read**.

Also changed: `packages/server/src/advertising/results/value.ts` and `packages/server/test/advertising/results/value.test.ts`: `amountOf` (see Seams).
Also changed: `packages/server/test/advertising/results/support.ts`: `resultsTenant`, used by both `match.test.ts` and `chain.test.ts`.

Seams:
- **Money, mended in `value.ts`.** A record holds `{ amount, currency }`, `resultValue` reads `{ valueMinor, currency }`. A cast would have sent
  results without a value and without an error. `amountOf` turns one into the other.
- **Phones, not mended in code, for the callers.** `mayLeave` asks for "every phone number of the person". `personAround` returns no number on purpose, so the
  caller has to read them, of everybody in `noLeads`, `others` and `personRecord` (`addressesOf`). With the person's own number alone, a German
  number on a second lead would not protect. `chain.test.ts` does it this way.
- `originFor` answers the words `no_origin` and never null, so it cannot be read as "not known, so allowed". `resultPayload` sends nothing for a refusal of
  `mayLeave`, even when it is forced in.

Deviations:
- `personKeys` takes `{ emails, phones }`, and `addressesOf` says which fields of a record these are. TADCS09c needs the same map.
- The addresses of other persons and sales that were hit are looked up in turn too, not only those of leads: a "no" can stand behind them. They count
  towards the 50. Both can only stop more results.
- `findPeople` stops at 1,000 hits, which is `ambiguous`: such a key is nobody's own.

Lines for docs/DECISIONS.md:
- TADCS09a: the 3 rounds of a match include the first lookup; when the third finds an address or number that was not looked up yet, the answer is `ambiguous`, never a guess.
- TADCS09a: the addresses of other persons and sales that share a key are looked up in turn like those of leads, and they count towards the 50; more than 1,000 hits of one lookup are `ambiguous` too.
- TADCS09a: an older reading of a record that is written last takes no newer key away; a key too many is harmless because every hit is read again.
- TADCS09a: writers of `ads_result_people` and `ads_result_denied` take one advisory lock per tenant, so that no order of records can end in a deadlock.
- TADCS09a: the kept "no" is asked after the origins were read, so that a lead deleted during the search is not missed; of several that say no, a live origin goes before a kept one, the oldest first.
- TADCS09a: a sale of the way `lead` or `self` whose lead cannot be read and that has no address is `no_lead`, not `no_address`.
- TADCS09a: a row of the people table of a type that is no longer bound is passed over; its "no" still stands in `ads_result_denied`.

Skipped: none.

Plan changes needed:
- TADCS09d, "Looks": add "`{ kind: 'ambiguous' }` of `personAround` gives a look with `ambiguous`, never a row: `ads_results` needs `platform` and `origin_at`, and the search
  names no origin. A row that exists already ends as default 13 says." (Q41.1706 says "the row is `skipped`", which holds only in the claim.)
- TADCS09d, "Rows": add "`originFor` can answer an origin of a platform results do not go to (`amazon`), which the check on `ads_results.platform` refuses: no row, a look
  `no_origin`, and no older origin in its place."
- TADCS09d and TADCS12a: add "`phones` of `mayLeave` are those of every record in `noLeads`, `others` and `personRecord` and of the sale, by `addressesOf`; the amount of
  the sale goes through `amountOf`."
- TADCS09c, `people.ts`: add "keys by `personKeys(addressesOf(…))`; `seenAt` is the instant before the record was read; the people tables are written before any row of `ads_results` is locked."
- TADCS13a: add "`dropPerson` is called before rows of `ads_results` are locked."

Verify: exit 0 in 1274 s (1620 test files, 63027 tests)
