# TADSS10d, review

Review model: Fable

Changed after the full run: packages/server/src/advertising/core/context.ts, packages/server/src/advertising/core/owned.ts, packages/server/src/advertising/core/named-ids.ts, packages/server/test/advertising/context.test.ts, packages/server/test/advertising/owned.test.ts, packages/server/test/advertising/named-ids.test.ts, packages/server/test/advertising/attacks/cases.test.ts, packages/server/test/advertising/attacks/foreign-ids.json, packages/server/test/advertising/attacks/door.json, tools/test/count-baseline.json, docs/DECISIONS.md

Read: the brief, the contract, commit ed7b0d9242, the four new source files whole, the five test files, the door (`MEMBERS`, `named()`, `checkTenant`, `isLinkedinTie`), `wire.ts`, the five wires where they use the currency or take an id, both merges. None of this step's code is in `main`; no fault of `main` was found.

## Problems found, and what was changed

1. **A pause was withheld by the currency of the account. Serious (money), repaired in this step as far as it lies here.**
   `wireContext` is the only maker of a context and refused every request of an account whose currency its platform's wire does not take, a pause and a removal too. Tried on the real wires: all five build `setStatus` `paused` and `removed` whatever the currency of the context is (Microsoft's notes say so in words), so it was this function alone that held the pause back. By the contract a pause is never withheld: section 8 ("what must work at every stage pauses or removes"), section 12 ("pauses … leave as always"; invariant 4, "no pause for money is withheld"; the table of what holds a lowering cap has only the seal that stops a pause), section 13 (`paused` and `removed` are `lowers`, also for an object nobody finds), section 15 (a pause is sent again without a look). Sections 12 to 14 give a currency no place among the reasons that may hold one. Who is hit: a row whose currency a table loses after ads run (a code taken out of `@erp/money` or out of the list of Meta or TikTok, a row written before the check of TADSS11b). Such a row can start nothing, so the amount at risk is what ran before.
   Changed: `stopContext(account, now)` in `core/context.ts`. Where `wireContext` answers `currency_unknown` it gives the same context with the digits `NaN`; `no_account` stays. `wireContext` is unchanged, and so are all its tests. `context.test.ts` proves on each real wire, for `usd`, ` USD`, `XXX`, `SLL`, the empty text and a code that only that wire lacks: the six requests (pause and removal of a campaign, an ad group, an ad) are the very requests of an account in dollars and each passes the door's `onlyReduces`; a budget of an amount every currency can hold throws; a recorded answer with amounts is not read.
   **The other half belongs to TADSS10b** (`core/send.ts`): it asks for `stopContext` only for a `setStatus` with `paused` or `removed`, holds the finished request against `onlyReduces`, and reads the pause back with `wireContext`, so the account is paused and counts as running until it can be read. So that this is not lost, attack case A4-22 (`attacks/door.json`) has `step` TADSS10b; its gate runs `attacks --step TADSS10b`. The brief of TADSS10b says only "the `WireContext` comes from `core/context.ts` alone" and was not touched.

2. **A kind that is none could spell another id. Low (isolation, only with a kind outside the type), repaired.**
   The key of an id is `<kind> <id>`. The id `2` under the kind `campaign 1` had the key of the stored campaign `1 2`, and `sourcesOf` answered `{ ok: true, names: ['2'] }`: the door was told a text that no row holds. A kind like `constructor` threw a `TypeError` instead of an answer. Changed: `sourcesOf` refuses an id whose kind is not one of the nineteen, and `recorded` under such a kind says nothing. Attack case A2-37, run in `owned.test.ts`; it failed on the old code.

3. **`idsOfInput` did not see members that a wire can read. Low, repaired.**
   Only own, counted members with a text as name were walked: a `Map`, an instance of a class with a getter, an inherited member, one that is not counted and one under a symbol passed without a word. Changed: such a part of an input throws `hides members`, naming the member's path. Test "a part whose members cannot all be seen is refused" in `named-ids.test.ts`.

4. **A test compared kinds as parts of a text. Low (honest tests), repaired.**
   In `named-ids.test.ts`, `line.includes(kind)` on a text took `ad` for `ad_group` and `lead` for `lead_form`, so an id known under the wrong one of these would have passed the proof over the recorded requests. It compares whole kinds now; all recorded requests of the five wires still pass, so nothing had been hidden.

## The four points the builder left open

