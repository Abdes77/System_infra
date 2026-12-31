# TPREP1S05 review: Saving

One fault in the rules of a save, found in two places and repaired; one test that fixed the fault in place is corrected; three missing proofs are added. The working tree is therefore not the one the builder's full verify saw: `tprep1-checks.mjs report TPREP1S05` exited 0 before my change and exits 1 now. I did not run the full verify, as the common page says. **All eleven parts have to run again.**

## Found and changed

1. **The same answer given again by who saw the stored one was ignored (serious: a later answer lost its place to an earlier one).** `judge` in `packages/server/src/checklists/save.ts` compared the values before it looked at `base`.
   - Design 6.2 has the other order, and the brief asks for that order: point 2 (`base` fits: stored, the version goes up) comes first, and point 3 (equal: nothing happens) is only for a `base` that does not fit. The builder's decision "the same answer typed again later does not renew its time" is therefore against the design where the `base` fits.
   - What went wrong with one person: A is stored; on the tablet they type A again at 9:05; on the phone, offline, they had typed B at 9:03 on the same `base`. B arrived last and became the stored answer.
   - With two people: Y sees X's answer and gives the same one. X, who has not seen that, then sends B. B replaced the answer without a word, and no disagreement was shown. Now B stands beside it as the rival.
   - Now: with a fitting `base` the answer is stored again, with its giver, its time and a new version. The one before it goes to the history.
2. **The same in the second answer (moderate).** A rival that its own giver gave again later kept its old time, so one they had typed in between, arriving late, replaced it. It takes the later time now. Sent again with the same time it still changes nothing.
3. **A test held fault 1 in place.** "3: the same answer changes nothing, whatever was seen" also asked this of the fitting `base` (2). That contradicts point 2, so this one value is taken out and the title now is "3: the same answer of who had not seen the stored one changes nothing". The other values of `base` are still tried.
4. **Three rules had no test (minor: the code was right).** Each could be taken out with all tests green: the limits of a save through a link; an older answer of the rival's giver that equals the stored one does not withdraw the rival; a clock before 1970.

New cases, in `save-support.ts` (each runs for people, for links and for both together) and `save-link.test.ts`:
- two for point 2 and one for point 5: red on the builder's code in all three groups, green now;
- one for the clock, one for the limits by link, and a longer "who comes round": each red with its rule taken out.

The comment on `save` in `packages/api-contract/src/contract/checklists.ts` says it too. No schema changed.

**This replaces the builder's decision for TPREP1S16:**

Decision: the same answer from who saw the stored one (`base` fits) is stored again with its giver and time, as point 2 of design 6.2 says; from who had not seen it nothing happens (point 3).

**Left by the design:** if the person had not seen the stored answer, giving the same one again renews nothing, because point 3 says "nothing happens". One typed in between that arrives last still replaces it, and the replaced one is in the history. Only a change of the design would alter that.

## The two claims I was asked to check

- **The 1,017 names: none is a real loss.** I compared the baseline before the step with the one after it by a script of my own, not with the builder's moves. It finds the same 1,017.
  - `procedures.test.ts` (496) and `procedures-2.test.ts` (508): taken together, every earlier name is still there as often as before and none is newly skipped. The two had 1,133 tests and have 1,136; the three new ones are of `checklists.save`. The files take every second procedure, so one more moves those behind it to the other file.
  - `cross-cutting.test.ts` (12): 42 tests before and after. The titles name the first and last procedure of six groups; the new groups follow on from each other from the first procedure to the last.
  - `part-50.test.ts` (1): "at least 180 cases" is "at least 288 cases" now, a higher floor.
- **The time of the same answer: wrong where the `base` fits**, see 1.

**For the next count comparison:** my changed title makes three names look lost (once in `save.test.ts`, twice in `save-link.test.ts`). It is a rename, from and to as in 3. I did not write the baseline: it comes from a full verify.

## Checked, no change

- **Who may fill in**: read is asked first with the person's own record store, and the right again in the transaction with the record and the checklist held. Unknown, another company's and not readable are the same `NOT_FOUND`. With `fill` replaced by `read`, and by `change`, tests go red.
- **A repeated command**: claimed before the locks, bound to person, action and checklist; writes nothing; asks for read. Two at once have one effect. A refused save frees its id.
- **Points 1, 4, 6 and 7, the locks and the versions**: one raise per save, and the answers take that number. Without the lock in `saveChecklistAnswers` a test goes red.
- **The restore**: read against `restore/versions.ts`; no `base` from before fits. In (b) the outcome is a rival, which is how I read the brief's "the same".
- **What is stored fits the limits of the table**, a rival with the longest text and note included (by calculation).
- **Audit rows, events, refusals**: ids, keys, versions, codes and counts only.
- **`.get`**: the rival and the earlier answers come after the right to read, without ids of people or links.
- **The builder's other decisions and deviations**: I agree with them.
- No frozen contract file changed, by the step or by me. No copied file, dependency, secret or stub.

## Commands I ran

- On the final code, `tprep1-checks.mjs both` with the builder's paths and also `isolation/procedures-2.test.ts` and `packages/api-contract`: exit 0 in 178 s; typecheck, lint and check: exit 0.
- `pnpm test packages/server/test/checklists/save` on the builder's `save.ts` with my first three new cases: 9 red, 66 green. With single rules taken out: as said above. Both source files were put back each time.
- Not run: the full verify, the browser suites, `kpi:*`.

The line for the review owed on Fable is added to `autobuild/FABLE_OWED.md`.
