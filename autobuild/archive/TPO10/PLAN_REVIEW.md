# Review of the plan of track TPO10

24 December 2026. Three critics (cost C1 to C11, architecture A1 to A14, step design D1 to D15; all Opus, high) read the plan of commit 8c046cb5 against `packages/posts` at 8433feab and Meta's pages. Each finding was checked in the files before it was applied. The step ids are those of the reviewed plan where they still exist; S06 and S16 are gone (merged into S05 and S15), S01 is S01a and S01b.

## Findings

| No. | Finding | Applied |
| --- | --- | --- |
| C1, A5, D1 | The last gate can fail on time alone | Yes, the way of the archived plans: the builder of S15 runs the full verify to its end, the gate asks for `^Verify: exit 0`, typecheck, lint and check run beside it. The longer timeout A5 and D1 propose was not taken: no limit is raised. The closing runs the full verify again after the merge of `main` |
| C2 | Repeat until green | Yes: one repeat, then `Verify: red only on <file>, "<test>", passes alone` and a finding for the keeper; not in S15. The form for a test that fails alone too and is not ours stands beside it |
| C3, D10 | Reviewers get opposite orders | Yes: the common file says what it replaces in `RULES.md` and in the prompt |
| C4 | S03, S09 dearer than the table | Yes: Sonnet, medium |
| C5 | Collecting facts on Opus | Yes: S01a (Sonnet, medium) collects, S01b (Opus, high) judges; the mode `page` of the checks fetches a page as text, so raw HTML never enters a context |
| C6 | Merge S05 with S06, S10 with S11 | S05 and S06 merged. S10 and S11 not: the webhook fields moved from S10 to S11 instead, which also answers D13 |
| C7 | Merge S15 and S16 | Yes: one last step of kind `accept`, documents first |
| C8 | S07, S08 on Opus without a reason of the table | Model kept, reason written into `why`: a wrong state publishes twice on a customer's public page, and the spec's outline has it |
| C9 | Meta's pages opened again in every review | Yes: from S02 on a review compares with the research page |
| C10 | S14 reads the source it must not copy | Yes |
| C11 | S12, S16 read too much | Yes: exact files, `grep` commands |
| A1 | 100/33 on a delete books a standing post as removed | Yes: `refused`, `gone_or_no_right` on a `DELETE`, a code of its own instead of `by_hand`, so that TPO2 can say "not there, or no right" |
| A2, D4 | A post with another first number is stranded | Yes: it carries `account`; one rule in the common file, one row in `accountOf`, listed under "the token alone is the guard". Design 7.2 and the walker of `@erp/posts` allow it: they want two accounts refused at a sending, and that stays |
| A3 | An entry without an id is dropped from a look | Yes: the page is `unclear` |
| A4 | A public Reel leads to a second finish | Yes: `unclear` while preparing |
| A6 | `post_id` of a Reel | Yes: recorded; `otherIds` asked of TPO9 and used when it is there; the replaced figures get a line in `docs/DECISIONS.md` |
| A7 | `alt` cut in silence | Yes: a `TypeError` over the number; TPO9 brings `pictures.altMax` 1,000 with S08a and S08b. Besides: a Reel never carries `alt_text`, with a test in S07 |
| A8 | `robots.txt` and `facebookexternalhit` | Yes: S01a, S05, S12, S13, S15 |
| A9 | 506 says the text already stands there | Yes: S03, S12, S14, S15 |
| A10 | A Facebook comment without `from` | Yes: `comment` null, new key `fb.comments.one`, 38 keys. `update` is read as `edited`. No page names the post on a comment, so `one` derives it from the id, marked not confirmed |
| A11 | `is_transient` | Yes |
| A12 | Subcodes 2069030, 2069031, 2069033 | Yes |
| A13 | The departure from `DRAFT` is half recorded | Yes: in Q58.1003 of the spec, S01b, S15 |
| A14 | `keptUntil` of a Reel | Yes: null |
| D2 | Later steps may loosen their judge | Yes: `run.ts`, `run.test.ts`, `keys.ts`, `recorded.test.ts` are protected in all steps after S02 but S12, whose review checks a change; `kpi` asks for the files and for 10 cases a request, 5 a notice |
| D3 | `needs` against several entries | Yes: only `answer.json` is tried so; the bodies are listed per key in S09 |
| D5 | `{{` refused in a customer's text | Yes: refused in path, query and `account` only |
| D6 | Nothing makes S14 wait | Yes: the session pauses the run; first check `test -f`; the pretended network's form and ids are named |
| D7 | The live tool cannot answer a comment that is not there | Yes: the tool writes the first comment itself |
| D8 | The open questions are checked against themselves | Yes: a fixed form in the research page and the mode `live` |
| D9 | The verify recipe reads an old log | Yes: `rm -f` first |
| D11 | `walk` calls `look` early and stops at `unclear` | Yes: stand-ins in S05 and S07, an own driver `test/lost.ts` in S08 |
| D12 | S01 names a file it does not list | Yes: S01b lists it, and the mode `judged` asks for a row of each code |
| D13 | S02, S10 too large for Sonnet | S02 stays one step, on Opus, high, as the spec outlined it; S10 lost the webhook fields to S11. Neither was split |
| D14 | The outline of the spec is stale | Yes: replaced by the plan's steps |
| D15 | Tests under `tools/` need the database | Yes: `node tools/db/ensure.mjs` before them in S13 and S15 |

