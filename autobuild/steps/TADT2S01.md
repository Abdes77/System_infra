# TADT2S01 · Cases first

- Mark: free. JSON files and their reader in a new folder of our own; the wire, the core and the door are not imported. It touches nothing TADM, TADS,
  TADH or TADR edits. Built beside TADT2S03a. **When the orchestrator's prompt says that a pair runs, you do not run `save`**: you end with every
  other check green and the report without the line `Verify:`, which the orchestrator adds (contract section 3).
- Requirements: Q41.1574 to Q41.1582, Q41.1508 to Q41.1510, Q41.1519. Print them: `node autobuild/steps/tadt2-checks.mjs req Q41.1574 Q41.1575
  Q41.1576 Q41.1577 Q41.1578 Q41.1579 Q41.1580 Q41.1581 Q41.1582 Q41.1508 Q41.1509 Q41.1510 Q41.1519`; the core's rules of steps, from TADS's spec:
  `node autobuild/steps/tadt2-checks.mjs req TADS:Q41.1104`. Section 5 of the contract wins over them.

## Outcome

What TikTok's binding must do, in which order, and what it must refuse is written down as cases before any of it is built, each with the step that has
to run it. Later builders make these cases pass and may not bend them.

## Read

- `node autobuild/steps/tadt2-checks.mjs part 1 2 4 5 6 7` (the contract file); the requirements above
- what the core gives a binding (the members of `ApplyFacts`, the meaning of `after`): `sed -n '/ApplyFacts. holds/,/^.registerAdsBinding. throws/p'
  autobuild/SPEC.md`; of Q41.1519 the added members and points 1, 4, 8, 9
- `packages/ads-wire-tiktok/src/errors.ts` (`ERROR_CLASSES`) and `packages/ads-wire-tiktok/src/wire.ts` (types only)

## Owns

- `packages/server/test/advertising/platforms/tiktok/order/{create,ad,switch,change}.json`
- `packages/server/test/advertising/platforms/tiktok/attacks/{door,identities,foreign-ids,transfers}.json`
- `packages/server/test/advertising/platforms/tiktok/errors/{classes,media,different,approval,portfolio,leads,unknown-money}.json`
- `packages/server/test/advertising/platforms/tiktok/cases.ts`, `packages/server/test/advertising/platforms/tiktok/cases.test.ts`
- `docs/HUMAN_TODO.md` (one line)

## Do not change

- Everything else; `autobuild/` but for your report and `FINDINGS.md`.

## Interfaces and what is settled

**Step keys the core will name.** `defaultStep` is not in `main`. For the two creates use these keys and put `"provisional": true` on the step;
TADT2S05 corrects them, and nothing else, against the merged code: `find_place:<n>`, `find_target:<n>`, `create` (in `create_campaign` and
`create_ad_group`). Every other key is final (contract section 6).

A file is `{ "requirement", "note", "cases": [ … ] }`. Every case has `id` (`order-01`, `attack-01`, `error-01` and on, unique), `title`,
`requirement`, `step` (who runs it) and:
- **order**: `change` (`{ kind, … }`, our words of section 6 of the contract), `given` (facts in words of `ApplyFacts`: rows, `assets`, `media`,
  `language`), `answers` (by step key: `{ ok: true, keep }` or `{ ok: false, code }` or `lost`), `expect` (the whole list of steps: `key`,
  `operation`, `after`, `raises`, `cost` when not 1, `objects`: which kinds of ids stand in `objectIds`), `end` (`applied`, `failed`, `waiting`,
  `in_flight`) and `code`.
- **attacks**: `origin` (`managed` or `connected`), `row` (`externalId`, `parentExternalId`), `does`, `through` (`sendWire`, `sendDiscovery`,
  `sendManager`, a procedure, or `binding`), `expect`: `{ "answer": <refusal or code>, "sent": 0, "stored": false }`. A case that shows the right way
  beside the wrong ones has `"control": true` and may expect `sent` 1.
