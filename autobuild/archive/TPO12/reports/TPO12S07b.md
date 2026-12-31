STATUS: DONE

# TPO12S07b: Repairs of the wire and of the live tool

The four faults of the wire and the points of B, C and D are repaired, each with a test. Nothing was sent to Google: the tool was started once, without an argument and with an empty environment; everything else runs on a made-up `send`.

## Done when

**The gate's commands.**

| Command | Result |
| --- | --- |
| `node autobuild/steps/tpo12-checks.mjs step TPO12S06b` | `tpo12 step TPO12S06b: ok` |
| `node autobuild/steps/tpo12-checks.mjs kpi` | `TPO12-K1 recorded answers: 11 of 11 (100 %)`, ok |
| `node tools/db/ensure.mjs && node autobuild/steps/tpo12-checks.mjs live` | `db ok`, `tpo12 live : ok` (the 25 names are there) |
| `node tools/verify.mjs --only typecheck` / `lint` / `check` | exit 0 each |
| `pnpm test packages/posts-wire-google` / `tools/posts` | 2152 passed / 103 passed |
| `node tools/posts/live-google.mjs` (no variable) | the plan and the seven missing names, exit 0 |

`… verified TPO12S07` exits 1: `autobuild/reports/TPO12S07.verify.md is missing`. That file is the session's; the common file (section 4) has the builder run all gate commands but this one. No full `pnpm verify` was run (same section).

**A test for each point of A, B, C, D1 and D3, each seen red without its repair.** One repair undone at a time, the test file run, the source restored (compared with a copy).

| Point | Test (first red one) | What was undone |
| --- | --- | --- |
| A1 | `post.test.ts`, "the text/language is refused when it is lost, null, a number, a list" (8 red) | the check in `bodyOf` |
| A2 | `errors.test.ts`, "is unclear and throws nothing: …" (5 red) | the `isJsonObject(r)` line of `errorIn` |
| A3 | `errors.test.ts`, "is never done and never gone: …" (8 red) | the address check of `GET`/`POST` |
| A4 | `change.test.ts`, "is compared up to four times the sent signs and 64 more" | the length bound. The 868,759-byte test asks for `unclear` and is green either way, as the brief wants an answer and not a time |
| B1 | `[lost for good] a delete answered {} and the post stands` (7 red) | the look by id of every post at the end |
| B2 wait | `[error in the middle] a delete is asked again after the wait that Google names` | the 2-minute bound |
| B2 stop | `[stopped] in the wait for a delete`, `[stopped] after it no delete is waited for` | the wait that `stop` ends |
| B3 | `[one post first] a second delete answered {}` | no halt after `{}` |
| C1 | `[good run] answers every question …` | the full stop at the end of `long()`. Already repaired by the review of TPO12S07 and already held for all four members by that test (exact length, no blank at an end); nothing added |
| C2 | `[good run] every text cut` (4 red) | the comparison of the member |
| C3 | `[good run] not live within the usual looks` (4 red) | the looks for the PNG post |
| C4 control | `[good run] every offer refused`, `every event refused` | the control |
| C4 call | `[good run] a 400 to it says nothing` | 400 to the button answers `no` again |
| C5 | `[empty object] with two entries`, `older posts that are not newest first` (3 red) | the order judged by the pair alone |
| C6 | `[good run] answers every question` (4 red) | `yes` without the words about the token |
| C7 | `[good run] processing in the answer to the change` | the state of the change's answer |
| D1 | `[missing variable] an address the wire refuses` | the old pattern instead of the wire's `webAddress` |
| D3 | `[wrong place] not there, held by another account, another name` | one sentence for all |

D2 is the head comment (no test).

**The whole runs.** Everything right: `[good run] answers every question, keeps at most two posts and leaves none` (all keys, exit 0, no post). Every offer refused: `[good run] every offer refused` (exit 0, `unclear (control_refused)` for `code_max`, `terms_max`, `offer_button`, no post). Every text cut: `[good run] every text cut` (exit 0, four `no (cut)`, no post). Every first delete 404 with the post standing: `[good run] every first delete answered 404` (exit 1, said, then deleted) and `[lost for good] the first delete 404, LIVE by id, never in the list` (exit 1, `a post may still stand: <id>`), the brief's whole play, for the first post and for a limit post.

