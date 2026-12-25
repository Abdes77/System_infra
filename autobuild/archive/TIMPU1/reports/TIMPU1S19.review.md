# TIMPU1S19 · review

Two statements sounded safer than their evidence, and one measured figure had been lowered. All three are repaired in D12 and in the two design files. One duty that the merge of main had dropped is back as 12.TIMP-12. No code, test or check changed. The question, what a yes means, the cost, the default and 12.TIMP-11 stand word for word as before the step.

## Problems found

1. **Medium, repaired: "none of its 38 attacks got through".** That is true only since TIMPU1S17 repaired something itself. I ran forged pictures against `bands.ts` and `canvas.ts` as they stood before that step (`git show b2df2f087^`, in a scratch copy). Five forms (EXIF, Adobe, comment, a second APP2, a byte after the end) passed `checkImage` and were decoded in the caller, through `cutBands`, `wholeImage` and `cropPlace` alike. The report of S17 says so too ("the forged EXIF/Adobe/comment pictures decoded then"), and the step left it out.
   - Now: D12 says that the check had a gap, that several forged pictures were opened, and that none gets through now. The same stands in `docs/design/part-40.md` section 15 and `docs/design/part-40-documents.md` D14.
2. **Medium, repaired: the two cases that outlive a killed server read like rare accidents** ("a loop in one certain place"). The place is any callback that Node calls, other than a timer's, so code that has taken the process over can choose it, and native code as well. `clock.ts` says that such code can get around all of the clock.
   - Now: D12 and `part-40.md` say that a document that took the process over could choose either. D14 adds that it can get around the clocks, not tried as an attack.

3. **Medium, repaired: "up to 588 MB in the reviewer's own runs" was lower than what a reviewer saw.** The builder dropped 631 MB because no report holds it. It was measured. Its source, written down here so that it has one: the hand-back of an earlier review run of TIMPU1S15 (24 December 2026, 11:16 UTC, received by the track session) says word for word: "I measured 473–474 MB idle, 519 MB held 20 ms, 531 and 631 MB held 50 ms". I have the quote from the coordinator and did not see the hand-back itself; `docs/DECISIONS.md` line 10438, older than this step, has 631 MB "as chain D's session reported". The filed `TIMPU1S15.review.md` is of a later run (489 to 588 MB held, 471 to 474 not held).
   - Now: "up to 631 MB in the reviewers' own runs of that kind" in D12, `part-40.md` section 15 and the head of `part-40-documents.md`. 645 MB stays the most seen; 468 to 492 MB with nothing held on purpose covers every report.
4. **Medium, repaired: a duty dropped by the merge of main**, see the next section.

`docs/DECISIONS.md` has three new lines, `TIMPU1S19 (review)`. The builder's line `TIMPU1S19` there still gives 588 MB and "no report holds them"; it is committed and that file only gets new lines, so my second line corrects it by name. The builder's report is not mine to change: its rows D12 24, 27 and 31, `part-40.md` 8, 11 and 15, the correction's row 5, D14 13, its "Changed:" and the first of its "Deviations" show the wording before this review.

## What the merge of main (0a063f300) dropped

Both files are byte for byte those of main's side at the merge (`git diff 0a063f300 dcf8366bc` is empty). Compared: `git diff a72ccf2f3 ccfeb0fc2`, this track's text before it.

