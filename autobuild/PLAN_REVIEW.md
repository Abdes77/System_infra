# Review of the plan of track TPO11

24 December 2026. Three critics (architecture A1 to A14, step design D1 to D14, cost C1 to C14; all Opus, high) read the plan against `packages/posts` and LinkedIn's pages of version 202611. Each finding was checked in the files or on the page before it was applied. The step ids are those of the reviewed plan where they still exist; S02 is S02a and S02b, S12 is S12a and S12b.

## Findings

| No. | Finding | Applied |
| --- | --- | --- |
| A1 | A failed post can be booked as published | Yes: a 201 is `accepted` for every form, the look by the id settles it; common file, S05, S06, S07, a live question for each form, "201, then `PUBLISH_FAILED`" in S12a. Checked: `wire.ts` offers `accepted`, and no case of the shared contract asks for `published` (`goesOut` takes any good answer, hands its id on and looks) |
| A2 | A 404 to the create call begins a second sending | Yes: `unclear`, `maybe_there`; also for the answer to a comment. A planted fault in S12b |
| A3, D1 | `video.finish` cannot pass the run | Yes, one rule: whole JSON or no body beside the promised 200 is good, half a body or no JSON is `unclear`. Where a good answer has no body, half a body is `{"a":`; for this key alone `{}` is turned round and must be read as good, for the page promises a status and the next question asks for `AVAILABLE`. D1's "only an empty body" was not taken: a harmless `{}` would then end every video. No case is dropped. `STATUS_ONLY` in `keys.ts` names the four keys; the least numbers went up (33 for these, 34 for the others, 8 for a notice). `unreadable_after` of the contract is the same case |
| A4 | Nothing makes LinkedIn send notices | Facts and hand-over only: `## Subscription to notices` in S01a (a check asks for it), the wrong sentence in S09 corrected, lines for TPO1, TPO6 and TPO9 in S09, S10, S13. No subscription is built |
| A5 | Figures can become a false 0 | Yes: `most` 10, null when the list is full, a live question with more than ten ids, the line for TPO7 on 12 months, removed posts and never 0 over a larger number |
| A6 | Wrong `object`; `comments.one` on an address the page does not list | Yes: `object` is `to.post` when it is a share or ugcPost; `one` under an activity is `Confirmed: no` with a question for the live tool; the way back over `list` for TPO6. Besides, seen while checking: the URN in a header "is not a reliable identifier", so the new comment's id comes from the body alone |
| A7 | "Never store" on names; no proof of 24 and 48 hours | Yes: quoted and checked in S01a, under "Pages that differ", handed to TPO6; S09 holds both numbers of the rule file; S10 plants a name and a comment's text |
| A8 | A public answer can be doubled | Yes: a 404 is an empty list only for a post's first page; the line for TPO6 |
| A9 | 409 as `later` breaks the type | Yes: `unclear`, `conflict` for every request |
| A10 | A 401 can mean a missing right | Yes, for a post, by the message of the older page |
| A11 | One closed organisation blocks the others | Yes: `blocked` `not_available` with the number as its name; a 5xx for one id stays `unclear` |
| A12 | One old post spoils every look | Yes: the three states of the older page are named, `ARCHIVED` as not known; an unknown state or id makes a page `unclear` only when it is young or has no time |
| A13 | Title and alternative text in the rule file | Yes: the wrong sentence in S05 corrected; `For TPO9:` with 399 and 4,085. `packages/posts` stays protected: TPO9 changes it, or TPO1 when TPO9 is closed, before posting is switched on |
| A14, D13 | A test cannot resolve an import | Yes: relative paths in S02a and S11, a rule in the common file; the condition for moving the file later goes into `docs/DECISIONS.md` |
| D2 | `docs` counts lines that `main` changed | Yes: the base is the commit the step began at (`state.json`); `main` is merged between two steps only |
| D3, C9 | The contract's faults do not fit the small LinkedIn; missing files in "Read" | Yes: the front counts the wire's calls and keeps the faults; the `sign_in` case of videos is left out by name with a case of our own; the files are listed. Checked in `contract.ts` (`faultBefore`) and `network.ts` (`handle`) |
| D4 | Judges a builder can edit | Yes, as listed |
| D5 | The full verify rests on a sentence | Yes: mode `verified` reads the log (its start is now in it) and compares it with the changed files. A red outside counts only when the log names that file, nothing but tests failed, and the file is not the track's; in S02a tests below `tools/` count as the track's; never in S13. After a review only changes outside our own packages ask for a new run: the gate tests ours anyway |
| D6 | 100 % without trying a missing id | Yes: an empty `needs` fails but for the four keys |
| D7 | The record of the KPI is never checked | Yes, in `docs` |
| D8 | The research page is nobody's | Yes: owned by S03 to S10, `judged` in their gates and in S13 |
| D9 | Row names nobody can know | Yes: all first cells and the six words stand in S01b |
| D10, C3 | `aboutOf` and the table leave decisions open | Yes: 13 kinds of request, their marks, and every status for each of them. New beyond the findings: a 403 to an upload address is `unclear` (no page names it), a 404 to `start` is a missing right, a 404 to `edit` is no proof |
| D11 | S02 and S12 too big | Yes, both split |
| D12 | Conflict with `CLAUDE.md` | Yes: named in the common file and the spec, with the reason; S02a writes it into `docs/DECISIONS.md` |
| D14 | S13 is sent to a text that is not there | Yes |
| C1, C2 | S05, S09 on Opus | Yes: Sonnet, medium. The one decision left in the `little` format, what an address is, is settled in S05: a doubt ends as an escaped sign, never as a hashtag |
| C4 | A false sentence on `part_finish` | Yes: only a part carries no token; start, finish and state answer 401 with `sign_in` |
| C5 | The judge is invented again | Yes: commit c0ec6800d of `claude/final-build-tpo10` as the exemplar (S02a, S02b), with what differs and what its review found; reachable with `git show` after `git fetch origin claude/final-build-tpo10` |
| C6 | Twelve full verifies | Yes: S02a, S10, S13 and the closing. S10 stays beside C6's two, by the coordinator's ruling |
| C7 | The verify starts too early, wrong time | Yes: after every other command of the gate; about 2,600 s |
| C8 | S12 waits for the live tool | Yes: S12a and S11 depend on S10, S12 comes first |
| C10 | Error pages opened five times | Yes: S01a quotes them under `## Error texts`, S01b judges from there; its review still compares with the pages |
| C11 | Reviewers repeat the gate | Yes: once, at the end, only after a change |
| C12, C13 | S07: reason and reading list | Yes. It stays on Opus: it models the caller of design section 6 |
| C14 | No word on Fable | Yes, below and in S10 |

