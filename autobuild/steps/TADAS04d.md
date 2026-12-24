# TADAS04d · The brief and its places

- Mark: after TADK, TADS and TADW (contract file, section 2: `needs` first).
- Requirements: `node autobuild/steps/tada-checks.mjs req Q41.1405 Q41.1406 Q41.1408`

## Outcome

From what the platform knows, without asking anybody, a tenant has an `AdBrief` in which every value says where it came from,
and places that are proven by quotation.

## Read

- autobuild/steps/TADA-contract.md
- packages/server/src/advertising/planner/{knowledge,facts,persons,proven,quote,trades,place-names}.ts (exports and comments);
  packages/ads/src/model.ts (`PlanPlace`, `Goal`, `Category`)
- packages/records/src/store/entities.ts lines 15 to 120; packages/server/src/custom-domains.ts lines 295 to 330;
  packages/server/src/inbox/ai/settings.ts lines 160 to 170 and 400 to 425 (`readAiSettings(db)`, `settings.playbook.trade`)
- packages/server/test/advertising/planner/cases/load.ts

## Owns

- packages/server/src/advertising/planner/brief.ts, packages/server/src/advertising/planner/places.ts,
  packages/server/src/advertising/planner/index.ts
- packages/server/test/advertising/planner/brief.test.ts, packages/server/test/advertising/planner/places.test.ts,
  packages/server/test/advertising/planner/index.test.ts

## Do not change

