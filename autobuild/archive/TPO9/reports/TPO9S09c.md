STATUS: DONE

All three claims are faults; each was reproduced before anything was changed and is repaired. Reading Google's page for claim 1 showed one more case of the same fault, an offer with a link or a button; it is repaired too (see Deviations).

## Done when

### Per claim: red first, then green

Before `src` changed, the new tests ran against the old code (`contract`, `check`, `judge` and `walk` test files): `Tests 106 failed | 461 passed (567)`. In `contract.test.ts` most of those failures only said "no case ..." because the cases did not exist yet. So a throwaway script also ran every case of the old contract with each wrong wire; its result is the "Before" column of the table. Now `pnpm exec vitest run packages/posts`: `Test Files 20 passed (20)`, `Tests 3711 passed (3711)`.

**Claim 1.** Google's reference `accounts.locations.localPosts` was reachable (read 2026-12-24, through a tool that quotes the page). `url`: "This field should be left unset for Call CTA." The other action types send people to that address. `callToAction`: "Ignored for topic type OFFER."

- Red: 6 new cases in `check.test.ts`, 5 in `judge.test.ts`, 2 in `walk/beside.test.ts`. The repaired pretended network against the old check, in KPO3: `accepted and refused 4`, all `google_business link_not_taken`, exit 1.
- Green, at the check and at the pretended network:

| Post at Google | Check, and its place | Pretended network |
|---|---|---|
| `call` with a link | `link_not_allowed`, link | `link_not_taken` |
| `learn_more` or `book` without a link | `link_missing`, link | `link_missing` |
| offer with a link | `link_not_allowed`, link | `link_not_taken` |
| offer with a button | `not_supported`, option `button` | `choice_unknown` |
| no button, with or without a link (no offer); `call` without a link | right | right |

- The sample wire throws for such a post instead of leaving something out, and reads an offer's address back, so that it can be found again.

**Claim 2.** Every wrong wire planted (`test/stand-in/contract.test.ts`, 47 tests; each also shows that the right wire passes that case):

| Wrong wire | Before | Case that finds it now |
|---|---|---|
| drops the link in its field (Facebook, LinkedIn, Google) | no case fails | `the link arrives` |
| changes the title of the link (LinkedIn) | not run | `the link arrives` |
| cuts the link out of the text (X; also Facebook picture, YouTube) | no case fails (X) | `the link arrives` |
| drops the picture (Google, X; also Facebook, LinkedIn) | no case fails (Google, X) | `the files arrive` |
| drops one picture of a row, or turns their order round (Facebook, Instagram, LinkedIn, X) | no case fails (order, Instagram) | `the files arrive` |
| sends an offer as a plain post, as an event, or without `redeem_at` (Google) | no case fails (plain post) | `an offer arrives as one` |
| never names a second page of accounts | no case fails | `every account is found, on all pages` |
| the same for a look (Facebook, LinkedIn, Google, X) | no case fails (Facebook) | `a look goes through all pages` |
| the same for comments (Facebook, LinkedIn) | found, as five comments need two pages here | also `comments are listed on all pages`, whatever the page size up to 119 |
| the same for LinkedIn's notices | no case fails | `what happened is noted on all pages` |
| the same for LinkedIn's names | no case fails | `every author is named, on all pages` |
| `error.code` from the body: as it is, only where it has the form of a code, made to have it, its end | no case fails (as it is) | `no code holds a token or a word of the answer`, and `no code beside the sending holds ...` |
| `error.code` from a header, alone or behind a word of ours | not run | the same two |
| a token that has the form of a code; the stage's own token | no case fails | the same two |
| only at a call before the sending, only at the look, in the look's `refused` code, or only at granted, figures or a comment's answer | not run | the same two |
| a code without the form of one (`Too many`) | not run | any case that meets it, such as `rate at the sending` |

