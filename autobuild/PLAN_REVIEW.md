# Review of the plan of track TPO11

24 December 2026. Three critics (architecture A1 to A14, step design D1 to D14, cost C1 to C14; all Opus, high) read the plan against `packages/posts` and LinkedIn's pages of version 202611. Each finding was checked in the files or on the page before it was applied. The step ids are those of the reviewed plan; S02 is S02a and S02b, S12 is S12a and S12b, S04 and the figures of S08 are now S14, the notices of S08 and S09 are S15 ("Replan", below).

## Findings

| No. | Finding | Applied |
| --- | --- | --- |
| A1 | A failed post can be booked as published | Yes: a 201 is `accepted` for every form, the look by the id settles it; common file, S05, S06, S07, a live question for each form, "201, then `PUBLISH_FAILED`" in S12a. Checked: `wire.ts` offers `accepted`, and no case of the shared contract asks for `published` (`goesOut` takes any good answer, hands its id on and looks) |
| A2 | A 404 to the create call begins a second sending | Yes: `unclear`, `maybe_there`; also for the answer to a comment. A planted fault in S12b |
| A3, D1 | `video.finish` cannot pass the run | Yes, one rule: whole JSON or no body beside the promised 200 is good, half a body or no JSON is `unclear`. Where a good answer has no body, half a body is `{"a":`; for this key alone `{}` is turned round and must be read as good, for the page promises a status and the next question asks for `AVAILABLE`. D1's "only an empty body" was not taken: a harmless `{}` would then end every video. No case is dropped. `STATUS_ONLY` in `keys.ts` names the four keys; the least numbers went up (33 for these, 34 for the others, 8 for a notice). `unreadable_after` of the contract is the same case |
| A4 | Nothing makes LinkedIn send notices | Facts and hand-over only: `## Subscription to notices` in S01a (a check asks for it), the wrong sentence in S09 corrected, lines for TPO1, TPO6 and TPO9 in S09, S10, S13. No subscription is built |
| A5 | Figures can become a false 0 | Yes: `most` 10, null when the list is full, a live question with more than ten ids, the line for TPO7 on 12 months, removed posts and never 0 over a larger number |
| A6 | Wrong `object`; `comments.one` on an address the page does not list | Yes: `object` is `to.post` when it is a share or ugcPost; `one` under an activity is `Confirmed: no` with a question for the live tool; the way back over `list` for TPO6. The new comment's id comes from the body alone: the header holds the bare number (the words "not a reliable identifier" are said of an edit; corrected after S01a) |
| A7 | "Never store" on names; no proof of 24 and 48 hours | Yes: quoted and checked in S01a, under "Pages that differ", handed to TPO6; S09 holds both numbers of the rule file; S10 plants a name and a comment's text |
| A8 | A public answer can be doubled | Yes: a 404 is an empty list only for a post's first page; the line for TPO6 |
| A9 | 409 as `later` breaks the type | Yes: `unclear`, `conflict` for every request |
| A10 | A 401 can mean a missing right | Yes, for a post, by the message of the older page |
| A11 | One closed organisation blocks the others | Yes: `blocked` `not_available` with the number as its name; a 5xx for one id stays `unclear` |
| A12 | One old post spoils every look | Yes: the three states of the older page are named, `ARCHIVED` as not known; an unknown state or id makes a page `unclear` only when it is young or has no time |
| A13 | Title and alternative text in the rule file | Yes: the wrong sentence in S05 corrected; `For TPO9:` with 399 and 4,085. `packages/posts` stays protected: done by TPO9S09d (399 and 4,085) |
| A14, D13 | A test cannot resolve an import | Yes: relative paths in S02a and S11, a rule in the common file; the condition for moving the file later goes into `docs/DECISIONS.md` |
| D2 | `docs` counts lines that `main` changed | Yes: the base is the commit the step began at (`state.json`); `main` is merged between two steps only |
| D3, C9 | The contract's faults do not fit the small LinkedIn; missing files in "Read" | Yes: the front counts the wire's calls and keeps the faults; the `sign_in` case of videos is left out by name with a case of our own; the files are listed. Checked in `contract.ts` (`faultBefore`) and `network.ts` (`handle`) |
| D4 | Judges a builder can edit | Yes, as listed |
| D5 | The full verify rests on a sentence | Yes: mode `verified` reads the log (its start is in it), asks for all four phases, exit 0 and the report's line, and compares the start with the changed files. After a review that changed code or tests, also in our own packages, it asks for a second log and for the line in the review's report. The form "red only on …" that stood here first is gone. Since V2 only for TPO11S02a and TPO11S13; the others have `prove` and `closed` |
| D6 | 100 % without trying a missing id | Yes: an empty `needs` fails but for the four keys |
| D7 | The record of the KPI is never checked | Yes, in `docs` |
| D8 | The research page is nobody's | Yes: owned by S03 to S10, `judged` in their gates and in S13 |
| D9 | Row names nobody can know | Yes: all first cells and the six words stand in S01b |
| D10, C3 | `aboutOf` and the table leave decisions open | Yes: 13 kinds of request (14 since T2), their marks, and every status for each of them. New beyond the findings: a 403 to an upload address is `unclear` (no page names it), a 404 to `start` is a missing right, a 404 to `edit` is no proof |
| D11 | S02 and S12 too big | Yes, both split |
| D12 | Conflict with `CLAUDE.md` | Solved by the refusal of C6: there is no departure left to name |
| D14 | S13 is sent to a text that is not there | Yes |
| C1, C2 | S05, S09 on Opus | Yes: Sonnet, medium. The one decision left in the `little` format, what an address is, is settled in S05: a doubt ends as an escaped sign, never as a hashtag |
| C4 | A false sentence on `part_finish` | Yes: only a part carries no token; start, finish and state answer 401 with `sign_in` |
| C5 | The judge is invented again | Yes: commit c0ec6800d of `claude/final-build-tpo10` as the exemplar (S02a, S02b), with what differs and what its review found; reachable with `git show` after `git fetch origin claude/final-build-tpo10` |
| C6 | Twelve full verifies | **Refused.** It was applied first (S02a, S10, S13 and the closing) and taken back at the replan: `CLAUDE.md` and `autobuild/COORDINATION.md` section 7 ask for one full run in every build step, and no track can waive that; TPO9's precedent is no ground. The cost is met by fewer, whole steps instead. **Superseded in part by V2:** still one full verify for every step, but the session runs it, on the final commit |
| C7 | The verify starts too early, wrong time | Yes: after every other command of the gate, in each step; about 2,600 s, measured later at about 70 minutes. Since V2 the builder does so only in S13 |
| C8 | S12 waits for the live tool | Yes: S12a and S11 depend on S10, S12 comes first |
| C10 | Error pages opened five times | Yes: S01a quotes them under `## Error texts`, S01b judges from there; its review still compares with the pages |
| C11 | Reviewers repeat the gate | Yes: once, at the end, only after a change; the full verify only when code or a test was changed, and then by the reviewer. Since V2 the last only in S13 |
| C12, C13 | S07: reason and reading list | Yes. It stays on Opus: it models the caller of design section 6 |
| C14 | No word on Fable | Yes, below and in S10 |
| Z1 (second look, MUST) | `comments.answer` cannot pass the run; its rule on `actor` cannot be built | Yes, S15: the id comes from `commentUrn` alone, `needs` is `body.commentUrn` and `body.actor`; `actor` must be an organisation. Checked: LinkedIn's sample holds `commentUrn`, `id` and `object` together, and `read` in `wire.ts` gets no account |
| Z2 (SHOULD) | `request.ts` must hand on the encoders | Yes, S02a: also the types of `query` and `path`, and a test of each form |
| Z3 (SHOULD) | The rule on addresses for hashtags against `finders.ts` | Yes, S05. Checked with 400,000 made-up texts: the old rule breaks on the three examples and on 7 of the texts, the new one on none, and both sides agree on texts without `.`, `/` and `?` |
| Z4 (SHOULD) | What a comment without answers returns in the small LinkedIn | Yes, S12a: 200 with empty `elements`. Checked in `contract-beside.ts` (`answered`) |
| T1 (track TPO1) | One organisation in several rows, a weak role hides a strong one | Yes, S14: merged by the wire itself over all pages, for `next` is opaque and can carry what was seen. The first plan gave it twice, which `accountsFound` of the shared contract fails ("an account stands there twice"). A test over two pages in both orders |
| T2 (track TPO1) | One account asked for by its id | Yes: `wire.ts` offers `facts` and `readFacts`. S14 builds them on `organizationsLookup`, the 30th key `accounts.facts` (its section is written by S01b), `account_one` in the table of S03. Only LinkedIn's own entry of 404 for this number is `not_found`; missing, unreadable or a 404 to the whole request is `unclear` |
| B1 | `accountOf` shuts out one comment under an `activity` | Yes, S14: a row of its own for one comment, with `share`, `ugcPost` and `activity` as thread. Not a comment as thread, as the finding had it: `commentOf` never gives one, so nobody writes that address |
| B2 | The next page is counted with our 50 | Yes, S14 and S15: `countOf` in `src/read.ts`, added by S14, takes the answer's own `paging.count` from 1 to what was asked. `pageOf` of S02a stays |
| B3 | An empty `uploadToken` is good, the run wants `unclear` | Yes, S06: not in `needs`, a test of its own |
| B4 | The page demands `message.text` of a comment | Yes, on the page, three lines. LinkedIn's page says "required" only of a comment that is sent |
| B5 | `needs` of the two kinds of notices | Yes, S15; an empty `action` counts as missing too, for the run puts one there |
| B6 | A person without a name | Yes, S15: `needs` is `body.results` alone |
| B7 | A living page told as `not_available` | Yes, S14: when an entry of `errors` can be read, written for every status, so that the 403 of `facts` is held by it too; a result beside a `statuses` other than 200 is `unclear` |
| B8 | A 404 to the whole list reads as `gone` | Yes, S14: `readAccounts` reads with `account_one`. The table of S03 stays |
| B9 | A 404 to a comment under an `activity` is told without a caveat | Yes, S15 and the lines for TPO6 in S10, and the same on the page. The class stays: the shared contract asks for `not_found`. An answer to a comment is looked for with `under`, not in the list of the post alone |
| B10 | Does `names.people` carry the version header | Yes, on the page: no, as S02a builds it; the question for the live check asks the same |
| K1 | The front hands on pages of 2 and 3 | Yes, S12a: it collects every entry and cuts LinkedIn's pages itself |
| K2 | The case of all accounts is left out in silence | Yes, S12a: 51 accounts, named by the stage too |
| K3, H2 | The look goes on by a fixed 50 | Yes, one repair in S07 with `countOf` of TPO11S14; tests with a `next` link and without one |
| K4 | Which cases may be left out, and the least number | Yes: two full names; 220 cases, counted with `wireCases(...).length` at 5985e7ba2 for a wire with our members, so at least 218 |
| K5 | A wire or stage with `#private` members | Yes, S07 (the wire) and S12a (stage and wrapper) |
| K6 | The ids of persons and files | Yes, S12a |
| K7 | Three sentences on the shared contract are wrong after the merge | Yes, common file and S03; they hold from the merge of 5985e7ba2 on |
| K8 | `blocked` can carry foreign words | Yes, S14 and S10 |
| K9 | The link of a look is never compared | Yes, S07 and S12b. Where an address in a text ends is taken from `PATH` as well as `PATH_END` of `finders.ts`: "to the next blank" alone would give `a.example/x)(see` |
| K10 | Page two under a comment; bytes that are no notice | Yes, S15 and S12b |
| H1 | Another page's post passes `accountOf` | Yes, S07, S10, S13 and the page, stricter than proposed: any text as `author` that is not our number is `unclear`, a person and a brand too; only a missing one changes nothing, for every sample has it and most ids come from our own 201 |
| H3 | The live tool can leave a post in silence | Yes, S11a |
| H4 | The model of the caller keeps two equal posts not apart | Yes, S07; S12b uses that model and does not write the rule again. The rule asks for `linkCode`, not for "a link": the type allows a link without a code, and then text and link have to be the same |
| H5 | A public post is told as refused after an edit | Yes, S07, S12a (its failed posts have no `publishedAt`), the page with a question by hand. That a post which never stood has no `publishedAt` is not said by a page; if it has one it stays `unclear`, and a person decides |
| H6 | The live tool on a page that is not ours | Yes, S11a and S13: `--yes=<number>` |
| H7 | The limit of 100 calls keeps it from deleting | Yes, S11a; always in two parts, on two days, in place of a choice at the start |
| H8 | A lost edit cannot be settled | Yes, with two changes. Checked: `PARTIAL_UPDATE` changes "only specific portions of an existing entity" and names the post in the address, so a repeat makes no second post; no page calls it idempotent. **But LinkedIn says of a failed post that an edit re-attempts publishing**: so only a post that a look called `published` is changed. And the list does tell the text (`LookPost.text`), so a change can be proven without a repeat |
| H9 | An exception prints an upload address | Yes, S11a |
| H10 | A file that is not in the tree | Yes, common file |
| V1, **replaced by V2** (chain F's chain session, 25 December 2026, for TPO11; handed on by the session that runs this build) | A local full verify takes about 70 minutes: a step may be closed by GitHub's green job `verify` on its commit | It was written into the plan and never installed. From S02b to S11b: mode `closed` in the gate of the next step; S02a and S13 keep the run on this machine. The bar stays, one full green verify and one review for every step with code; it comes after the report and not before it. **That departs from the letter** of `CLAUDE.md` ("Run `pnpm verify` before you report a step") and of `autobuild/COORDINATION.md` section 7 (the builder's line `Verify: exit 0`). No line of the owner and no line in `docs/DECISIONS.md` for it was found on 25 December 2026; the session has it recorded. Two things were added to the order. The job starts only in an open pull request without a conflict with `main`, and on that day this branch had no pull request and conflicts in `docs/DECISIONS.md` and `tools/checks/layout.mjs`: so `closed` also takes the merge of `main` right after the final commit. And `.github` is protected in these steps, because its workflow is now the judge |
| V2 (orders 629, 675 and 684 of 25 December 2026) | 629 allowed GitHub's job for TPO11 and T12H. 675: GitHub's queue is clogged, a branch that is not next in the lane is not pushed with an open pull request. 684: "That ends 629: TPO11 and T12H close steps by the local verify again" | Yes. The session runs one full `pnpm verify` for each step from S02b to S11b and each repair step, on this machine, on the final commit after the review, in a clean worktree: mode `prove`; `closed` reads its log and no longer asks GitHub. S02a and S13 keep the builder's run. The worktree lies in the temporary folder: the globs of vitest, biome, the checks and git do not look into `.tmp/`, but below the repository Node would find a package that a commit forgot in the `node_modules` above it, and a wrong commit could be green. The next step may be built during the run, as 629 had it, and its gate stays shut. **Two things still differ from the rules' letter:** the builder reports before the full run and not after it (`CLAUDE.md`; a step is called closed only when the run is green), and the report has no line `Verify: exit 0` (`autobuild/COORDINATION.md` section 7; the log and `runs.md` have it). 684 names the local verify and not this order of things: that is the session's. `.github` is no longer protected for this reason |
| R1 (reading of the corrections, 25 December 2026) | MUST: the look cut a link in the text at a bracket or a letter outside Latin, before its code, so a post that stands was not found and could be sent twice | Yes, S07: the address is taken from its beginning to the end of the code, whatever stands between; tests with brackets, Cyrillic and Arabic |
| R2 | S11a asks whether S12b is closed and did not depend on it: with S12b blocked its gate never opens | Yes, plan: S11a depends on S12b |
| R3 | S14 is the longest brief and on Sonnet, medium | Yes, plan: Opus, high |

Refused as a whole: C6. Taken in another form: D1 (see A3).

After TPO11S01a the briefs were read against `docs/research/posting-linkedin.md`; the page won: S02a (a blank in a comment's long URN, no version header below `/v2`), S03 (413 and 415 to an upload, a 401 to a look, the reason at 403), S05 (keys of `image.status`, the token of `image.upload`), S06 (which page forbids the token), S07 (`DELETED`, the method header of a delete, the address of a `share`), S14 (inactive organisation in a batch, rights of a content administrator), S15 (header and status of a new comment, words of a comment, key of a person). After the review of TPO11S01a once more: S01b (questions on the answer to a comment, now `Confirmed: no`; the pages that differ on roles, `object` and `author`), S05 (why the post waits for its pictures), S07 (hashtags read back as templates, `author`), S14 (roles for pictures), S15 (`notificationId` tells no change apart).

Z1 to Z4: a second look at the corrected briefs (Opus, high), 25 December 2026. B1 to B10: the coming briefs read against the reviewed research page, the same day; S06, S10, S14, S15 and the page changed, no brief of S02a or S02b. K1 to K10 and H1 to H10: the briefs read against TPO9's stricter contract and for wrong ends, the same day; written for the code after the merge of 5985e7ba2.

## Replan of 25 December 2026

One full verify for each of the steps from S02a on (who runs it: V2), and fewer steps: 15 in place of 16, 13 of them with the full verify.

| Join | Decision |
| --- | --- |
| S08 with S09 | **Taken in a better cut.** Notices, comments and names are one `CommentWire` with one form of ids: S15 (three files, about 400 lines, eight keys). The figures have nothing to do with comments; with them it would be four files and eleven keys. They go to the accounts, the smallest step, as S14 (three files, about 450 lines, six keys): both read what LinkedIn says about an organisation, and `accountOf` has a row for each |
| S03 with S04 | Refused. One wrong cell of the table of errors doubles a public post; a step and a review have it alone. S01b, which stays as it is, judges against `TPO11S03.md` |
| S05 with S06 | Refused. About 600 lines, twelve keys with some forty recorded files, 2,000 hostile texts and the borders of video parts: more than one sitting on Sonnet, and Opus for both costs more than the join saves |
| S12a with S12b | Refused. D11 split it because it was too big, and nothing in it became smaller |
| S11 with S13 | Refused, and S11 itself split in two since K and H (below). A tool that posts and deletes, and the documents and acceptance of the track, are two unrelated verbs with two different reviews; and the acceptance would judge its own builder's code |

**The full verify was to be run by the builder, not in a worktree during the review.** Since V2 this holds for S02a and S13 alone. The reasons were that no command could make sure that such a run was begun, or of which state, and that a reviewer runs tests beside it. Both are met now: `closed` asks for the log of exactly the final commit, and the run begins after the review; what a builder may do beside it stands in section 4 of the common file.

**S11 is S11a and S11b since the findings K and H.** With H3, H6, H7 and H9 it held the guards of a tool that posts in public and 42 questions, more than one sitting on Sonnet. S11a builds what keeps the page clean, with one post of words; S11b the forms and the questions. That makes 16 steps, 14 with a full verify: two run by the builder, twelve by the session. S07 stays whole: it is on Opus, and what was added are rules and tests, no new file; S12a too.

## Warnings of `validate` that remain

- *`protect` names paths that do not exist now* (S02b to S13). TPO11S02a creates `packages/linkedin-restli` and `test/pure.test.ts`, TPO11S02b the four files of the run; every step that names them comes later.
- *No step of kind "harden".* TPO11S10 does that work (foreign ids, forged requests, hostile answers, with a second attacker as its review), TPO11S12b the reliability; both are `integrate` because they also mend the seams. The package opens no connection and holds no secret.

## Defaults taken by the plan

- `restli.ts` stays in advertising's package; `packages/linkedin-restli` hands it on.
- `unclear` wherever no page says that nothing was done: a 404, 409 or 422 to a post or an answer.
- No Fable review here: nobody imports the package yet, and `docs/design/part-58.md` section 9 does not name this track. The guard `accountOf` takes effect in TPO1, whose review is on Fable; S10 hands it the list "the token alone is the guard".
- `packages/server/src/posts/wires.ts` belongs to TPO1; S13 enters the wire only if the file exists by then.
- Nothing calls LinkedIn's interface. What no page says is `Confirmed: no`, with its careful behaviour and a question for the live check (12.TPO-8).

**30 December 2026:** S11a and S11b are one step again, by the chain's rule on small steps; both briefs stay and are built in their order, on Opus at high effort because together they are more than one sitting on Sonnet. One independent review and one closing run cover both. No check of either is dropped: the 22 and 14 tests, the 42 questions and `closed` of the step before stay in the gate.