- **errors**: `at` (operation), `answer` (TikTok's code or the wire's), `class`, `origin`, `expect`: what the change, the account, the task and the
  alarm do.

Ids in TikTok's form (19 digits), made up; tenants `T1`, `T2`. No real name, account or token.

**`order`, at least 34.** Every row of the table in section 6, and:
- create (TADT2S09): campaign with a missing place and a missing interest; one with nothing missing; ad group; each create lost and found by its
  marker, and lost and not found; `create_keywords`, `add_negative_keywords`, `create_lead_form`, `set_account_cap`: `not_supported`, nothing sent
- ad (TADT2S09): two videos, two covers, no portfolio; everything kept already (only `ad`); a kept portfolio of another goal group or language; no
  video (`video_missing`); no cover (`cover_missing`); goal `leads` without a form (`lead_form_missing`); 40911 at `k` 1, then 2, then 3 (`failed`);
  `running` 60 times, then ready (`applied`, no attempt counted); `failed`; `running` after 2 hours (`not_confirmed`); upload lost; `portfolio` lost
  (sent again); `ad` lost, found by the marker; `ad` lost, not found in one read; not found in two complete reads 15 minutes apart (sent again)
- switch (TADT2S09): start with one and with two ad groups; one of them removed; campaign reads `active`; no budget; a budget above the mirror's; an
  ad group without an end day; with a later one; `getObject` null (each of these ends `failed`, `not_confirmed`, and the core pauses the campaign:
  contract 5.16); the read lost (nothing started, nothing paused: contract 5.18); pause; pause lost twice; remove
- change (TADT2S09): budget up and down, each with `check_budget` first; read back with another amount; **a campaign of ours whose budget raises
  itself** (contract 5.4: base 100.00, mirror 619.18, asked 200.00, which the guard takes for lowering): `check_budget` keeps null,
  `refuse('budget_raises_itself')`, **0 `setBudget` requests**; the same with the strategy missing; end day over three ad groups, the second lost; one
  ad group removed and one added between two runs; bid with two ad groups: one request, the lowest id

**`attacks`, at least 44.**
- door (TADT2S06), managed and connected each: another BC in the body of the ad create (`other_manager`); an ad with **two videos** and the right BC
  in both (`control`); two videos with two different BCs; a JSON member twice in the body; the BC at another place of the body than
  `creative_list[].creative_info`; our BC in the **query** of the ad create; our BC in the body of any other path; the BC right and `identity_id` of
  T2 (`other_object`); no `objects` (`objects_missing`); `call_to_action_id` of T2; a video, a cover, an ad group, a form of T2; the id twice or as a
  number; `bc_id` beside the account; `/identity/get/` with our BC, with `TT_USER` and with `CUSTOMIZED_USER` for a managed row, also when `owned`
  answers true; `/identity/get/` naming **our** BC for a **connected** row, also one whose parent is our BC, through `sendWire` and through
  `sendDiscovery` (sent 0), and a tenant's list with its own BC through both (`control`); `/bc/…`, `/oauth2/…`, `/user/…`, `/advertiser/balance/get/`;
  the right request passes
- identities (TADT2S12): the ten of Q41.1578 point 6, one case each; in a connected account a `BC_AUTH_TT` of **our** BC; `CUSTOMIZED_USER` stored
  nowhere
- foreign-ids (TADT2S14): for each operation the account id swapped in the input, in the built request, in the answer; an answer that lists another
  tenant's objects among ours; T1 and T2 under one manager and under one sign-in; `22~77`-like joins do not apply here (one line that says why)
- transfers (TADT2S13): the account of T2 in the input, in the request, in the answer; `targetOf` null; the last dash of Q41.1582 point 3

**`errors`, at least 48.**
- classes (TADT2S15): one per class of `ERROR_CLASSES`; 40100 and 40016 with 300,000 ms; 40502; `error_list` in a `200`; the refusal thrown as
  `TypeError`
