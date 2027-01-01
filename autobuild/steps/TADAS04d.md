# TADAS04d · The brief and its places

- Mark: after TADK and TADW (contract file, section 2: `needs` first). TADS, TADM and TADC are not in `main`: nothing here reads,
  stubs or guesses one of them.
- Requirements: `node autobuild/steps/tada-checks.mjs req Q41.1404 Q41.1405 Q41.1406 Q41.1408`

## Outcome

From what the platform knows and may use for an advertisement, without asking anybody, a tenant has an `AdBrief` in which every
value says where it came from, and places that are proven by quotation.

## Read

- autobuild/steps/TADA-contract.md (its section 1 on `save` and `Verify:` does not count here: "Done when" says what does)
- packages/server/src/advertising/planner/{knowledge,facts,persons,proven,quote,trades,place-names,state}.ts (exports and
  comments); packages/ads/src/model.ts (`PlanPlace`, `Goal`, `Category`)
- docs/HOWTO.md, "Read the knowledge base"; packages/server/src/knowledge/{read,readers,may-leave}.ts (exports and comments)
- packages/records/src/store/entities.ts lines 15 to 112; packages/server/src/money/entity-names.ts (`entityName`; the workspace's
  name is `(await platformApi().email_tenant_info(tenantId)).name`); packages/server/src/inbox/ai/settings.ts lines 160 to 170 and
  400 to 425 (`readAiSettings(db)`, `settings.playbook.trade`)
- packages/server/test/advertising/planner/{support.ts,cases/load.ts}, `answersOf` in `free-half.test.ts`;
  packages/server/test/knowledge/support.ts (`seedFacts` with `audience`, `setAiSends`)

## Owns

- packages/server/src/advertising/planner/{brief,places,index}.ts; **packages/server/src/advertising/planner/knowledge.ts**
- packages/server/test/advertising/planner/{brief,places,index,knowledge}.test.ts, and the two accepted lines of `imports.test.ts` that
  name `listItems` and `KnowledgeSource`
- the edge from the server to the kernel, which nothing has yet: `T('ads')` in the list `packages/server` of .dependency-cruiser.cjs,
  `"@erp/ads": "workspace:*"` in packages/server/package.json, and pnpm-lock.yaml by `pnpm install --lockfile-only`, then
  `pnpm install --frozen-lockfile` (never by hand)
- docs/ARCHITECTURE.md: the line of `packages/ads` ("only `server` imports it"), the edge in section 2, and in "Advertising: the
  planner" the paragraphs "How facts are read" and "What waits"

## Do not change

