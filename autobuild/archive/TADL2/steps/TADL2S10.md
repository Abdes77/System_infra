# TADL2S10 · [after TADM, TADR] The order of requests: making

- **[after TADM, TADR]** Starts only when TADM (with TADS, TADK and TADH) and TADR are in `origin/main` and merged in
  here. **TADL2S05 corrects the names, files and commands below against the merged code first**; read its lines in
  docs/DECISIONS.md ("TADL2: names that differ from the specs").
- Requirements, in full: `node autobuild/steps/tadl2-checks.mjs req Q41.1587 Q41.1593 Q41.1594 Q41.1597 Q41.1519`

## Outcome

Groups, LinkedIn campaigns, creatives and lead forms are made in the order of the spec, always paused or under a draft,
with pictures uploaded and rules tied.

## Read

- autobuild/steps/TADL2-contract.md (all of it: gate, rules, folders, reviews)
- packages/server/test/advertising/platforms/linkedin/cases/order.json, end-days.json;
  packages/server/src/advertising/platforms/linkedin/*.ts
- `advertising/binding.ts`, `core/{steps,facts,assets}.ts`; TADR's `shared/{connect,run}.ts`

## Owns

- packages/server/src/advertising/platforms/linkedin/create.ts, pictures.ts, next-step.ts (the dispatch), index.ts
  (`nextStep` in place of the refusal of S06); packages/server/test/advertising/platforms/linkedin/create.test.ts,
  pictures.test.ts, registration.test.ts (what S06 says of refused creates)

## Do not change

- TADS's and TADR's files
- what contract section 3 lists; under autobuild/ only your report and FINDINGS.md

## Interfaces and what is settled

- The five rows of creates in the table of Q41.1587, keys, `after`, `objectIds` and `raises` as there. One picture, one
  text, one headline: more is `one_text_only`. No Page: `no_page`.
- Pictures: `keep` of `image_start:<n>` stores **only the id**; the address goes through `carry` and
  `facts.carried['image_start:<n>']`. Gone after a kill: `image_start:<n+1>`, at most 5, then `image_failed`. The id of
  `uploadImage` must equal that of `image_start`. `image_ready` has the `waitWhen` of Q41.1594 and an `asset` whose key
  holds the Page's id; a known picture skips the three steps.
- `startDay` from `end-days.ts` (S06a), with the entry `start_day` when TADS wrote it. An end before it: `end_day_over`.
- `tie:<rule id>` per rule of `facts.conversions`, last, with `fineWhen` `invalid`, `notFound`, `conflict`,
  `permission`, `transient`: **a tie never fails `create_ad_group`**, because TADC ties again before the first result.
  Without the member `facts.conversions`, or when the merged core does not ask `fineWhen` for a `transient` error, no
  such step is made (S05 says which).
- `create_keywords`, `add_negative_keywords`, `set_account_cap`: `not_supported`. `nextStep` is pure and never throws.
  What S11 builds stays refused with `not_supported` until then.
- Ids come from `ctx`, `facts` and `done` of this change only.

From S06a: `endsBefore` does not catch a change that waited until both its recorded start day and its end day have passed (the wire's create then throws). Compare the
end day with today in UTC as well: such a change ends as `end_day_over`, with a case.

**United States only, for a managed row** (chain session, 25 December 2026, board orders 513 and 529; money): until TADS holds a table of rates, a managed campaign
names places in the United States only. A place is taken only when its id is `103644278` (the United States) or LinkedIn's own answer (`findTargets`) for exactly that id gives
a name whose last part, after the last comma, is `United States`. The plan's text or label is never the proof; no answer, another id or another name: refused with
a code of its own, nothing sent. Excluded places are held to nothing. A connected row is not touched. A radius is refused by the wire already; a test keeps that.
Cases: a US city; the country; "Georgia" the state and Georgia the country; a name with "United States" in the middle; a label of the plan that lies; the second of two places abroad.

**Replaces the paragraph "United States only" above, as to who builds it** (chain session, 25 December 2026; TADR's plan): TADR's shared ground holds the rule once, around every
binding's `nextStep` (refusal `place_not_allowed`). This step supplies only `isUsPlace({ id, label })` for LinkedIn, by the rule above, where `label` is LinkedIn's own **stored**
answer for that id and never the plan's text; it builds no check of its own. The cases stay, as proof through TADR's wrapper. The names are TADR's once it is in `main`.

TADS's plan (15614b35d): `fineWhen` with class `transient` is accepted only with `whenFine` (an alarm for staff), on a step with `after: 'repeat'` that sets no status, budget, end
day or cap. So the `tie:` step carries `whenFine`; a pause never has `fineWhen`.

## Done when

- `casesFor('TADL2S10')` pass with the real wire, speaker and simulated platform
- the address of an upload is in no row, log line, audit row or error of a whole run (searched for its secret)
- 2,000 generated states of `done`: the same state gives the same step, and no create holds a raising step
- a tie answered 5xx, 401 and 404: the change ends `applied`, or no tie is sent
- a redirect as the answer to an upload: the other host hears nothing
- `objectIds` equal what the speaker heard, and both looks of the door pass, for each request
- `pnpm test packages/server/test/advertising/platforms/linkedin` passes
- the gate's `scope`, `report` (`Rule 14:`, `Provides:`) and the three `--only` phases pass; last, builder only, the
  full `pnpm verify` ends with exit 0 and the report has its line `Verify: exit 0 in <s> s`

## Out of scope

- Starting and changing (S11). Results (S15).

## Review

By an agent that did not see the work, Opus, high. Lose the answer at every step and start again: what is made twice?
Where could the address be written down?