**Claim 3.** Red: every sample in `walk.test.ts` believed a 401, 404 and 429 without a body and with a page. Green: `plainError` answers `unclear`. A wire that goes by the status alone failed no case before; `a 401, 404 or 429 that cannot be read` and `a 401, 404 or 429 beside the sending that cannot be read` find it now, planted for the three statuses, an empty body and a page, at five readers.

### The pretended wires of all networks pass all cases

`sending.test.ts` runs all cases for the seven networks, at once and slowly: green. To get there the pretended wire had to be repaired: it handed on any word of an answer that had the form of a code. It now knows its codes one by one (`src/stand-in/refusals.ts`).

### Commands

| Command | Result |
|---|---|
| `node autobuild/steps/tpo9-checks.mjs step TPO9S08b` | exit 0, `ok` |
| `node autobuild/steps/tpo9-checks.mjs plants` | exit 0, `ok` |
| `node tools/kpi/posts.mjs --only KPO3 --gate` | exit 0, `accepted and refused 0, exceptions 0, 19.3 s`, 44 of 44 numbers |
| the same with `--seed 7` | exit 0, `accepted and refused 0, exceptions 0, 20.2 s`, 44 of 44 |
| `pnpm test tools/kpi/test/posts.test.ts` | exit 0, `Tests 97 passed (97)` |
| `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` | exit 0 each |

The first run of `posts.test.ts` failed: a new test of mine judged 1,500 documents and ran past the 5 s limit. It now judges 300 (about 1.5 s) and still sees all six kinds of post; no timeout was changed. `lint` and `typecheck` ran again after that, `check` did not. No full `pnpm verify`, as the brief says.

## Types and contract:

Added, all optional: `WireStage.accounts`; `PostChoice.unless` and `PostChoice.link`. No type lost or changed a member, so a stage written before still compiles.

A wire that was right before can turn red in these cases:

- `the link arrives`, `the files arrive`, `an offer arrives as one`: when the stage's `standing` left out what nobody compared. It has to tell the link and its title, the files with our `mediaId` in order, and at Google the offer's answers under our keys.
- `a look goes through all pages`, `comments are listed on all pages`, `what happened is noted on all pages`: when the stage's network never divides its list. It has to begin a second page after fewer than 120 items (fewer than the posts a day, where there is such a number).
- `every author is named, on all pages`: when the stage does not keep a name for each author.
- `a 401, 404 or 429 ... that cannot be read` (both): when the wire goes by the status alone. It has to answer `unclear`. A network that does so by its own page is a fact of its wire, for `docs/DECISIONS.md`.
- `no code ... holds a token or a word of the answer` (both), and any case that meets a code without the right form: when the wire hands on a word of the network. It has to map known words to codes of its own.
- Without `accounts` on the stage, `every account is found, on all pages` is left out. Each wire track should set it.
- At Google, a plan with `call` and a link, a button without a link, or an offer with a link or button is refused by the pretended network.

Not compared: a post's title, alternative texts, the mark for AI, Google's button, and the choices of other networks. A wire that drops one of these still passes.

## Deviations:

- **Offers (more than claim 1 names).** The reference says that an offer's button is ignored, so its link would be lost silently, which the brief forbids. Google's page `posts-data` shows an example with a button on an offer all the same. The stricter reading is built and noted in the rule file and `docs/DECISIONS.md`; it needs proof with a live account (TPO12).
- **Existing tests changed for that.** In `check.test.ts` the right Google post was an offer with a link; it now has its address in `redeem_at` only. The case "an answer that is none of those" (`button: 'buy'`) moved from an offer to a plain post with a link; its expected issue is the same. In `judge.test.ts` the right neighbour `button: 'book'` got a link. `rules.test.ts` expects the new members and their sources. No case was removed.
- **Outside "Owns".** `src/rules/schema.ts` reads the two new members and asks for their page; one comment in `src/doc.ts` (`link_missing`) names the button.
- **KPO3.** The generator no longer makes such posts as right ones. Two planted faults were added, `google_business:choices.link.needs` and `.bars`; both are found.

Skipped: none. No live check belongs to this step.

Existing code: no search; the contract, the check and the pretended networks are specific to this product.
