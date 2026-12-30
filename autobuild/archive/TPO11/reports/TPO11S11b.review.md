# Review of TPO11S11b (with TPO11S11a)

Verify: open, the session runs it on the final commit

Nothing was sent to LinkedIn; the tool was never run with `--yes`. No path of the protected list was changed.

## Problems found and repaired

All are in `tools/posts/live-linkedin-questions.mjs` unless named otherwise. None lets a post stay on the page or prints a secret.

1. **Medium: `no` without proof, `hashtag_underscore`, `hashtag_accent`, `hashtag_digits`.** When the post with all three hashtags was refused and the calls ran out before each was asked alone (that way is the last of part 1), all three were answered `no`, although one of them may have been the cause. Now `unclear (not_tried)`. Test: `[odd hashtags] refused together, and no calls left to ask them alone`.
2. **Medium: `yes` without proof, `no_answers_404`.** A 404 below the comment counted as "no answers" even when LinkedIn did not know that address at all. A `yes` there means a change of the wire (the research page says so). Now `yes` only when the same list showed an answer later, else `unclear (no_control)`. Tests: one case for each.
3. **Low: `no` without proof, `comment_one_activity`.** A refusal counted also when the same comment could not be read under the post either. Now `no` only beside the good answer under the post. Test: a case in `[part 2] an answer that proves nothing gives unclear`.
4. **Low: `no` without proof, `notices_start_count`.** Notices arrive late; one that came between the two requests moved every row, which read as "`start` is ignored". Now `unclear (new_row)` when the third list shows a row the first one had not. Test: a case in the same table.
5. **Low: a hole in a guard, `live-linkedin.mjs`, `ownComment`.** Something that is no URN of a comment would have been remembered as `undefined`, and then every address without a comment would have counted as ours. No caller does so today; only a real number is remembered now. No test of its own, for no path reaches it.
6. **Low: three guards and one judgment that no test noticed** (see below). Tests added: `[another post] nor is an answer to a comment of others, or one without our words`; `[uploads] a file goes to no address but the one LinkedIn handed out for it`; `[lost answer] of a post that only a list showed says nothing of its state after a 201`.

`docs/DECISIONS.md` has one line more, `TPO11S11b (review)`, on 1 to 4.

Left as it is: `no_comments_404` says `yes` without a list that later showed a comment. LinkedIn's page states that 404, the wire already reads it so, and the post was seen as public.

## Mistakes planted, one at a time, each restored (compared byte for byte)

| Place | Noticed by |
| --- | --- |
| the four repairs 1 to 4, each taken out | its new test |
| `touchesOurs`: a post that is none of the run | `[another post] a change or a delete ...` |
| `touchesOurs`: a comment that is none of the run | nothing at first; now `[another post] nor is an answer ...` |
| `touchesOurs`: words of an answer that are not ours | nothing at first; now the same |
| `isAllowed`: an upload address nobody handed out | nothing at first; now `[uploads] ...` |
| `isAllowed`: own request for another organisation | `[another page] nor one that the wire says nothing about` |
| `DELETES` 1, `LISTS` 4 | `[100 calls] every post is lost ...`, `[calls] that run out ...` |
| the end is clean with an unreadable list | `[unreadable list] at the end` |
| a post is not remembered before it is sent | `[lost answer]`, two tests |
| an `unclear` publish read as refused | `[lost answer]`, two tests |
| `stateAfter201`: any state is `yes` | `[part 1] a state that is not public at once ...` |
| `stateAfter201`: a lost 201 is judged | nothing at first; now `[lost answer] of a post that only a list showed ...` |
| `deletedLook` without `wasSeen` | `[no proof] ...` |
| `namesCame` with nobody | the tables of part 2 |
| a first delete refused, and it goes on | `[deleted twice] a first delete that is refused` |
| `tagged` without the plain hashtag; `timeRange` without a row; `otherAnswer` without the first one | the tables of `unclear` |

## Commands, on the last state of code and tests

The closing run of TPO11S12b has ended (`closed TPO11S12b` prints its line with exit 0), so the whole gate was run.

| Command | Exit |
| --- | --- |
| `node tools/db/ensure.mjs` | 0 |
| `node autobuild/steps/tpo11-checks.mjs live` | 0, `tpo11 live : ok` |
| `node autobuild/steps/tpo11-checks.mjs step TPO11S10` | 0 |
| `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` | 0, 0, 0 |
| `pnpm test tools/posts` | 0, 3 files, 185 tests |
| `node tools/posts/live-linkedin.mjs` without variables | 0, prints the plan |

`pnpm typecheck` runs over the packages and apps; `tools/` has no `tsconfig`, so the types of these tests are not checked, as for the other tools.

## Checked without a finding

- Every way out goes through `ask`; nothing is sent without `--yes=<number>` and a part. The end, lost answers, Ctrl-C and 429 follow the brief. The calls that each way says it needs were counted against its code.
- Lines hold ids, codes and numbers alone, but for the name of the page.
- `QUESTIONS` against the research page; every other judgment of `TABLE` for a `yes` or `no` without proof.
- The members of the wire the tool uses, followed into `look`, `errors`, `comments`, `names`, `ids`, `read`.
- No second copy: `tieToStop` and the small LinkedIn are reused. No file was copied from elsewhere, so `THIRD_PARTY.md` needs no row. No frozen contract file was changed.

Files read: the three briefs, the builder's report, all files of the step, the files of the wire named above, "For the live check" of `docs/research/posting-linkedin.md`. No page of LinkedIn was opened: the step added no fact.

Skipped: the live run (docs/HUMAN_TODO.md, 12.TPO-8)
