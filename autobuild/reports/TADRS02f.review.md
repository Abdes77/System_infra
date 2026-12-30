# TADRS02f, review

The full verify over the reviewed code:

- Run 1 (started 2026-12-30T13:03:43Z) was red in one test, outside the track: `packages/server-admin/test/lifecycle/export-moved.test.ts`, whose export was still `running`, not `done`. It passes alone, by the track session's run; it is finding TADR-02f-4 of `autobuild/FINDINGS.md`. Nothing of this step was red.
- Run 2 was started by the track session over the same code. It had not ended when this was written, so its result is not known here.

All repairs are in `packages/server/test/advertising/platforms/shared/blind-spots.ts`, their tests in `blind-spots.test.ts` beside it. The toy was clean before and after. To see what the toy cannot show, I ran the spoiling over the recorded fixtures of the five real wires with a temporary test, since removed.

## Found and changed

1. **Serious: ids that were never exchanged, without a word.** Only the first id of a text was tried, and only one between `:/~,()`. So the account at Meta (`act_<id>`), the second id of Google's resource names and ids inside Google's queries were never spoiled. Now every id in a text is a mistake of its own (`id exchanged`, `id 2 exchanged`), also inside a text; an id that is a member's name is exchanged too (`id in the name exchanged`). In the last scan, the ids still listed that I looked up were effects of the scan itself, not misses.
2. **Serious: pages that were never dropped.** Only a text equal to our whole cursor counted. At Google none of 46 held cursors was tried, at TikTok 1 of 45, at Microsoft 2 of 7. Now the parts of a cursor count too (`manual:2`, base64), unless the part stands elsewhere in the input or the value. Where the cursor stands inside a Google query it is exchanged, not dropped. See "Left open" for what remains.
3. **Medium: an error of a batch that fails in part was never spoiled**: `BAD_HASH` of `sendResults` was missing from `tried`. Now it is there.
4. **Medium: `subjectOf` kept the `unread` entries of other operations**, so splitting by operation, which the report recommends, gave `unread: getObject is no operation`. Repaired; each toy operation is now tested alone.
5. **Medium: LinkedIn's records were encoded whole once spoiled** (`(year%3A2026...`), and an encoded path part was written bare. A strict speaker would refuse that for its form, and the mistake would count as noticed. Now written as the original was.
6. **Medium: a wrong message was tried only as an empty one**, which is noticed even where nobody compares the text. The platform's own message is now changed; one the wire makes itself is still emptied.
7. **Low:** a fixture in `notHeld` counted as a probe; rules of `changed` for one fixture alone were ignored; `currencyDigits` was taken for an amount and an id; a long number times 10 became a text.

`docs/DECISIONS.md` has one new line on 1 and 2.

## Checked

- By hand: three members made tolerable to the toy's speaker (`campaign_id`, `after`, `toy-business`), with `unread` emptied. Exactly these were named (`after` at both operations that share the request), plus the two known `currency` members.
- `tadr-checks.mjs quick` on the shared folder: 10 files, 715 tests passed, typecheck, lint and check exit 0. `types`, `free`, `scope TADRS02f`: ok. The tests of TADRS02c and 02d are unchanged.
- Time: the toy now tries 165 mistakes, 336 to 381 a second in three runs of the file alone; the build's version gave 425 on the same machine. The build report's `Seconds:` are therefore somewhat too good. The test file took 2.4 s in `quick`.
- `packages/server-admin/test/trials/lock-order.test.ts`, outside the step, is the same as in commit d460ba0d3 of `main`.
- No frozen contract file changed, neither protected path was changed by this review, nothing was copied from elsewhere.

## Left open

- A next page told by a count alone (page 2 of 3), by a word or by a day has no cursor text to drop. There only the renames count. The head of the file names the count.
- A day is spoiled like an id and mostly becomes an impossible date, so it proves little about days. Days are not among the brief's four mistakes.
- Points 18 to 20 of `c42015d12:autobuild/reports/TADF2S04b.md` could not be read: that commit is not in this checkout. I could not compare the step with them.
- `autobuild/handoff/TADR/TADRS02f-open.patch` came in with the step's changes and looks like a leftover; it is for the track session to remove.
