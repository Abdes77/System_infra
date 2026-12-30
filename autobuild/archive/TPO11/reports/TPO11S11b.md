STATUS: DONE

One step, two briefs (TPO11S11a, then TPO11S11b). Nothing was ever sent to LinkedIn; the tool was never run with `--yes`.

Verify: open, the session runs it on the final commit

The closing run of TPO11S12b was still going the whole time, so everything ran with `nice -n 19`, tests with `--maxWorkers=1`. Not run, left to the gate as the brief says: `node tools/db/ensure.mjs` and `node tools/verify.mjs --only check`. `closed TPO11S12b` still exits 1 ("the full verify is still going"), so the gate must not be started before that run has ended.

## Commands and exit codes (last state of the code)

| Command | Exit |
| --- | --- |
| `node autobuild/steps/tpo11-checks.mjs live` (both test files, `QUESTIONS` against the page) | 0, `tpo11 live : ok` |
| `node autobuild/steps/tpo11-checks.mjs step TPO11S10` | 0, `tpo11 step TPO11S10: ok` |
| `pnpm test tools/posts --maxWorkers=1` | 0, 3 files, 180 tests passed (111 of them those of the Google tool) |
| `pnpm typecheck`, `pnpm lint` | 0, 0 (in the place of `verify.mjs --only typecheck` and `--only lint`) |
| `tools/checks/{layout,pins,licences,imports,no-eval,literal-text,no-crm-code,claude-md}.mjs` | 0 each (in the place of `--only check`) |
| `node tools/posts/live-linkedin.mjs` without variables | 0, prints the plan and the four missing variables |
| `node autobuild/steps/tpo11-checks.mjs closed TPO11S12b` | 1, still going |

`pnpm typecheck` was not checked to cover `tools/`; the tests there run through vitest.

## Part A: TPO11S11a, "Done when"

- `tools/posts/test/live-linkedin.test.ts` has 43 tests (at least 22 asked), and they run against the finished tool with the ways of TPO11S11b in it:
  - whole good run; no `--yes`, bare, another number, no part, missing or unusable variable: nothing sent; page not in the list, blocked, list, names or facts unreadable: exit 2, only GETs.
  - A request naming another organisation is never sent: `look`, `publish`, `prepare`, `edit`, `remove`, `facts`, and the tool's own requests; nor a change or delete of a post that is none of the run.
  - Failure in the middle; delete refused (also of a post no list shows); 204 while the post stands; lost answer found by a look; post that shows only in the second list after the deletes; one that never shows (exit 1, code printed); posts without the run's code left alone; an entry in a state the wire does not read is deleted; Ctrl-C while a publish is under way, with an answer and without one.
  - 429 in the middle; 429 to a delete (three times, 60 seconds apart, then printed); exactly 100 calls and then 429 for ever, both parts, with slow posts and with every answer lost: everything deleted.
  - Planted token, address, name: errors thrown at 17 kinds of request in both parts (message, `cause`, `stack`), refusals with them in the words, errors thrown outside `send`, and in the page's own name.
  - The program's own `send` with a made-up `fetch`: host, redirect, token, bytes cut out of the file.
- `node tools/posts/live-linkedin.mjs` without variables prints the plan and exits 0: run by hand and as a test.

## Part B: TPO11S11b, "Done when"

- `tools/posts/test/live-linkedin-questions.test.ts` has 26 tests (at least 14 asked): a good run of each part, each key of `QUESTIONS` with exactly one line over both, all deleted, at most 100 calls; tables of wrong answers (`no`) and of answers that prove nothing (`unclear`); second post of the same words without a named id, found and deleted; calls that run out; 429 in the middle of part 2; first comment refused, and its answer lost; planted secrets and comment text.
- 43 questions: 21 in part 1, 22 in part 2.
- Calls:

| Part | A good run at the made-up LinkedIn, the end among them | While it makes things, if every way waits as long as it may |
| --- | --- | --- |
| 1 | 62 | 3 + 119. The making stops earlier: it always keeps two deletes for each post and ten calls for the lists, so slow posts leave the last questions `not_tried` |
| 2 | 53 | 3 + 72, with 6 deletes and 10 for the lists 91 |

- Tests tried with planted mistakes: 22 places changed one after the other, each restored. 10 were noticed by no test at first (among them the call limit inside a way, the comparison of `actor`/`author`, a coded entry of another author, the start of the time range); a test was added or sharpened for each, and all 22 are noticed now.

## How it is built

- `live-linkedin.mjs`: arguments, the one way out (`ask`) with its guards, posts, the end, the program. `OWN_REQUESTS` holds the seven requests the wire does not write; the first comment is one of them.
- `live-linkedin-questions.mjs`: `TABLE` (part, calls, judgment by key) and `stepsOf` (the ways, each with the calls and posts it needs at most). Its steps have no other way out than `ask`.
- Where the network would accept a wrong conclusion the judgment is `unclear`. Examples: `last_byte_is_end` for a file of whole parts; `figures_*` `no` only beside ten ids that were taken; `notices_time_range` `yes` only when a later start really leaves the older rows out; `picture_not_available` `yes` only when the picture was at work before and after the post.

Rule 14: nothing generic in this step. Reuse: `tieToStop` of `live-google.mjs`; the small LinkedIn of `packages/posts-wire-linkedin/test/rest` instead of a new made-up one.

Deviations:

- One file beyond "Owns": `tools/posts/test/linkedin-net.ts`, the made-up network of both tests. It adds to the small LinkedIn a new comment on a post and the name of a person.
- The tool imports, besides the wire's `index.ts`, helpers of its `src` by path (`errors`, `ids`, `json`, `little`, `look`, `read`, `request`), as the Google tool does.
- Exit 0 also for a run that ended early (429, no calls left, Ctrl-C) when nothing of it stands on the page: the brief names for 1 only reasons that concern the page. A fault of the tool itself gives 1.
- A readable 422 to a new post counts as a readable refusal in the tool; the wire's `unclear` is unchanged.
- Stricter than the brief: the making also ends when no list ever showed the first post, or when the first delete is refused; nothing runs with `CI` set; an unknown argument is not repeated in the output.
- The end repeats "delete, list at once, 60 seconds, list" at most three times. A post deleted with 204 that still shows after that is named with exit 1.
- The states `ARCHIVED` and the like make the wire's list `unclear`; the tool still finds entries with its code in the raw answer.
- No fault of the wire was found.

Facts missing on the research page (not changed here):

- No section for a new comment on a post. The form used (`actor`, `object` the share or ugcPost, `message.text`, address with the post) is put together from the prose at `comments.answer`; the page's samples send an `urn:li:activity:` as `object`.
- Which posts LinkedIn keeps as `ugcPost` is not said. Part 2 makes a video for `figures_both_lists`; if LinkedIn gives that one a `share` too, the answer is `unclear (no_figures)`.
- The one-minute limit for comments has no number; the tool leaves 61 seconds between two comments.
- `roles_page_count` can only be answered if LinkedIn itself cuts the list of roles; for a sign-in with few pages it will be `unclear (no_such_page)`.

Skipped: the live run (docs/HUMAN_TODO.md, 12.TPO-8)
