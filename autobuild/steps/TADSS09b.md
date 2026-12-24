# TADSS09b · Finding places, targets and files

- Mark: needs TADK and TADH. Exactly: `PlanPlace`, `PlanTargeting`, `PlanMedia` of `@erp/ads`; `ApplyFacts` (TADSS07b). Read what
  TADSS01 wrote in docs/DECISIONS.md ("TADS: names that differ from the specs") first; the merged code wins over this brief.
- Requirements: Q41.1105. Print them in full: `node autobuild/steps/tads-checks.mjs req Q41.1105`

## Outcome

The words and files of a plan become ids of the platform, once per account, and an unclear place stops the campaign instead of
widening it.

## Read

- autobuild/steps/TADS-contract.md (gate, database, rules of the track: all of it)
- autobuild/steps/TADS-part-a.md, A: `findPlace`, `asset`, `carry`, `ApplyFacts`
- packages/ads/src/model.ts
- packages/server/src/advertising/core/{steps,owned}.ts, binding.ts
- packages/db/migrations/tenant/0305_file_objects.sql; packages/server/src/adapters/object-store.ts (`signDownload`)

## Owns

- packages/server/src/advertising/core/assets.ts, core/facts.ts
- packages/server/test/advertising/assets.test.ts

## Do not change

- What section 3 of the contract file lists; every file of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

- `core/assets.ts`: the reads `findTargets` as steps, the choice of an answer (exactly one that fits every part the plan names,
  compared without case and marks, else `place_unclear`), `targets_not_found`, words left out noted in `noted`, a radius without a
  search, entries used for 90 days (`now`), forgotten when a create names them `notFound`: the row becomes `state` `none` without
  its id (no app role may delete it), and a `none` is always looked for again.
- `core/facts.ts`: `loadFacts(db, change, …): ApplyFacts` from rows of this account only: goal, campaign, group, mirror rows,
  assets, media (a `clean` file of the tenant; at most 6 MiB for bytes; a link for one hour), marker, `requestId` (first 32
  characters of the change key).
- An image goes as bytes only where `mediaBy` says so, in an `uploadImage` request that sets `maxRequestBytes`; everything else
  stays under 262,144 bytes. A file over the limit is `media_too_large`, `failed`, before anything is sent.
- What a wire refuses of a targeting (Google: interest targets on Demand Gen until OP6 of docs/research/advertising-wire-google.md
  is confirmed; a gender) ends as `failed`, `invalid`, with the wire's code shown to staff; nothing is dropped to make it pass. Read
  the `WIRE_NOTES` of each wire in `main`.
- A step only builds; it sends nothing here.
- **Part A** (`autobuild/steps/TADS-part-a.md`, A). `findPlace` of a binding replaces `findTargets` for a place: null asks again in
  1 minute, `{ refused }` ends the change like `refuse(code)`. A step's `asset` becomes a row of `ads_assets` in the transaction
  that stores the step (a function here, called by TADSS10c).
- `loadFacts` also fills `account` (`origin`; `spentMinor` is `accountSpent` of TADSS22a: level `account` only, 0 when no campaign
  ever ran, null when a day is missing; `shareLeftMinor` null here, TADSS16 fills it), `advertiser` (null members until TADM has
  them, never a guess), `joined`, `language`, `phones`, and `conversions`: the rows of `ads_assets` of this account, kind `dataset`,
  whose key begins with `results:`. `carried` is the run's, not a row's. Only for the kinds of change that need them.
- LinkedIn: a managed account has no search for audiences (TADHS16): such a target is left out and noted, like a word without an
  answer.
- From TADSS04: a `ready` asset must have a `platform_id`, a `none` one has none (`ads_assets_platform_id_state`): both change in
  one statement.

**From the finished steps (23 December 2026, chain C):**

- `accountSpent(on, accountId, now)` takes `now` (TADSS22a).

## Done when

- a place list that is not ready, one refused; `conversions` of another account and of another kind of asset are left out; a missing
  day of figures gives null, not 0
- `assets.test.ts`: two Springfields, a city without its region, accents, a country only, a radius, an answer of another country,
  none; 89 and 91 days; `notFound` found again; files of another tenant, infected, too large; an image of 300 KB goes, a body of 300
  KB does not
- attack cases on files and places are run
- `node autobuild/steps/tads-checks.mjs tests packages/server/test/advertising/assets.test.ts` passes, and so do the other commands
  of the plan for this step
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tads-checks.mjs scope`, `attacks
  --step TADSS09b` exit 0; last, **builder only**, `node autobuild/steps/tads-checks.mjs save TADSS09b` (the full `pnpm verify`;
  contract section 1) ends with exit 0 and the report has its line `Verify: exit 0 in <s> s`; the report has the lines `Rule 14:`,
  `Provides:`

## Out of scope

- Sending; places from Microsoft's file (TADB2).

## Review

By an agent that did not see the work, on Opus at high effort. Find an answer list for which a wrong place is taken. A reviewer does
not run the full `pnpm verify` (contract section 1).

**Fable owed.** The reviewer (not the builder) adds this one line at the end of autobuild/FABLE_OWED.md:

```
| TADS | TADSS09b | second look at the choice of places and the files of a tenant (money, isolation) (independent review done on Opus at high) | `git log --oneline --grep '^TADSS09b'` |
```
