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