## Warnings of `validate` that remain

- *No step of kind "harden".* TPO10S12 does that work (foreign ids, forged requests, hostile answers, with a second attacker as its review); its kind is `integrate` because it also mends the seams. The package opens no connection and holds no secret.

## Defaults taken by the plan

- The unseen first step of a Reel is its unfinished upload (A13). `later` and `not_found` only where a page says that nothing was done.
- A builder of each code step runs one full `pnpm verify`; the gates run typecheck, lint and check.
- No Fable review: nothing here is on the list of `autobuild/COORDINATION.md` section 13. No step for a contract record: no frozen file changes.
- `packages/server/src/posts/wires.ts` belongs to TPO1; S15 enters the wires only if it exists by then.

## Second reading, 24 December 2026 (chain F)

Three critics read the briefs S04 to S15 (a, b) and the built code of S01 to S02 as an attacker (h, with the defects D1 to D4); track TPO12 reported one more (t). Each finding was checked in `packages/posts`, `packages/posts-wire-meta` and `docs/research/posting-meta.md` before it was applied. No step was split or renumbered; `plan.json` and the checks did not change (no protected file is needed). S01a, S01b, S02 and S03 are untouched.

| No. | Finding | Where, and what was done |
| --- | --- | --- |
| a1 | A Reel's status without `video_status` was read as good | S05: a row of the table, `publish_status` `error`, `needs` |
| a2 | A refused change of a Reel "reads as by hand" | S08: `refused` with the code of a `POST` |
| a3, b6 | `objectAccount` stood under two files | S04: `account-of.ts`; S07 and S11 read it |
| a4, a5 | `quota_total`, and an entry of `granted` without its members | S04: `unclear`, `needs` |
| a6 | `MANAGE` alone counted for a Page | S04: for Instagram only |
| a7 | One `request.json` for several forms | Common file, section 3; S05, S07 name the form |
| a8 | `walk` shows no headers or bodies, cannot resume, has no time | S05, S07: a wrapper and a small loop of their own |
| a9 | `unseen` was always `not_public` | S08: only when the upload is complete, else `not_yet` |
| a "settled" | `otherIds` and `altMax` 1,000 are there | S05, S07, S08 say so; S14 only holds them |
| b1, b4, b5 | S14: cases that cannot fit, acts the pretended network lacks, seven functions | S14, after reading `contract*.ts`, `sending.ts`, `network.ts`. Added: the network is made without `worksForMs`, or a draft made at the finish is never ready |
| b2 | The live tool's own `send` | S13: placeholders, `uploadHosts`, five cases |
| b3, h8 | Our app without readable fields was read as `[]` | S11: `unclear`, `needs`, tests |
| b7 | A notice without post or time | S09: `comment` null, the notice stays |
| b8 | Instagram's first comment is not on the research page | Added there after opening the page (`POST /<IG_MEDIA_ID>/comments?message=`); S13 names the place |
| h1, h11 | Placeholders in addresses; ids out of `done` | S05, S07 |
| h2 | `deleted_id` of another post | S08; without it `success` is enough (only that "must be there") |
| h3, h4, h7 | An answer about another id, or an id that is not new | S05, S07, S08, S10 |
| h5, h6 | Hiding, answering, changing or removing the account or a post by mistake | S08, S10: `TypeError` |
| h9 | The same change twice in one notice | S09, changed: the **last** of several alike stays. With the first, "hidden, shown, hidden" would end as shown |
| h10, h15 | Own comments; figures of another post, twice, by day | S09, S10; S11 |
| h12, h14 | Tasks as text, contradictions; `DELETE` on `subscribed_apps`, `method` or `batch` in a body | S04 |
| h13, D1, D2 | Cursors: length, control characters, circles | S04 (`pageOf`); S12 for every list, and 100 pages at most for TPO1, TPO2, TPO6; S15 |
| D3, D4 | Numbers that lost digits, long numbers as text; bodies the engine refuses | S04, "Repairs". All four defects were reproduced |
| h, `maxResponseBytes` | 8 MiB of JSON block | S12: no request sets it |
| h, mentions | `@[<page id>]` in a drafted answer | S10: sent as it is; `For TPO6:` the caller shows it first |
| t | 401, 404, 429 with an unreadable body must be `unclear` (`wire.ts` lines 41 to 44) | S03 has 401 and 404 so, and 429 as `later` whatever the body. S04 owns `errors.ts` and repairs 429; S14 tries all three at every call |
| t | The shared cases let a dropped link or picture, or a token in `error.code`, pass | S14: cases of its own; S12: every code out of a written list |