| This track had written | Said now | Is the drop right |
| --- | --- | --- |
| `HUMAN_TODO`: 12.TIMP-9 "done 22 December 2026: the owner allowed the one named file" | main's 12.TIMP-9: answered on a description that was too strong, switches nothing on; the `OWNER` line of the answer stands in `docs/DECISIONS.md`, track TIMPU1 | yes: "done" would read as a yes that no longer counts |
| 12.TIMP-9, its text (three options; imports do not wait) and its "Confirm" (an `OWNER:` line; off until then) | 12.TIMP-11 and its "Confirm"; D12: "Importing Excel files ... does not wait"; leaving documents out is the default of D12 | yes, asked anew |
| 12.TIMP-10: a hosted function can start `processRunner` | nowhere as a duty; D14 says that it is untested; 15.2 and 15.6: the server starts no process and never falls back to `host.ts` | yes: nothing hosted is to start it |
| 12.TIMP-10: `/proc` can be read there | 15.4: the memory watch does not exist in the machine, whose size is the limit | yes, same reason |
| 12.TIMP-10: the limits of time and memory end it there; "an endless one is ended at 5 s" | 15.4 names the clocks and says that the runner needs another way to tell `memory` from a crash; **no text said that either is tried on the real host while the server is there** | **no: put back as 12.TIMP-12** |
| 12.TIMP-10: what the process can reach on the network; the list of D14 confirmed or corrected | 15.8: TCP, UDP, DNS and the raw handles reach nothing, no port is open, no key or metadata address inside | yes, 15.8 asks for more |
| 12.TIMP-10: what becomes of an endless one when the function is ended | 15.8: "the machine ends at its time limit when the server is gone" | yes |
| 12.TIMP-10: a document is read on the preview; Claude's work; accounts in `docs/ACCOUNTS.md`; off until then | 15.8 (files go in and out, the time of a page); 12.TIMP-11 "Claude then builds the reader and tries it"; 15.7 names the accounts; off until all of 15.8 has passed | yes |
| `OPEN_QUESTIONS`, head: three open in the table and 27 in the lists, thirty together | main: forty-eight, D12 among them. I counted main's list: 4 + 6 + 7 + 8 + 6 + 4 + 6 + 1 + 6 = 48 | yes, main has newer questions |
| Head: C18 answered on 23 December; C58-1 counted | main says both | yes, nothing lost |
| Head: "D12 was answered on 22 December 2026 with option (a)", with the reference to the `OWNER` line | row D12: "What you answered", and that it counts for nobody as a yes to switching on; the `OWNER` line itself is in `docs/DECISIONS.md` | yes, it would be untrue now |
| Row D12 taken out of the table | main's row, asked anew | yes, the question is open |

12.TIMP-12 is new in `docs/HUMAN_TODO.md` behind 12.TIMP-11; no line of main changed. No branch I can see has used the number. 15.9 of `part-40.md` now names it beside 15.8.

## Every sentence, marked by me

Numbers are those of the builder's tables. "Ran" means seen in a run of mine today; the rest is read in the named report or file.

### D12

| Rows | Mark | Evidence |
| --- | --- | --- |
| 1 to 3, 5, 6, 8, 10, 32, 37, 45 to 51 | not a claim | question, dates, quotations, rules, default; same words as before the step |
| 4 | reasoned | `part-40.md` 15.7; nobody tried a separate user |
| 7, 9, 11 | tried | D14 "Reason"; S14 review, problems 1 and 2 |
| 12, 13 | tried | ran `host.test.ts`, "the runtime refuses none of it": key and `.env` quoted by the compiler, `savePng` over the victim. "Any file" is reasoned from these; our own code played the document |
| 14 | not tried | S17 review: no add-on on the disk deletes |
| 15 | tried | ran `host.test.ts`: process and worker `ERR_ACCESS_DENIED` |
| 16 | not tried | S17 review |
| 17, 18 | tried | ran `host.test.ts`: environment `{}`, same command line for two documents |
| 19 | tried | ran: a loop ended after 5869 ms with its start; `limits.test.ts` and `parent.test.ts` for the whole call. "A program it had started" is reasoned |
| 20 | tried | S15 to S18, 41 of 41; `hostile.test.ts` not run by me |
| 21 | tried | `entry.ts`, `clock.ts`, `host.ts` read |
| 22 | tried, by search only | my own search below; no running server looked at; "in our main program" is true from the merge on |
| 23 | tried | ran: 472 and 473 MB; mark in `host.ts` |
| 24 | tried | 645 and 468 to 492: S15; 631: the hand-back quoted under problem 3; repaired. Scripts not kept, so not run again |
| 25 | tried | S15: no true bound found |
| 26 | tried | ran `process.test.ts`, page limit 1 s, not the shipped 5 s |
| 27 | tried that both stay; reasoned that a document could choose them | ran `host.test.ts`, "two cases STAY"; repaired, problem 2 |
| 28 | tried | ran `host.test.ts`, both directions |
| 29 | reasoned | S15: "That last step was not tried" |
| 30 | tried | ran `host.test.ts`: 32 bytes by datagram and in a DNS question, on the same machine |
| 31 | tried | ran `doors.test.ts` (43 answers, none a hole) and `jpeg.test.ts`; repaired, problem 1 |
| 33 | not tried | S18 review, "Not tried:" |
| 34 | reasoned | `withPicture` in `bands.ts` read |
| 35 | tried; "not ruled out" is reasoned | ran `jpeg.test.ts` |
| 36, 41, 42 | not tried | no report has a hosted run; `part-40.md` 15.8 |
| 38 to 40 | reasoned | follow from the search and from `part-40.md` 15.2 and 15.4 |
| 43, 44 | reasoned | price pages and a calculation; not checked by me |

