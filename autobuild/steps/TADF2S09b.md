# TADF2S09b · [after TADR] The order of requests: European names and bids, and every state

Brief to be corrected from TADF2S05a.

## Outcome

An ad set shown in Europe (of a connected account, and of a managed one once the rule of the United States is lifted) is made only after both names stand in the account and were read back; no bid of unknown meaning leaves; and no state of any change makes a raising request come early.

## Read

- `autobuild/steps/TADF2-common.md`; `docs/DECISIONS.md`, "TADF2: names that differ from the specs"
- `node autobuild/steps/tadf2-checks.mjs req Q41.1508 Q41.1545 Q41.1547 Q41.1549 Q41.1554`
- `packages/server/src/advertising/platforms/meta/{steps,countries,names,raising}.ts`, `live.json`
- `packages/server/test/advertising/platforms/meta/cases/{order.ts,order.json}`, `order.test.ts`

## Owns

- `P/steps.ts`, `P/index.ts`, `P/europe.ts`, `P/bids.ts`
- `PT/order.test.ts`, `PT/europe.test.ts`, `PT/bids.test.ts`, `PT/states.test.ts`

## Do not change

- `PT/cases/**`; `P/cap.ts`, `P/countries.ts`, `P/names.ts`, `P/fresh.ts`, `P/person.ts`, `P/pages.ts`, `P/texts.ts`; the shared rule of the places.

## Settled

- **A managed row outside the United States is refused before any request** by the shared wrapper (order 616), the reads of the names included: it lets our `nextStep` answer and holds the step back, by the places of the plan and by those in the input of `createAdGroup`; the reads of the names are such steps too. Nothing of it is written here. The rules of payor and beneficiary are built in full for both kinds of account: the 25 managed cases with `managedPlaces` `any` are played after `setPlacesRuleForTests('any')`, all others with the rule.
- `dsa_read:1`, `dsa_set` (`raises: false`), `dsa_check`; `dsa_read:<n>` again when the last read is no longer fresh (`isFresh`, 60 seconds). A `dsa_set` whose answer was lost is read back as what it was, not read anew: by the rule S05a found (its point 3). The journal keeps only `{ state }`; the names live in the closures of `keep` and `expect`, built from `facts`.
- The end day of a new ad set comes from `P/end-days.ts` (S09a). With `end_day_unknown` nothing is sent, the reads of the names included; `order.json` has `create_ad_group.end_day_none_there` and `.end_day_one_missing` for it.
- A bid with an amount in `create_campaign`, `create_ad_group` or `set_bid` is refused before anything of the change is sent, so no campaign is left behind without its ad sets. `nextStep` takes the points of `live.json` as an argument with the file as default.
- `bid_no_way_back` needs to know whether the campaign has a cap now. No read of the wire shows it: the last **applied** bid of our journal says it (the campaign's create or a later `set_bid`), read where S05a says. Unknown, or a sign that a person changed the campaign: refused.
- Categories go to the campaign and to **every** ad set, from `facts.campaign`.

## Done when

- **Paper, asked for by the gate word for word.** The full verify is made with the command of `TADF2-common.md`, section 3, and no other: its log is `.tmp/tadf2-verify-TADF2S09b.log` and ends `TADF2-EXIT 0`. Before you hand in, `node autobuild/steps/tadf2-checks.mjs paper TADF2S09b <a copy of the report>` says `ok`. Each of these stands at the start of a line of the report, with an answer or "none": `Verify: exit 0` (alone on its line), `For the screens:`, `Rule 14:`, `Provides:`
- `order.json` runs in full but for the cases of the limit (S10); `OPEN` names only those
- a person changes the names between read and set; the answer to `dsa_set` is lost; a name of 512 and 513 characters; no name stands in any `keep`, error or log line (searched for in all outputs)
- `states.test.ts`: every action kind with 2,000 generated states of `done` (seeded): `assertOrder` never throws, the same state gives the same step, the walk ends, a raising request is the last; `metaInstagram` is never returned; a planted early raise is found
- `T` passes, and `node autobuild/steps/tadf2-checks.mjs tests` with the four test files
- `node autobuild/steps/tadf2-checks.mjs needs`, `untouched`, `types`, `scope TADF2S09b` pass
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; the full `pnpm verify` ended with exit 0

## Out of scope

- The limit and its check before a start (S10).

## Review

By an agent that did not see the work. Get an ad set of a managed account shown outside the United States. Make the binding overwrite a name a person wrote, and make it send a bid with an amount.