- media (TADT2S09): 40911, a dead link
- different (TADT2S10): the five of Q41.1577 point 6 and the ad that appears 20 minutes late
- approval (TADT2S10): 40118 at each of the seven operations of Q41.1580 point 1; at a read (null: the core's rule); at a pause ten times; the task
  ended
- portfolio (TADT2S07): 29 and 31 days old; another goal group, language, account, tenant; forgotten after `invalid` and after `notFound`; kept after
  a lost answer, 40118 and `rate`
- leads (TADT2S16): each lead once over three regions; a faulty wire that leaves one region out is noticed; the list breaks off and starts anew; a
  form of T2 on the first page and in the middle; `ad_id` of a creative; a result with a bad event beside good ones; 20001; a target of T2
- unknown-money, TADT2S11a: the word `budget_auto_adjust_strategy` vanishes with campaigns of ours at TikTok and Google (raises of both wait, need
  `budget_unknown`, alarm `budget_unreadable`, pauses work, all goes on when it returns); the campaign of contract 5.4 through the whole pipeline
  (nothing sent, the core pauses it); on the ordinary path a campaign of type `SMART_PLUS`, of a new word and of no type is unknown, one of type
  `MANUAL` is known (contract 5.1); a person's campaign with budgets on its ad groups: all known, one unknown, **no ad group at all**, a list of ad
  groups that **broke off**, one older than the campaign's row; the same for a campaign of ours, which stays unknown (contract 5.12); an unknown
  budget alone gives no event `advertising.limit.near`
- unknown-money, TADT2S11b: a promoted post in one of three accounts that ends (all go on after 3 days) and one that lasts a month (campaigns end at
  their end days, no `limit.near`); the difference in a managed account at 59 and at 61 minutes; a **removed campaign of ours missing in both readings
  with a stranger's spending beside it** (contract 5.14: its own spending is taken off for the stop, the stranger's still stops the account, the
  guard's item is not lessened)

`cases.ts` exports the types, `orderCases()`, `attackCases()`, `errorCases()` and `tiktokCase(id)`, which throws for an unknown id. It reads by
`import.meta.url`, checks the form of each file by hand (no new package) and names file and id in every error.

`docs/HUMAN_TODO.md`: after the last line that begins `- TADT-5`, one line: `- **TADT2-5** …` with the text of the owner's early question from the end
of `autobuild/SPEC.md` ("Lines of `docs/HUMAN_TODO.md`", TADT2-5). Nothing else there.

## Done when

- `cases.test.ts`: every file has the right form; ids are unique; each row of the table of section 6 has a case; a raising step stands last in its
  `expect`, except further `end_day:…` steps of one change; an attack case without `control` expects `sent` 0 and `stored` false; five planted broken
  files (a missing `step`, an unknown answer, a raising step in the middle, an id twice, a key of the wrong form
  `^[a-z][a-z0-9_]{0,39}(:[a-z0-9_-]{1,40})?$`) are refused
- each of TADT2S06, 07, 09, 10, 11a, 11b, 12, 13, 14, 15 and 16 has at least one case
- `node autobuild/steps/tadt2-checks.mjs cases --complete`, `free`, `types` and `contract` pass
- `node autobuild/steps/tadt2-checks.mjs tests packages/server/test/advertising/platforms/tiktok/cases.test.ts` passes
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadt2-checks.mjs scope TADT2S01` exit 0; last,
  **builder only, and not while a pair runs**, `node autobuild/steps/tadt2-checks.mjs save TADT2S01` ends with exit 0 and the report has its line
  `Verify: exit 0 in <s> s`; the report has the lines `Rule 14:`, `Provides:`, `Doubts:` (every place where the spec let two answers stand, and the
  one you took: the stricter)

## Out of scope

- Any code that makes a case pass; the shared cases of all platforms (TADR).

## Review

By an agent that did not see the work, on Opus at high effort. Work out ten cases yourself from the spec before reading them, and compare. Look for a
case that would let a raise out, or a foreign id through, if somebody made it pass.
