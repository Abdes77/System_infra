# TPO9S06b: The check

## Gate

`node autobuild/steps/tpo9-checks.mjs step TPO9S06b` (your test files with their least number of tests, the exact exports, answers the plan fixed, a line in `docs/DECISIONS.md`), then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`.
Run them before you report. The tests of the whole package stay under 20 s; the report says `Package tests: <n> s`. Never a raised timeout, a skip or a retry.
No full `pnpm verify` in this step: TPO9S02 and TPO9S10 run it for the track.

## Outcome

`checkPost(doc, ctx)` names everything that stands against a post, for each channel, at once, and never throws. It runs while a person writes and again just before every sending; what it lets through is posted.

## Read

- `autobuild/steps/TPO9-DEFINITIONS.md`
- `docs/design/part-58.md` lines 113 to 129 (3.2, 3.3), 277 (codes), 324 to 337 (7.4), 358 to 366 (7.7, steps 2 and 3)
- `packages/posts/src/`: `doc.ts`, `rules.ts`, `limits.ts`, and the signatures of `text.ts`, `finders.ts`, `files.ts`, `time.ts`, `kinds.ts`, `check/`

## Owns

`packages/posts/**`; `docs/DECISIONS.md`.

## Do not change

- `autobuild/` but your own report; `packages/posts/test/walk/`, `packages/posts/test/x-weights.json` (three wire tracks build on what they hold); every other package; `docs/design/`, `docs/REQUIREMENTS.md`, `docs/plan/`, `CLAUDE.md`, `tools/verify.mjs`, `vitest.config.ts`, `biome.json`, `tsconfig.base.json`. An edit there is undone and the attempt fails.

## Rules here

- `src` is pure: relative imports with `.ts`, no Node built-in, no `@erp/` package, no clock, chance, network or changing module state; `Date` only in `src/time.ts`. `test/pure.test.ts` and the rule `posts-core` hold it. Erasable TypeScript only (plain `node` runs it). Every test file begins with `// @vitest-environment node`.
- The words `company`, `contact`, `deal` stand in no identifier and no string of `src` (`no-crm-code`); comments may have them.
- A type may only grow by an optional member or a new value, with a line in `docs/DECISIONS.md`; three tracks build on them.
- Your exports go into `src/index.ts` and `test/surface.test.ts`: exactly those named here. New lines of `docs/DECISIONS.md` go at its end, each beginning `- TPO9S06b: `.
- **Nothing here may be imported by `src/stand-in/`, and nothing there by this.** TPO9S08a writes its own judge from the same rule files and the same definitions; if one called the other, KPO3 would prove nothing.

## The codes

`error` unless said otherwise. For an amount above a limit `over` is the number too many. **"Public words"** are the text, the title, the title of the link, the answers to choices of type `text` and `address`, and the alternative texts of a channel's files; a finding there has the place `text`, `title`, `link_title`, `option` with its key, or `media` with the file's id.

| Code | When |
| --- | --- |
| `malformed` | every fault of `readDoc`, with its channel and path. What it left out is not judged further |
| `empty` | neither words (definition 7) nor files on a channel; or no channel at all |
| `not_supported` | a channel missing in `ctx.channels`; a kind whose `notOn` names the network; a title or title of a link where the network has none; a sign of `text.refused` in text or title; an option that is no choice of the rules, or whose `when` does not hold; a wish for a file that is not on the channel |
| `too_long` | text, title, title of the link above the limit, counted by its way; the account's `textMax` goes before the rules'; alternative text above `altMax`; a `warning` above `advised` |
| `too_many_hashtags` | above `text.hashtags` |
| `mention_not_allowed` | more than `text.mentions`; or a mention in public words that is neither in `own.names` nor `byPerson` |
| `media_missing` | `mediaNeeded` without any; a media id that `ctx.media` does not have |
| `media_shape` | every `problem` of `shapesFor(media, rules, wishes)`, with file and `problem`; a video longer than the account's `videoSecondsTo` |
| `link_not_allowed` | `link` set where `rules.link[form]` is `none`; `link` that is no https address; a certain address in the text there is a `warning` |
| `link_missing` | `link` set where `rules.link[form]` is `in_text` and not standing in the text (definition 15) |
| `link_foreign` | `link`, or an address in public words, whose host is not one of `own.hosts` or below it, unless it stands in `byPerson`. A doubtful address in words a person wrote (`by: 'person'` and `ai.text` false) is a `warning` |
| `phone_in_text` | a phone number in public words and `phoneInText` false |
| `contact_not_ours` | a phone number or mail address in public words that is neither ours nor `byPerson` (numbers compared by their last eight digits) |
| `hidden_character` | every hit of `hiddenSigns` in public words |
| `claim_without_fact`, `fact_changed`, `price_differs` | the verdict of `ctx.claims`, on each channel whose public words hold the quote; a claim of the document that `ctx.claims` does not judge is `claim_without_fact`. `confirmed` lifts only the first, and only with `by: 'person'` |
| `unit_not_available` | `kind.about` is unit and `ctx.unit` is null or not available |
| `offer_ended` | an ask of `kind.endsWith`, or any answered ask, whose `endsAt` is not after `ctx.at` |
| `same_text` | the text without its addresses, by `normalText`, equals one of `earlier` less than 24 hours from `ctx.at` either way. Two texts without words only where `rules.once[form]` is `look`: there a search by text could not tell them apart |
| `ai_mark_missing` | a file by AI that is not marked; the line due (`aiLineDue`) and not in the text, or none given |
| `choice_missing` | a required choice whose `when` holds without an answer; an answer not in `of`, above `max`, not a real day (`isDay`), not https, or not allowed by the account; an answer `to` before `from`; a required title, or title of a link that goes into its field, that is missing |
| `ask_without_source` | `by: 'automatic'`: an ask of type money, percent or date that is answered from something else than `record` or `entry`, required or not; a required one that is not answered |

- `by: 'automatic'` never profits from `confirmed` or `byPerson`.
- Hosts are compared as hosts, not as endings of a text: `evil-ours.example`, `ours.example.evil.test`, user info before an @, a dot at the end, capital letters, Punycode and full-width dots are all tested.
- Order: by the document's channels, then place, then code; the same input gives the same list. Work is linear in the length.
- `ctx` is ours and trusted in form; `doc` is not.

`src/check.ts` exports `checkPost`; helpers in `src/check/`. `docs/DECISIONS.md`: `malformed`, `empty`, `link_missing`; public words; an address in an Instagram text only warns; a person's unanswered ask is no error; `same_text` leaves addresses out, because the code in them differs each time, and its rule for posts without words; a `to` before `from` is `choice_missing`.

## Done when

- `test/check.test.ts`: for each of the 23 codes at least one document that has only this fault and its neighbour just inside that has none, with place and `over` compared; for `link_foreign`, `contact_not_ours`, `phone_in_text`, `hidden_character`, `mention_not_allowed` one in an option (`redeem_at`, `terms`) and one in an alternative text; every clause of the table once. A test reads `POST_ISSUE_CODES` and fails when a code has no case.
- By `fast-check`: no exception for any value, the hostile ones of TPO9S06a included; the same answer twice; the input not changed.
- Time for 20,000 and for 200,000 signs, split over channels, of the worst kinds (`@`, `#`, dots, joiners, addresses): at most 40 times.
- A good document for all seven networks at once has no issue; the same with every file by AI and marked.
- `test/pure.test.ts` refuses a planted import between `src/check*` and `src/stand-in/`, both ways.
- The gate's commands exit 0.

## Out of scope

Finding figures and promises in a text (TPO3), limits per day (TPO2), rights.