- packages/server/test/advertising/planner/cases/**; the free modules of packages/server/src/advertising/planner/ beyond an
  additive change you name (`knowledge.ts` is the exception above).
- The contract file, section 3, "Never edited": packages/ads, packages/server/src/knowledge/ and tools/checks/knowledge-door-allow.json
  among them.

## Interfaces and what is settled

- **One way to the business (Q41.1404).** The body of `readBusiness` is `readKnowledge(db, advertisingReader, { categories, website: true })`
  from `../../knowledge/index.ts`, with `facts`, `website` and `pages` mapped to our members; its types and its callers stay. The repair
  after the merge of `main` has written it, with a test: look that it is there and is this (else `knowledge-door` is red and you write it),
  prove it through the brief, and change nothing in it but what is said here. What it gives:
  - facts for everyone only. A fact for members only (`audience` `internal`) is never selected, whatever `ai.sends` says;
    `ai.sends` `off`, a value that is none of its three words, `knowledge.core` off or an unknown tenant: nothing at all, no website and
    no pages either;
  - at most 500 facts, which is all a tenant may hold; categories in the order of `KNOWLEDGE_CATEGORIES`, in each first what the
    company gave, then its website, then other public pages; a category it does not know is passed over; no `core`, no `query`;
  - at most 200 pages, https, `read` or `unchanged`, shortest path first, as before; fewer while a crawl runs;
  - `byPerson`: what `readKnowledge` says (`manual`, `answer`, or edited by a person) **or** the origin `import` or `file`, which a person
    of the tenant brought (TADAS04a's rule). A fact of `public`, a page of somebody else, is not, unless a person edited it.
  - `withheld` and `revision` are not handed on, and no text says that something was withheld. The business profile is not asked for.
- `knowledge.ts` also exports `factsMayLeave(db): Promise<boolean>`, `mayLeave(db, advertisingReader)` is not `nothing`: a yes or no
  and no fact, for TADAS08, whose request is made of stored words. One DECISIONS line. `imports.test.ts` keeps its rule that no other
  file of the folder imports `knowledge/`.
- `brief.ts`: `AdBrief` of Q41.1405 word for word, and `gather(db, { values, areas? }): Promise<GatheredBrief>` for the
  planner's run, with `GatheredBrief` `{ brief: AdBrief; facts: Record<string, string[]>; kind: BusinessKind; language: 'en' |
  'es' | 'other' | null; services: { n; title; text; factId }[]; pages: { n; path; url }[]; areaFacts: { n; text; factId }[];
  hash: string }`. `facts` holds the ids behind each value, for staff; `hash` is over what may change a plan, not over ids or
  order. The readers follow the order of the facts they get, so `gather` sorts the facts once, before any reader: those of a
  person first, then by `category`, `title`, `content`, compared by code unit, never by id (review of TADAS00); `proven` is
  `provenIn` with `most` 100.
- **No person in any text** (Q41.1405; rules file, "Persons"): `gather` calls `withoutPersons` on the title and content of every
  `services` and `areaFacts` entry **before** it is cut and stored, and leaves out pages by `isPersonPage`; `what` comes so from
  `whatOf`, offer and proven from `proven.ts`. `names` are the entity's names **and** `brandsIn`, never `brandsIn` alone: it leaves
  out a name of more than 40 characters and a second way to write one (the pattern is `answersOf`);
  **the city of the address is among them for `whatOf` and for services** (else "We cut hair in Ponte Quinta" is lost), not for
  areas, `provenIn`, `offerOf` or `offersIn`, which get the same `names` without it. For services and areas `known` is
  `smallWordsOf` over the title and content of all facts, made once. An entry with nothing left goes; `services_missing`
  only when no service is left, `place_missing` only by its own rule. The quotation of an area is judged on the whole fact as
  before. Values of staff are not cut. No rule of its own here: one import.
- **Limits and stable numbers.** A tenant may hold 500 facts of 4,000 characters. Settled: at most 40 `services` of 600
  characters each, 20 `areaFacts` of 1,000, 60 `pages` (shortest paths first), cut at a word end, facts by a person first; what
  was left out is counted for staff. The whole result is under 128 KiB as JSON (a test). It is stored in `work` at `gather` and
  read only from there, so that number 3 of an answer is the same service and page in every later slice, whatever a crawl does
  meanwhile.
- `values` (what staff set) always wins, member by member; then the table of Q41.1405. `advertiserDetails(db)` (Q41.1409) is TADM's
  and not there: no call, no stub, no empty place for it.
- Language unclear (null): `en` when the default entity's country is US, GB, IE, CA, AU or NZ. `other` stays not supported, also
  in the US: an advertisement in English for a French site would mislead (one DECISIONS line).
- **`gatherBrief(db): Promise<AdBrief>`** is for others (part 39; autobuild/steps/TADA-budget.md, point 3): `gather` with the
  values staff set and the areas the last run proved (`last.areas` of `readPlannerState`, judged again by `quoteHolds` against today's
  facts, so an area whose fact is archived or now for members only goes), without a request to a model, without a write, also with
  the planner's key off (the key comes with TADAS08; here no tenant has one). What is missing is an empty text or list, an
  unsupported language `und`.
- `index.ts` exports `gatherBrief`, `readBusiness` and their types `AdBrief`, `BusinessKnowledge`, `BusinessFact`; `index.test.ts`
  holds the list. Files of ours do not import it.
- **A second source fits in without a change of its callers.** `gather` takes its facts from **one** inner function,
  `factsFor(db)`, which today is `readBusiness` alone; a later track (TADQ, Google Business Profile) adds its own behind it, and
  fills phone, website and address only where all before it left them empty. So: an id of a fact is any text; every copy of a
  fact's words that we store (`services`, `areaFacts`, `last.areas`, `claims`) stands beside that fact's id, so that it can be
  found and emptied; `sources` is a union in one place. Nothing of that source is built here.
- `goal`: `leads`, or `sales` for `BusinessKind` `shop`.
- Name and address: the default entity (`defaultEntity(db)` of `@erp/records/entities`), else the workspace's name (see "Read"); `domains`
  are TADS's matter.
- `places.ts`, pure: `placesFrom({ address, country, areaFacts, areas, restricted })`: areas are what the AI answered (Q41.1415,
  member `areas`); each passes only by `quoteHolds` with the **whole** fact, title and uncut content, and its three names as
  they are; rules of Q41.1406 for a city without region, a restricted trade, a bare country, at most 100, equal ones once. No
  answer yet: the address alone. **Then, for the address and each area, `englishPlace`** (TADAS04e): plans hold English names,
  because Microsoft finds a place by nothing else. Null: the place is dropped and noted for staff with the name as it was read,
  never guessed; none left: `place_missing`. The instruction (TADAS08) asks for names as they stand in the quote, never
  translated. A name staff set is translated when we know it, else kept: staff answer for it. Comparing two briefs compares the
  English names.
- A compile-time test proves that `RestrictedTrade` fits `Category` and that the rest of the kernel's types are imported from
  `@erp/ads`, not written again.
- Nothing is read from records; no name, address or message of a person enters (a test plants all three in the CRM and in
  reviews).

## Done when

- **what may leave**: a fact for members only, planted in every category the brief reads and in an area of `last.areas`, stands
  nowhere in what `readBusiness`, `gather` (the whole JSON) and `gatherBrief` give, at `ai.sends` `public` and `all`, and changes no
  `hash`; with `off` no fact, website or page comes out of any of them; the same words in a fact for everyone do come out
- `knowledge.test.ts`: its cases pass, with a new one for `factsMayLeave` at each setting;
  `node tools/checks/knowledge-door.mjs` exits 0
- `brief.test.ts`: every business and hole gives `expected` (language, what, goal, place, customers, offer, brands, restricted)
  and each value its source; 500 facts of 4,000 characters stay under 128 KiB and end in under 1 s; staff's value wins and a
  null gives it back; the same facts in another order give the same `hash`; no request to a model is made
- **no person**: a name, a sentence of a customer, an e-mail address and a telephone number planted in a title and a content of
  each category the brief reads, and a page /team/maria-lopez: none stands anywhere in the JSON of `GatheredBrief` or in the
  row; the own brand "Garcia Plumbing" stands; with the city "Ponte Quinta" the service "We cut hair in
  Ponte Quinta." stands, with the city "Marion" the sentence "Marion Prieto cuts hair." does not; "recommended by Oswaldo
  Prieto" in a fact `brands` gives no brand; a tenant whose every service sentence names a person gets `services_missing`, one
  with a single clean title does not
- `index.test.ts`: the exports; `gatherBrief(db)` for a tenant with nothing, before and after a run with proven areas, with a
  fact changed since, and without any key `advertising.*`
- `places.test.ts`: `where` holds "Florida" where the case reads "FL" (`expected.place` is the name as read); "Atendemos Nueva
  York y Filadelfia." gives New York and Philadelphia, each proven by its Spanish name; a model that answers "New York" for it:
  dropped; a name we do not know: dropped and noted; the `quotes` cases as areas; restricted and bare country; 101 places
- **the gate** (order 1263 of the board: a step runs the tests of the packages it touches and of those that use them; the whole
  `pnpm verify` comes after TADAS02c, the third step): every command of `node autobuild/steps/tada-checks.mjs gate TADAS04d` without
  `--shard` passes in your hands. The eight with `--shard` take 50 to 90 minutes together and are run by the gate; do not run them
  twice, a red one comes back to you. No `save`. The report has `Rule 14:`, `Provides:`, `Size:` and `Whole run:` (with TADAS02c)

## Out of scope

- What is missing (TADAS05). Asking the AI for areas (TADAS08). The profile as a source.

## Review

By an agent that did not see the work, on **Fable at high effort**, because this step decides which internal facts reach a model.
Try to get a fact for members only, or any fact at `off`, into a member of `GatheredBrief`, into `hash`, a log line or an error; a
place into the brief that no fact names; and a private word into any member. Confirm that nothing of the step reads or assumes TADS,
TADM or TADC, and write in the review report, under `Look again when TADS is in main:`, what must be looked at again then, or "none".