## Questions whose answer now comes otherwise than TPO12S07 built it (for TPO12S08 and `docs/HUMAN_TODO.md`)

- `text_max`, `heading_max`, `code_max`, `terms_max`: `yes` needs the member in the create's answer (and in a look by id, when that shows the post) to be what was sent, after `normalText`. New: `no (cut)`, `unclear (not_shown)`, `unclear (rejected)`. A 400 says `no` only when the plain, event, offer and offer post (in this order) was made, else `unclear (control_refused)`.
- `picture_png`: was `yes` on a 200. Now `yes` only when the post is seen `published` by id within 5 minutes and shows its picture; `REJECTED` is `no`, or `unclear (control_refused)` when the plain post was rejected too; else `unclear (not_live_yet)` or `unclear (not_shown)`; a 400 needs the plain post.
- `look_order`: `yes` needs the pair newest first, no `createTime` of the first page older than the next one, and three dated entries. `unclear (too_few)` with fewer (so on a profile without a post of its own).
- `edit_state`: new `no (was_processing)` and `unclear (not_shown)` (the look still shows the old words).
- `call_state`: a 400 is `unclear (invalid)`, was `no`. New: `unclear (not_shown)` (live without the button), `unclear (control_refused)` (rejected, and the plain post too).
- `id_form`: `yes (no page token seen)`. Only answers with status 200 are looked at.
- `offer_button`: `yes` only when the post is `published` (else `unclear (not_live_yet)` or `unclear (rejected)`); another address is `unclear (other_address)`, was `no`; no button and the plain post showed none either: `unclear (not_shown)`; a 400 needs the offer post, else `unclear (control_refused)`.

Also new for the owner: the lines `a post still answers by its id, or cannot be asked: <id>`, `a delete is asked again in <n> seconds: <id>`, `not there when it was deleted: <id>` (`--clean`), and four sentences for a wrong or unverified place. After a 401 the look at the end cannot ask anything and lists every post of the run as one that may still stand (exit 1).

## Tests of TPO12S07 that were changed

- `[good run]`, the main one: `id_form` is `yes (no page token seen)` (C6).
- `[one post first] a second delete that is not answered not_found`: its hook answers `{}`, and the run now goes on (B3). The old assertion (one create, halt) stands in a new test with a refused second delete.
- `[lost and late] a post not there yet when it is deleted`: the fifth create instead of the ninth, for the PNG post is now waited for before its delete (C3).
- `a delete is asked again after the wait that Google names`: asked for at least 200 s; now exactly 90, 120 and 120 s (B2).
- `asked again three times`: 16 deletes instead of 12, the look at the end adds its own (B1).
- `[offer button] another address`: `unclear (other_address)` instead of `no`. A button with another address shows that Google keeps a button, so `no` was not proven.
- The made-up Google now gives back what was sent, with the time of creation.

Deviations:
- D2: the sentence "Google's profile page does not show it" is left out of the head comment. No line of the research page says it, and the brief says to write nothing that no page says.
- C4: no answer to a 400 of the button to call ever becomes `no`. The tool reads the status and Google's word only, and neither names more than the 400.
- Stricter than the brief, under its rule that another cause makes an answer `unclear`: the picture or button must show in the look (`call_state`, `picture_png`, `offer_button`), a limit post is also looked at by id, the look after the change must show the new words, and `offer_button` `yes` needs `published`.
- `--clean` asks what it deleted by id as well (B1 speaks of the run).
- B2: "at once" means without the long wait; the 7 seconds between two writes still hold. After `stop` a delete answered 429 is asked once more, then given up for that pass.
- A3: the lists of accounts and of places name no place and have no row in `accountOf`, so `errorOf` knows their two addresses itself. Without that every good list would read `unclear`.

Skipped: the live run (docs/HUMAN_TODO.md, 12.TPO-8)

Rule 14: nothing generic in this step

For TPO9: `MANY_MARKS` in `packages/posts/src/text.ts` is slow on long hostile text (3.5 s on a million signs); `/(?<!\p{M})\p{M}{256}/u` gave the same answers in 50 ms (both figures from the brief; not measured again here).

Plan changes needed: none