### 12.TIMP-9 and 12.TIMP-11

- 12.TIMP-9: sentence 1 not a claim; 2 tried (as D12 rows 12, 22 and 28); 3 not a claim.
- 12.TIMP-11: all seven not a claim; no word changed.

### Changed sentences elsewhere

| Where | Tried | Reasoned | Not tried | Not a claim |
| --- | --- | --- | --- | --- |
| `part-40.md`, section 15 | 1 to 12, 14, 15 (repaired), 18 | 13, 16, 17; the new sentence that code could choose either case | | 19 |
| `part-40-documents.md` | 1 (its last part not tried) to 9, 11, 13 (repaired) | 10, 18; the new half-sentence on getting around the clocks | 15, 16, 17 | 12, 14 |
| `docs/THREAT_MODEL.md` | 1 | 2 | | |
| `docs/DECISIONS.md` | the five forged pictures and the 631 MB of my lines | | | the step's line, and what the merge dropped |
| `docs/HUMAN_TODO.md`, 12.TIMP-12 | | | its two limits on the real host | the rest |

## Also checked

- **Nothing uses it:** the builder's `git grep` prints nothing, exit 1. A wider search for `intake-docs` outside the package finds only its rule in `.dependency-cruiser.cjs`, the lockfile, the workspace file and `tools/checks`. `intake.documents` is in no code.
- **Doors and memory:** `Doors: 10 closed (...); 5 open (dgram, dns, listen, TCP handle, unix handle)`; `Memory: limit 512 MB, highest 473 MB (one large buffer)`.
- **Old wording** ("not in `main`", "has not run yet", "probably"): about this process only in dated lines of `docs/DECISIONS.md`.
- No frozen path was touched by the step, and nothing was copied. Frozen contract files changed: none.

## Commands

- `pnpm test` of `doors.test.ts` and `host.test.ts`: 28 passed. After my changes `jpeg`, `process`, `parent` and `limits`: 115 passed.
- `timpu1-checks.mjs guard TIMPU1S19`: `nothing out of bounds`. `report TIMPU1S19`: complete.
- `node tools/verify.mjs --only check`: ok. All three gate commands ran again on the final documents, after problems 3 and 4. The full `pnpm verify` was not run, as the brief says.

## For the chain session

1. **12.TIMP-12** belongs to the trial of `part-40.md`, 15.8. Whoever plans that trial should take it into the list there; I did not change the design of the trial itself.
2. **Not in D12:** a taken-over process also reaches the database's port and socket file (S15: connected, no log-in tried), and follows a link that already lies in a folder it may read. Both stand in D14. The brief did not list them for the owner's row, so I did not add them.
3. `autobuild/CHAIN_D.md`, "The reading process (TIMPU1)", still has the old text, as the builder says.
