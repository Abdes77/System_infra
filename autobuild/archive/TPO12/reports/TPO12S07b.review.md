Five problems in `tools/posts/live-google.mjs` found and fixed (one where a post could stay, four where an answer was not proven), and gaps in its tests closed. The wire needed no change. Nothing was sent to Google; the tool was started once, without an argument and with an empty environment.

## Problems found and changed

1. **SHOULD: a post could stay, and the end of the run did not name it.** A post at a limit is deleted at once, perhaps before Google shows it. Was that delete lost (no answer, 5xx) and not done, the next delete's 404 was taken for "the lost one did it": the post was struck off, asked by its id (404, still not there) and showed later. The exit code was 1 and an earlier line said `could not be deleted`, but the list was not searched and the last lines named no post. Now a lost delete excuses a 404 only for a post that a look or a list had shown; any other is looked for in the list for five minutes, like every post that is gone too early.
2. **SHOULD: `no` for a rejected post without a live control.** `call_state` and `picture_png` said `no` on `REJECTED` unless the plain post was rejected too. A plain post still being examined after its five minutes counted as a good control. Now `no` needs a plain post that was seen live; else `unclear (control_refused)` (it was rejected) or `unclear (control_not_live)`.
3. **SHOULD: `offer_button: no` for an offer that is not live.** `yes` needed `published`, `no` did not. A missing button now says `no` only at a live offer; else `unclear (not_live_yet)` or `unclear (rejected)`.
4. **SHOULD: `edit_state: yes` without a state in the answer to the change.** With no state, or one the wire does not know, the post may have been processing until the look 15 seconds later. Now `unclear (no_state)`.
5. **Small:** the set of rejected kinds was filled for four kinds and read for one; the plain post's state replaces it.

`docs/DECISIONS.md` has one line more (`- TPO12S07b: review: ...`).

**For TPO12S08**, beside the builder's list of changed answers: `call_state` and `picture_png` have `unclear (control_not_live)`, `edit_state` has `unclear (no_state)`, `offer_button: no` needs a live offer.

## Trying to break the tests

One change at a time, the file restored each time; 32 places in the tool, `errors.ts` and `post.ts`.

Noticed (23): the comparison of the member, the look by id at the end, the 2-minute bound, the one more try after `stop`, no halt after `{}`, the control of `code_max`/`terms_max`, any control at all, the direction of the order, three dated entries, only status 200 for the ids, the create's answer alone or the look alone at a limit, the look by id in `--clean`, the place at another account, the post that still stands at the end, the first id left out at the end, the live control; in the wire the check of a missing answer, the length bound, the account in the address of the places, the two lists, the text, the language.

Noticed by no test at first; each has one now, seen red:

| Change | Test |
| --- | --- |
| control of `picture_png` is the offer | `[good run] refused with a 400 beside the plain post: no` (offers are refused in it as well now) |
| no `too_few` for two entries | `[empty object] nor when the pair of two stands the other way round` |
| times of later pages count | `[good run] the times of the second page are not looked at` |
| `REJECTED` in the answer to the change ignored | `[good run] rejected in the answer to the change, live at the look: no` |
| no wait before the second look at the end | `[lost and found] a post that answers a moment longer after the delete at the end` |
| a post deleted at the end still called standing | `[lost and found] refused three times and deleted at the end` |

The fixes 1 to 4 have a test each, red with the builder's code: `[lost and late] a lost delete of a post not seen yet`, `[good run] a rejection beside a plain post that was never seen live`, `[offer button] kept or not while Google examines the post, or rejects it`, `[good run] no known state in the answer to the change`. 103 tests before, 111 now, none loosened.

Three changes still go unnoticed because a second barrier gives the same result: remembering an id at the create, remembering it at the delete (each covers the other), and marking a post whose delete said `{}` as deleted.

## Histories of my own

- 12,000 whole runs by chance (a scratch test, removed): errors thrown, 401, 403, 429, 500 and 503, writes done or not done behind a lost answer, posts that show up to 280 seconds late, `stop` at any request. No exit code 0 with a post standing, no post left that the last lines do not speak of, never three posts at once, no foreign post touched, no false `no`.
- 6,000 before that, also with answers that lie. What remains: a delete answered `{}` that was not done, for a post that neither its id nor the list shows until the run is over, is not seen. No request could show it; the exit code was 1 in each such run, for another reason. A `{}` of that kind can also leave three posts standing at once until the end of the run, where the look by id finds them.
- The wire: 11 broken answers against 10 calls (also with a missing plan, a missing or empty `sent`): always `unclear`, nothing thrown. The hostile answer of the brief: 15 ms.

## Left as it is

- `errorOf` takes a `POST` at a post or at the place for a request of the wire, for `accountOf` has a row for the address, though not for that method. I tried the stricter form; the test `a request with a reader of its own is judged by the answer alone` (`change.test.ts`) asks for this one, the brief speaks of the address alone, and the wire writes no such request.
- `call_state: no` for a post that Google rejected beside a live plain post: `REJECTED` names more than a 400 (Google's page: "content policy violation"), as the brief asks. A profile without a telephone number is not excluded; whoever reads a `no` there should look at the number.
- The sentence about Google's profile page is rightly left out of the head comment: no line of the research page says it. The quotes and numbers there match the page.

## What I ran

- `node autobuild/steps/tpo12-checks.mjs verified TPO12S07`, `step TPO12S06b`, `kpi`, `node tools/db/ensure.mjs`, `... live`: ok. The first `step TPO12S06b` failed on time alone (32 s of 30 s, the machine was busy with the session's verify); run again it was ok.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 (`check` once more after the line in `docs/DECISIONS.md`).
- `pnpm test tools/posts`: 111 passed. `pnpm test packages/posts-wire-google`: 2,152 passed in each run on the unchanged source.
- `node tools/posts/live-google.mjs` without variables: the plan and the seven missing names, exit 0.
- No full `pnpm verify` (common file, section 5: the session runs it).

## What I read

The brief, `TPO12-COMMON.md`, `TPO12S07.md`, its review, the builder's report, the diff, the tool and its test whole; of `docs/research/posting-google.md` the requests, states, limits, errors, rules of use and questions; of `packages/posts-wire-google/src`: `errors`, `account-of`, `post`, `read`, `look`, `change`, `json`, `time`; `normalText` in `packages/posts/src/text.ts`.

No recorded file is part of this step. No protected path, no frozen contract file and no copied file changed. `autobuild/state.json` differs in the working tree; it is the orchestrator's and I did not write it.