- **`ads_accounts.bindings` does not exist.** Right as built. No migration and no brief of the track writes such a column (searched all briefs and the specs of part 41), and no wire in `main` sends an id of an earlier change as `account_budget`: Google's cap reads the budget in the change that writes it, and Microsoft's wire has no request with an insertion order yet. `recorded` alone is the strict side. Who needs one from an earlier change adds the column and the source.
- **LinkedIn's tie as `ad_group` and `conversion`.** Right. The wire's `tieConversion` takes `{ adGroupId, conversionId }` and writes `urn:li:sponsoredCampaign:<adGroupId>`; "campaign" in the replan's note is LinkedIn's word for our ad group. As `campaign` no tie could find a source.
- **A currency the platform does not list refuses every request.** Problem 1.
- **`call_to_action` proven with a stored `lead`.** Acceptable, and said plainly in the builder's report. The statement has no word of its own for a kind (`kind = any($4)`), the wrapper changes only that word, and tenant and account are compared as for every asset. The case also proves that the table refuses the kind today, so the test turns red when TADT2's 4198 lets it in, and has to be written on a real row then.

## What else was tried

- Another tenant's object, another account's, another form's, a task from an answer, no port, a port that throws: refused (A2-26 to A2-31, read and run). A task is never taken from `recorded` or from a row, and is asked for after its form has passed.
- Swapped ids of the tenant's own: refused by the source and by `unlistedId` (A2-32 to A2-34).
- `idsOfInput`: lists in lists, an object where an id belongs, a number, a missing member, a member three levels down, `__proto__` and `constructor` as operation or kind, a neighbour named `kind`: refused or read as the table says. Every id-named member the five wires read from an input (searched in their sources) has a line.
- Google's `accountCapFor(ids)`: under its own name the input without `ids` throws, so a binding cannot forget them. Under the name of another operation that has a line the two ids are not seen here; the door still reads them in the finished request and wants them among the names, and `sourcesOf` gives them a source only from `recorded`. **For TADSS10b:** a step whose `name` is an operation of the contract must hold that very operation of the wire, else a closure can carry ids past `idsOfInput`.
- Not changed, said for completeness: `recorded` is believed for a closed connected account too, as before this step (TADSS10a); a change is not claimed for a closed account.

## Merge 63efbd1ca7

Read with `--remerge-diff` and counted line by line against both sides and their common ancestor 4117a99956. `autobuild/FABLE_OWED.md`, `autobuild/FINDINGS.md`, `docs/ARCHITECTURE.md`, `docs/DECISIONS.md`: every line of either side is there exactly as often as the two sides give it, nothing lost, nothing doubled, no conflict mark left; in `docs/DECISIONS.md` main's sections come first and the track's section stays last. `tools/test/count-baseline.json`: 3,379 files, each entry is that of the side that changed it and no file was changed by both; the totals fit (148,486 tests = 147,108 + 146,838 - 145,460; 86 skipped). Its head (`taken`, `commit`) is main's and the two lines of `sources` were replaced by one that names both: nothing of the counts is lost.

## Merge dd5ac36680

It brings fdfde3b496, the same patch as d4d0c906cd byte for byte: `packages/ads-wire-google/test/fields.ts` and a new `json-body.test.ts`. The new pattern takes whitespace out between the parts and leaves it inside a text, as the old one did, without spanning a whole text; the body has been parsed before, so no escape stands outside a text. It refuses what the old one refused (a member twice, a number or a text in another form: five cases in the new test) and reads 30 MB. It weakens nothing.

## Other files

- `docs/DECISIONS.md`: four lines `TADSS10d (review)` at the end.
- `tools/test/count-baseline.json`: the entries of the four changed test files, from their own report, in the form `count.mjs --write` gives: 14 tests more, none lost or renamed.
- No frozen contract file was changed. `autobuild/steps/tads-checks.mjs`, `autobuild/steps/phases.mjs` and `autobuild/specs` were not changed. Nothing was copied from elsewhere.

## Checks, on the final code

- `node autobuild/steps/tads-checks.mjs tests` with every test file of `packages/server/test/advertising/` itself and the folder `attacks` (all node projects): 21 files, 584 tests, passed. The five files of the brief are among them: 254 tests (241 before).
- `node autobuild/steps/tads-checks.mjs scope`: exit 0. `attacks --step TADSS10d`: exit 0 (12 cases). `attacks --complete`: exit 0 (195 cases).
- `node autobuild/steps/phases.mjs`, last: typecheck, lint and check exit 0.
- No full `pnpm verify`, as ordered.