Not taken as proposed:

- D2, "a count in the opaque step": the stated limit was taken, for a count would change the cursor every list is asked with.
- h5, the remark on `accountOf`: the guard stands where the request is built (S10), not a second time in S04.
- h14, the four requests only `accountOf` can stop: S04 demanded all four already; only what was missing was added.
- h13 at each list: `pageOf` is the one place; S12 tries it at every reader.
- Nothing was found wrong outright.

`validate`: no error; one warning, "no step of kind harden", answered above.

### Meta's pages read again, 24 December 2026

`docs/research/posting-meta.md` is corrected in place, nine pages more; each fact below was opened at Meta's own page. What only Meta's SDK shows is marked "SDK only" and stays a question.

- **Signature**: settled, one header for all objects; the question `fb_notice_signature` is gone. No brief had to change.
- **Tasks for a post**: `CREATE_CONTENT` alone, as each request's own page says; the guide's three tasks would shut out editors. S04 says so, and that comments want `MODERATE`, figures `ANALYZE`.
- **Entry of `subscribed_apps`**: the app's id. An entry with the Page's id is `unclear`, else the caller would cut off `leadgen` (S11, with a test). `fb_fields_own` stays.
- **`/me/accounts`** without `fields` answers tokens: S04, with a test. **Insight ids** and **mentions**: S11; S05, S10.
- Three questions more (`fb_mention_signs`, `fb_comment_hidden`, `fb_comment_object`), one less: 60, of them 46 for the live tool, 14 by hand (S13, S15). `open.json`, the checks and `plan.json` read none of these numbers.
- `granted_me` stays: its halves stand on two pages, the whole on none.