Refused as a whole: none. Taken in another form: D1 (see A3) and the way of C6 (S10 kept).

## Warnings of `validate` that remain

- *`protect` names paths that do not exist now* (S02b to S13). TPO11S02a creates `packages/linkedin-restli` and `test/pure.test.ts`, TPO11S02b the four files of the run; every step that names them comes later.
- *No step of kind "harden".* TPO11S10 does that work (foreign ids, forged requests, hostile answers, with a second attacker as its review), TPO11S12b the reliability; both are `integrate` because they also mend the seams. The package opens no connection and holds no secret.

## Defaults taken by the plan

- **The full verify runs in three steps, not in each**, which departs from `autobuild/COORDINATION.md` section 7 and from a line of `CLAUDE.md`. The basis is this track's spec and TPO9's precedent; the owner was not asked.
- `restli.ts` stays in advertising's package; `packages/linkedin-restli` hands it on.
- `unclear` wherever no page says that nothing was done: a 404, 409 or 422 to a post or an answer.
- No Fable review here: nobody imports the package yet, and `docs/design/part-58.md` section 9 does not name this track. The guard `accountOf` takes effect in TPO1, whose review is on Fable; S10 hands it the list "the token alone is the guard".
- `packages/server/src/posts/wires.ts` belongs to TPO1; S13 enters the wire only if the file exists by then.
- Nothing calls LinkedIn's interface. What no page says is `Confirmed: no`, with its careful behaviour and a question for the live check (12.TPO-8).
