VERDICT: APPROVED

Merge 4fdf0d30f0 (5297a6dd2a with main ce3475a2dd; base b7b7de539b) and 3eda9f19e4 (the hand-back alone). Nothing of either side is lost, doubled or weaker; the merge needs no change. By reading, git and small node scripts only: a measurement ran on the machine, so I started no test, typecheck, build or database command. Run here: `frozen.mjs --reviewed` (ok, 54 files), `personal-tables.mjs` (ok), `neutral-words.mjs` (ok).

## 1. The join
- **Blobs by script**, every path of base, both sides and result: 354 changed by ours alone, 2,282 by main alone, 9 by both to the same text. Each is that side's blob; no path changed that neither side changed. `git diff --diff-filter=D ce3475a2dd 4fdf0d30f0` is empty: our pull request deletes nothing on main.
- **51 paths changed by both.** Four ours whole (`plan.json`, `state.json`, SPEC, PLAN_REVIEW). Eight main's whole: `kpi.json`, `suites.json`, `count-baseline.json`, and five test files of keeper commits we had taken ahead. The other 39 are ours + main's - base, line by line, but for five: DECISIONS (the merge line, the CONTRACT lines), the title in `contract.test.ts`, the counts in `tenant-tables.test.ts`, the indent of two lines in `billing/support.ts`, two hashes in `contract-frozen.json`.
- **Main's form of the keeper commits is not weaker.** `advance-*`: the lock of the sweep is `holdLock` now with the same key, and it is let go in a `finally` after the cleaning up; ours let it go in a hook of its own.
- **`autobuild/archive` is main's** (no difference). The repair the hand-back tells of is real, and the commands of NEEDS.md did not catch it; they do now.
- **`procedures/audit.ts`**, read whole. Only the head comment was joined by hand; both paragraphs stand. In the code `POST_ACTION` still masks `vatCheck` by the buyer's number, main's `withoutPersonalCounts` and `reader: 'tenant'` stand beside it, and neither is reached by the other's rows. A restore's row counts `invoicing_settings` in `tables`, which only a reader of every type sees.
- **`tenant-tables.ts`**, joined by hand: `personal_users` and `invoicing_settings`, both `restore`, whole and with their comments. Counted: 67 restore, 80 keep (75 + 2 + 3), 2 counters, 9 transient, 8 guard; 166 tables, none twice. The test says the same.
- **No JSON key twice** in `en.json`, `ar-XB.json`, `client-role.extras.json`, the assistant's `en.json`. The title in `contract.test.ts` names `invoicing.core` once, where the list has it. No conflict mark is left.
- **`testing.ts`, `billing/support.ts`:** both leave out `invoicing.core` and main's new keys; neither list became wider.

## 2. The CONTRACT line of merge 9
- The change is right and needed: main's line e46387ac names the parent 41d8bd72 too, and a hash can be a merge parent once. The hash ec89630e is unchanged and is the file as committed at cec6c8c750.
- **I judged the joined text myself.** `docs/contracts/permissions.md` at ec89630e is git's own automatic join of 54828cf9 (T15IS10) and 41d8bd72 (main), byte for byte: no word was written by hand. So is the text of this merge (5de646a6), line by line.
- The line names `T15IS10.review.md`, which judged our side, not the join; the line says so itself. This report may stand there instead, for it names the file by its full path. Either is sound.

## 3. Main's new rules and our code
- **Migrations:** 1520 and 1521 meet none of main's (4105 to 4109, 4172, 4173, 4700, 4701, 2001) and none of these touches an object of ours. 4172 writes the whole list of kinds: true, and the reason for 4175.
- **`personal-tables`:** green. Its list of access folders (rule 5) has `finance`, not `invoicing`. Our folder imports nothing personal today; see F1.
- **Personal layer, audit log:** our events and audit rows have no topic or action `personal.*`; the log and the export leave none of ours out.
- **First load, dependency rules, `vitest.config.ts`, `package.json`:** main's; main's changes there add rules or raise a bound. No limit was raised by the merge.

## 4. Amounts and the tag `financial`
**Nothing new in main shows an amount past the tag, and nothing reaches invoice data past our masking.**
- **Public links (2001, permissions.md 5.9)** are the one new way to read records without a sign-in. The role's tag rules are expanded before the policy is narrowed; a condition, a computed field or a label over a hidden field is hidden with it; the creator must cover the role with their rights of now, and hold `export` on the record. `tags` is left out of what the browser is told: it is the server that hides. A link writes nothing, and the portal has no procedure of `invoicing.*` or of stored document files.
- It does show an invoice's amounts when the portal role shows them. The template has no portal role, so that is the workspace's own choice, as in the portal today.
- **Advertising money (TADY)** has tables, notifications and staff pages of its own; its invoices are ours at Stripe, not rows of a type. **Personal layer, code reader, website chat, posts, market:** none reads a record type of ours. The notification kinds hold an id and a code.

## 5. The hand-back's claims
All that can be judged by reading are true, the eight corrections too. Two are short:
- Point 7 leaves out ARCHITECTURE: the brief of T15IS20 said "empty today" and "still empty" there too; no such words stand there any more. Corrected.
- Point 5: `k4` asked for 1520 and 1521 only, so a K4 without the platform migration would have passed. It asks for 4175 too, and `retention` now holds the newest list to every kind, not to `payments` alone.

## Findings
- **F1, low, main's check.** Add `invoicing` to `ACCESS_CODE` of `tools/checks/personal-tables.mjs`: it decides what a caller gets, like `finance`.
- **F2, low, before release.** T18L (4174, `ledgeraccounts`) and T16C (4179, `stockledger`) write the whole list of kinds, neither with `payments`. Seen today on both branches. Whoever is second in main must write the list of all under a higher number; if T16C comes first, 4175 is too low.
- **F3, for T15IS17a, by reading.** `payments.ts` `forPayer` lets `FORBIDDEN` of the row through: with the status hidden and a rule of `pay` that goes by it (or by the number), a draft and a posted invoice answer differently, and so do a posted and a reversed one at a void. `post`, `credit` and `calculate` look closed. No fault of this merge.

Open: T18L and T16C must be told of `payments` in their lists (F2); nothing was written to the board by me
Open: K6 row `T15IMAIN` and line `- T15I merge3:` must be taken anew on ce3475a2dd; `ready` passes with the old ones
Open: F1 is a line in a check of main, for a later step or the keeper
Open: exit codes and test counts of the hand-back are its author's; full verify, K1 to K7, browser suites and `packages/records` are owed