- packages/server/test/advertising/planner/cases/**; the free modules of packages/server/src/advertising/planner/ beyond an
  additive change you name.
- The contract file, section 3, "Never edited".

## Interfaces and what is settled

- `brief.ts`: `AdBrief` of Q41.1405 word for word, and `gather(db, { values, areas? }): Promise<GatheredBrief>` for the
  planner's run, with `GatheredBrief` `{ brief: AdBrief; facts: Record<string, string[]>; kind: BusinessKind; language: 'en' |
  'es' | 'other' | null; services: { n; title; text; factId }[]; pages: { n; path; url }[]; areaFacts: { n; text; factId }[];
  hash: string }`. `facts` holds the ids behind each value, for staff; `hash` is over what may change a plan, not over ids or
  order. The readers follow the order of the facts they get, so `gather` sorts the facts once, before any reader: those of a
  person first, then by `category`, `title`, `content`, compared by code unit, never by id (review of TADAS00); `proven` is `provenIn` with `most` 100.
- **No person in any text** (Q41.1405; rules file, "Persons"): `gather` calls `withoutPersons` on the title and content of every
  `services` and `areaFacts` entry **before** it is cut and stored, and leaves out pages by `isPersonPage`; `what` comes so from
  `whatOf`, offer and proven from `proven.ts`. `names` are the entity's names **and** `brandsIn`, never `brandsIn` alone: it leaves out a name
  of more than 40 characters and a second way to write one (review of TADAS00; the pattern is `answersOf` in `free-half.test.ts`);
  **the city of the address is among them for `whatOf` and for services** (else "We cut hair in Ponte Quinta" is lost), not for
  areas, `provenIn`, `offerOf` or `offersIn`, which get the same `names` without it. For services and areas `known` is
  `smallWordsOf` over the title and content of all facts (TADAS04f), made once. An entry with nothing left goes; `services_missing` only when no service is left, `place_missing` only by its own rule.
  The quotation of an area is judged on the whole fact as before. Values of staff are not cut. No rule of its own here: one
  import.
- **Limits and stable numbers.** A tenant may hold 500 facts of 4,000 characters. Settled: at most 40 `services` of 600
  characters each, 20 `areaFacts` of 1,000, 60 `pages` (shortest paths first), cut at a word end, facts by a person first; what
  was left out is counted for staff. The whole result is under 128 KiB as JSON (a test). It is stored in `work` at `gather` and
  read only from there, so that number 3 of an answer is the same service and page in every later slice, whatever a crawl does
  meanwhile.
- `values` (what staff set) always wins, member by member; then `advertiserDetails(db)` when TADM is in `main` (Q41.1409); then
  the table of Q41.1405.
- Language unclear (null): `en` when the default entity's country is US, GB, IE, CA, AU or NZ. `other` stays not supported, also
  in the US: an advertisement in English for a French site would mislead (one DECISIONS line).
- **`gatherBrief(db): Promise<AdBrief>`** is for others (part 39; autobuild/steps/TADA-budget.md, point 3): `gather` with the
  values staff set and the areas the last run proved (`last.areas`, judged again by `quoteHolds` against today's facts), without
  a request to a model, without a write, also with the planner's key off. What is missing is an empty text or list, an
  unsupported language `und`.
- `packages/server/src/advertising/planner/index.ts` exports `gatherBrief`, `readBusiness` and their types `AdBrief`,
  `BusinessKnowledge`, `BusinessFact`; `index.test.ts` holds the list. Files of ours do not import it.
- **A second source fits in without a change of its callers.** `gather` takes its facts from **one** inner function,
  `factsFor(db)`, which today is `readBusiness` alone; a later track (TADQ, Google Business Profile) adds its own behind it, and
  fills phone, website and address only where all before it left them empty. So: an id of a fact is any text; every copy of a
  fact's words that we store (`services`, `areaFacts`, `last.areas`, `claims`) stands beside that fact's id, so that it can be
  found and emptied; `sources` is a union in one place. Nothing of that source is built here.
- `goal`: `leads`, or `sales` for `BusinessKind` `shop`.
- Name and address: the default entity, else `platform.tenants.name` through the way the server already reads it; `domains` are
  TADS's matter.
- `places.ts`, pure: `placesFrom({ address, country, areaFacts, areas, restricted })`: areas are what the AI answered (Q41.1415,
  member `areas`); each passes only by `quoteHolds` with the **whole** fact, title and uncut content, and its three names as
  they are; rules of Q41.1406 for a city without region, a restricted trade, a bare country, at most 100, equal ones once. No
  answer yet: the address alone. **Then, for the address and each area, `englishPlace`** (TADAS04e): plans hold English names,
  because Microsoft finds a place by nothing else. Null: the place is dropped and noted for staff with the name as it was read,
  never guessed; none left: `place_missing`. The instruction (TADAS08) asks for names as they stand in the quote, never
  translated. A name staff set is translated when we know it, else kept: staff answer for it. Comparing two briefs compares the
  English names.
- A compile-time test proves that `RestrictedTrade` fits `Category` and that the rest of the kernel's types are imported, not
  written again.
- Nothing is read from records; no name, address or message of a person enters (a test plants all three in the CRM and in
  reviews).

## Done when

- `brief.test.ts`: every business and hole gives `expected` (language, what, goal, place, customers, offer, brands, restricted)
  and each value its source; 500 facts of 4,000 characters stay under 128 KiB and end in under 1 s (TADAS04f
  makes the readers fast enough; its report has the reading); staff's value wins and a
  null gives it back; the same facts in another order give the same `hash`; no request to a model is made
- **no person**: a name, a sentence of a customer, an e-mail address and a telephone number planted in a title and a content of
  each category the brief reads, and a page /team/maria-lopez: none stands anywhere in the JSON of `GatheredBrief` or in the
  row; the own brand "Garcia Plumbing" stands; with the city "Ponte Quinta" the service "We cut hair in
  Ponte Quinta." stands, with the city "Marion" the sentence "Marion Prieto cuts hair." does not; "recommended by Oswaldo
  Prieto" in a fact `brands` gives no brand; a tenant whose every service sentence names a person gets `services_missing`, one
  with a single clean title does not
- `index.test.ts`: the exports; `gatherBrief(db)` for a tenant with nothing, before and after a run with proven areas, with a
  fact changed since, and with the key off
- `places.test.ts`: `where` holds "Florida" where the case reads "FL" (`expected.place` is the name as read); "Atendemos Nueva
  York y Filadelfia." gives New York and Philadelphia, each proven by its Spanish name; a model that answers "New York" for it:
  dropped; a name we do not know: dropped and noted; the `quotes` cases as areas; restricted and bare country; 101 places
- every command of `node autobuild/steps/tada-checks.mjs gate TADAS04d` passes, last of all your `save TADAS04d` (contract file,
  section 1); the report has `Rule 14:`, `Provides:`, `Size:` and the line `Verify: exit 0 in <s> s`

## Out of scope

- What is missing (TADAS05). Asking the AI for areas (TADAS08).

## Review

By an agent that did not see the work, on Opus at high effort. Try to get a place into the brief that no fact names, and a
private word into any member.
