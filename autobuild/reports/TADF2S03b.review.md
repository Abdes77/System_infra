# TADF2S03b: review

`PT` is `packages/server/test/advertising/platforms/meta`.

## Found and repaired

1. **A swapped id in the place of the Page was not found (medium).** The check only asked whether each id of `heard.objectIds` stands anywhere in the
   input or the context. Planted in the wire, these gave no finding at all: `createAd` with `page_id` = the id of the account, `createAd` with `page_id` =
   the id of the ad set, `createAdGroup` with `page_id` = the id of the account or of the campaign. The Page stands in no input, so nothing else
   shows it; the builder's own planted fault used an id (`3002`) that stands nowhere and so was found.
   - `PT/speaker-check.ts`: a new rule, `NAMED_IDS`: a new ad set names its campaign, and with `leads` or `calls` the Page of the context; a new ad
     names its ad set and the Page, exactly and in this order. No rule was taken away.
   - `PT/speaker-changes.test.ts`: a new test, "names an id of ours as the Page, where the Page belongs", with three of these faults.

No frozen contract file was changed by the step or by this review.

## `HEARD_AS`, line by line: does it hide a mistake that costs money?

Judged by reading each line against the wire's source, and by 23 faults planted in the wire and run through `checkSpeaker` (a scratch test, removed again).

- **`setAccountCap`**: no. Found: a cap that forgets what is spent, a cap that is only what is spent, a cap in cents, a cap one smallest unit too high.
  `spend_cap_action`, 0 and a number instead of text are refused. The line for 0 acts only when spent and more together are below Meta's unit.
- **`setBudget`, `setBid`**: no. One unit more is found, in a budget and in a bid. Only the amount that belongs to the strategy is expected, so the other one shows.
  What stays unheard (strategy, target or cap on an ad set) is not in Meta's request; the brief settled it.
- **`createCampaign`**: no. `COST_CAP` in place of the bid cap and a `bid_amount` on the campaign are found.
- **`createAdGroup`**: no. Found: a missing bid, a budget on the ad set as well, a missing start, an end one day off, excluded places or a
  language limit that are gone.
- **`createAd`**: no, after repair 1. Another form, another video, another button with a form are found.
- **`uploadImage`**: costs no money; a picture of the wrong kind shows by its ending.

## Also checked, no change needed

- The three new hearers, `targeting.ts` and `answer.ts` against `docs/research/advertising-wire-meta.md`: addresses, members, the 44 switches, the units of
  the currencies, the repaired last second in Santiago.
- The speaker takes only types from the wire package. The 300 generated inputs compare exactly, with the ids; the planted faults there are real ones.
- `speaker.test.ts`: the one adapted test of S03a asserts as much as before; `OPEN` has 18 names.
- `fixtures.ts`, `cases/**`, `fields.json` and the wire package are untouched.

## Left as it is

- The step has about 1,650 new lines where the common rules name 770. The report says so; splitting it now would gain nothing.
- `lookOf` answers `owner` for every id, so the account of a change (`setBudget` and the like) is not proven by the check. The id itself is.

## Commands, after the repair

- `tadf2-checks.mjs tests` for `speaker.test.ts` and `speaker-changes.test.ts`: 217 passed, ok
- `T`: 9 files, 2727 tests passed
- `tadf2-checks.mjs` `free`, `untouched`, `types`, `scope TADF2S03b`: ok
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each
- The full `pnpm verify` was not run again: the common rules ask it of a reviewer only for changes outside `P`, `PT` and the wire package, and both changed
  files are in `PT`.