Third reading, 25 December 2026: subcode 492 (a lost role on one Page, by Meta's error-handling guide) is `refused`, `role_missing` and no dead sign-in: S05 repairs `errors.ts`; three more questions for the live check. `facts` for Facebook placed in S11. S14 follows TPO9S09c (stage `accounts`, pages of lists, `mediaId`, three cases with the ids `p` and `c`), and S08 reads a look by a made-up id without throwing.

## Instagram read against Meta's pages, 25 December 2026 (chain F)

Meta's pages for S07 and S08 were opened again and eight ways to lose a post were walked by hand. Each finding was checked against `wire.ts`, the moves of TPO9S04 and the shared cases. No step, model, check or protected file changed; `plan.json` is as it was.

| Finding | Where, and what was done |
| --- | --- |
| `ready` never aged: a second `media_publish` without asking the state | S07: `ready` is a time, asked again after 60 s, before the limit; tests |
| A public container in `prepare` was only `unknown`; 100/33 there made a second container | S07: code `already_public`, 100/33 and 803 `unclear`, a line for TPO2 |
| Old containers under new pictures | S07: `values.files`, `TypeError`, tests |
| Untested answers of `media_publish`; a container that failed in passing; a lost caption | S07: tests; made anew once, only before the first sending; a line for TPO2 |
| Post public but not in the list yet; a look without a draft | S08: asked again at the later looks; the list instead of a `TypeError` |
| A page that shows `PUBLISHED` for an unfinished upload, and five open questions | Research page; S13 (51 of 68) and S15 (17 by hand) |
| The Facebook Reel of S05 had the same two gaps | S08: a named repair of `src/facebook/reel.ts` with its tests; the file is protected nowhere there |
| Nothing limits what is repeated while preparing | S12: a line `For TPO2:`, a cap of its own |
| A late `edited` put an old text over a new one; `hidden, shown, hidden` ended as shown | S09: `comment` null for `edited`; the place of the last one; tests |
| A comment on an ad was booked on the ad's medium | S09: `original_media_id` first; S10: the notice's post counts |
| Instagram: an answer to an answer was looked for in the wrong place and sent twice | S10, S12, S14: `under` = the parent |
| Instagram: `one` without `user` and `from` counted as a stranger's | S10: `unclear`; in a list "not known"; S14: the small Graph names `from` |
| A post whose first number is not the Page's could be answered as a comment | S10: `TypeError` for `to.post`; for `hide` a line for TPO6 |
| `fields.read` cannot know the Page's id; the guide's sample gave `[]` | S11: `unclear` when an entry has no list of names; S12: a line `For TPO9:` |
| Two writes of the field list at once; no notice of changes at Instagram | S12: five lines `For TPO6:` |
| Dropped: `order` only on the post. `comment/comments` documents it too | Research page; the request stays |
| Whose id `from` holds, where an answer to an answer stands, `@[…]` in an answer | Four questions; S13 (55 of 72); 17 by hand stay |
| Second security reading: headers, values and odd names pass `accountOf` (each proved again) | New step S08b, opus at high, review on fable: a closed table; S10 and S11 add their lists to it |
| A list of plain names would let `fields=feed` through | S08b: exact lists, not a pattern |
| One permission declined and granted; `is_transient` beside a dead sign-in | S08b: both `unclear` |
| `account` is repeated for a foreign object | Meant so; S12: plain lines for TPO1, TPO2, TPO6 |
| Names of accounts with control signs, of any length | S12: a line `For TPO1:` |
| A look could say `draft_gone` or `refused` for a Reel being published | S08: neither while publishing is `in_progress`, or complete without an end; tests |
| All 379 shared cases pass with a look that says `draft_gone` for a post on its way, and with a second post on another account; `pretended.test.ts` reached its least number by them alone | S14: the caller in a file of its own, `caller.test.ts`, at least 60; `standing` over all accounts; two more planted faults |
| "Seen twice" at minutes 1 and 5: a sending that acts after 5.5 minutes stands twice | S14: 5 minutes between the two looks, as design section 6 has it |
| S15 gathered no `For TPO…` line of a review and cut long ones; no command read its table of requirements | S15 and `docs` of the checks |

| Second reading of S05: seven gaps, each proved again on the committed code | New step S07b, opus at high; the Reel repair moves there from S08 |
| Same simulation of 20,000 sendings with lost, late and contradicting answers: 851 with two Reels on the committed code, 0 on a prototype of S07b | S07b: histories as a test |
| A post of words alone, answered 100/33, would be sent again for ever as well | S07b, rule 2 |
| An upload whose answer was lost was repeated without a question; Meta's page has the state for it | S07b asks first; no question for the live check, the counts of S13 and S15 stay |
| 100/33 at a second `media_publish`, after a person sent again: 65 of 20,000 simulated sendings stood twice, 0 when it is `unclear` (whether Meta answers so is on the live list) | S07b, rule 8, at both networks; S14: a history and a planted fault |
| TPO9S11: `fields.read` has the account | S11: its order of rows; S12: the line for TPO9 is gone; S14: `fieldsSaid`, and optional cases must be there |
| A Reel's upload that never completes: the wire cannot count | S07b: a line `For TPO2:` |

| Second reading of S07: seven findings, each proved again on the committed code | S08 stays one step: a named group of four repairs; four lines for TPO2 |
| A refused question after a lost sending ended a public post as `refused`: 944 (Instagram) and 1,313 (Facebook Reel) of 20,000 simulated histories doubled after `renew`, 0 on a prototype | S08, both networks; S14: a history and a planted fault |
| `quota` against five retries in 6 hours: no wait of the wire can span 24 hours | S08: a line for TPO2, `errors.ts` keeps its table |
| 2207042 as the state of a container: waiting never revives it | S08: made anew once, then the limit says `later` |
| An id beside `success: false` was believed by every reader, not only Instagram's | S08: `readAnswer` |
| The lock per Page for the field list is built by TADI | S12, `For TPO6:` |

| Readers of S08 to S15 against the code as built, 25 December 2026 | S08b, S10, S13, S15 and the check script; S09, S11, S12 and S14 fit as they were |
| Three requests name no account and must not; S08b asked it of every one | S08b names them |
| `hide` of a comment with one number was a request the guard always refuses | S10: `TypeError`; the guard stays |
| The live tool's function could not see `--yes` | S13: `args`, and no default for `send` |
| Hiding the account's own comment at Instagram proves nothing | S13: at Facebook alone |
| The check script did not run from the archive | `root` by git; S15 names the test instead |

| Two readers of S08 as built, 25 December 2026: each point run again on the code | New step S08c, opus at high, before S09 to S11, which build on these files |
| A removal answered -2/2207020 was booked as done; a visitor's copy could pass for ours | S08c, rules 1 and 2 (`from{id}`, documented for the feed); S14: two planted faults |
| 400 kB of marks in a caption: 16 s; 1 MiB of small values: 0.6 s | S08c, rules 3 and 4; prototype: 35 ms and 20 ms |
| What counts as found, *send it again*, an old container: 60,000 simulated histories, doubled by a person's press 108, with one more look 60, and none while it cannot be read 15 | S08c: six lines for TPO2; S12, S14, S15 name them |
| `keptUntil` drops nothing: not for pictures at Facebook, which nobody can ask about | S08c: they are uploaded anew |
| S08c, S10 and S11 against the guard of S08b as built: two old tests of the guard would fail on the new lists | S10 and S11 name the tests and what may change; floors for the guard's tests |


| A reader of S12 and S14 against S08c as built, 25 December 2026: each point checked on the code, five faults planted in a copy with a caller that keeps all rules | S14 split: S14 (the small Graph, the shared cases), new S14b (the caller), both opus at high |
| The caller began anew against the lines of S08c | S14b: the rules in short; S15 names the same condition |
| An old `ready` doubled in one history only: a publishing that acts after the look of minute 15 | S14b: that history, for four forms |
| `refused` for a question and `not_found` for a publishing never made a second post, for the caller makes unsure of both | S14b holds what the reader answered; each planted fault names what it falls by |
| `ours` false for a missing `application`, null for a visitor: hidden, for only true is taken | S14: `application` in the small Graph; S14b: the suggestion. Without `from` alone our post is `true` and found |
| A caller that ends all as unsure contradicts nothing (tried with `not_public` for `PUBLISHED`) | S14b: each test names its end |
| No removal met -2/2207020 | S14: told to the small Graph, at both networks |
| The caller of the 2,000 Reel histories keeps old rules | It stays, S12 corrects its comment: less careful, it made two Reels when `not_found` was said for a finish; the caller with all rules did not |
| 300 was reached by the shared cases alone (about 360) | S14: 380; S14b: 80 |
| One fitting post in the list after `EXPIRED` at Instagram: taken by TPO9S04's line, though it can be a copy made by hand | Decided by the session: a suggestion to the person, nothing new is made; line for TPO2 in `docs/DECISIONS.md`, S12, S14b |

| A reader of S11 to S13 against S10 as built, 25 December 2026 | S11 fits; S12 and S13 corrected |
| A foreign container, video or photo in a body, and an id that is in no request, give our own account: S12 allowed neither | S12: three cases by name; the ids in a body join "the token alone is the guard" |
| "Only with everything `needs` names" was false for an empty list and four other good answers | S12: what each value is made of |
| The live tool did not say which post gets the comment, nor what a `TypeError` of a builder does | S13: the post of words, the picture; caught, `not_tried`, all is deleted |

| Second reading of S09 to S11, 25 December 2026: 60,000 simulated histories of comments, 60,000 of fields, 60,000 answers of figures | No fault of the package alone; no comment of our own was answered, nothing but a comment hidden, no 0 made up |
| Removed or hidden before the row, `hidden` null, a comment nobody calls gone, an answer sent twice after a lost reply, a notice without a post, an old read of the fields | Six lines for TPO6 in `docs/DECISIONS.md`; S12 names them |
| Dropped: `hook` keeps the first place of a doubled `added` | An old test asks for the last; the caller's first rule covers it |

| A reader of S13 to S15 against S12 as built, 25 December 2026 | S13, S14, S14b, S15 and the checks |
| The shared cases alone are 380, the floor itself | S14: 425 |
| S15 gathered no `For TPO7:` line; Q58.1008 is departed from too; the wait of a Reel after a sending | S15 and `docs` of the checks |
| S12's rule for a Reel still worked on had no case with a caller; the grep missed three lines for TPO2 | S14b: a case of 90 seconds, a seventh planted fault |
| The live tool would have answered `fb_reel_ready` with no | S13: it asks before the first finish |

| TPO10S15 reported BLOCKED, 25 December 2026: the check `docs` counted a merge of main as deleted lines | The check counts from that merge; TPO10S15a takes over, documents and full run kept |
