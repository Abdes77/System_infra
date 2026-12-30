# TPO1, sixth merge of main (287ac68c80): review

Verify: not run, reading only

Reviewed: merge 931361380b (parents 9c7c8cae6f and 287ac68c80, base 4117a9995), its report, and the group's commits 644288d2f6..75e0b1969a on top of it.

During the review the branch head moved. 75e0b1969a was amended to 843cd8aeb1, and the only difference is `tools/test/count-baseline.json`. I read that file too, because this merge left it as owed work.

## Verdict

**The merge is sound, and so is the rebase.** Nothing of main or of this track is lost, no check is loosened, and no connector changes another's sign-in. Nothing in the merge commit or the group's code has to change.

**One thing has to be repaired outside the merge commit.** The count baseline written afterwards (843cd8aeb1) is refused by its own tool (finding 1).

| No. | Severity | Finding |
| --- | --- | --- |
| 1 | medium | The count baseline at 843cd8aeb1 has wrong totals, so `count.mjs` refuses it |
| 2 | low | The same baseline lacks 9 isolation tests of this track |
| 3 | low | The brief TPO1S08b has a sentence cut in two |
| 4 | low, known limit that grew | Removing a `google_social` connection probably also ends main's Google imports; the notes do not say so |

## Findings

### 1. Medium: the count baseline is refused by its own guard
`tools/test/count-baseline.json` at 843cd8aeb1; cause in `autobuild/RUN.md:75`.

- The file still says `tests: 146838` (main's number), but its entries add up to 147,613.
- `tools/test/count.mjs:195` checks this. I ran `--show` with copies in the scratch folder: head gives `count: FAILED, baseline totals inconsistent`, exit 1; main's file gives exit 0.
- `--compare` reads the file through the same function, so it would refuse too. The guard against lost tests is therefore out of service.
- `tpo1-verify.mjs` and the tests do not read this file, so a running verify does not turn red from it.
- Cause: the one-line script in `RUN.md:75` replaces entries, `taken` and `commit`, but never the totals. It will happen again after every group. `sources` also still names main's tracks.

**Repair**
- In the script, before `fs.writeFileSync`, add:
  `b.tests=0;b.skipped=0;for(const f of Object.values(b.files)){b.tests+=f.tests;b.skipped+=f.skipped}`
- Set `b.sources` to say what was run.
- Put `node tools/test/count.mjs --show tools/test/count-baseline.json` behind it as a check.
- **Timing:** `tpo1-parts.mjs:31` counts this file in the hash of the tree. Changing it now makes the record of the running verify invalid. Either repair it and start the run again, or let the run finish and repair it in a commit after the group is handed through.

### 2. Low: 9 isolation tests of this track are not in the new baseline
Same file. The merge report marks 20 files (c). Two of them were not written anew and still have main's numbers:

| File | Before the merge | Now | Missing |
| --- | --- | --- | --- |
| `packages/server/test/isolation/sign-in-tables.test.ts` | 120 | 115 | "erp_client is refused every verb" for `post_cost_limits`, `post_costs`, `post_expiries`, `post_networks`, `post_switches` |
| `packages/server/test/isolation/tables.test.ts` | 632 | 628 | the four cases of `post_channels` |

The tests themselves are there. Only their protection against disappearing is missing. The script picks files by `git diff` since the last baseline, and these two files did not change: their cases come from the list of tables.

**Repair:** run both files as well and write their entries, together with finding 1. In `RUN.md` point 4, add the files whose cases come from a list (`packages/server/test/isolation`) to `F`.

The other titles that left main's baseline are all renames or replacements by this track, in `api-contract`, `api-contract-admin`, `ads-pace`, `tenant-tables`, `oauth-dialects` and `registry`.

### 3. Low: a sentence of the brief TPO1S08b is cut in two
`autobuild/steps/TPO1S08b.md:41-42` (commit eb5a9e31a2). The new sentence about `google_sheets` and `google_contacts` was put in the middle of another one. It now reads "The question is Since `main` 287ac68c80 the same host is … names them. asked under the lock and once more right before the request." The rule about when to ask is the one that prevents the race, so it should be readable.

**Repair:** move "Since `main` 287ac68c80 … names them." to stand before "The question is".

### 4. Low: the reach of a Google revoke is wider now, and the notes do not say so
- Main left `revokeUrl` out of `google_sheets` and `google_contacts` on purpose (`connectors/types/google.ts`, head comment), because a revoke at Google ends the person's whole grant.
- `google_social` has a `revokeUrl` (`connectors/types/google-social.ts:48`), and `connections.remove` always asks for it today.
- If both client pairs belong to one Google project, removing a `google_social` connection also ends that person's Sheets and Contacts imports. This holds for other companies as well. It rests on Google's page and was not tried live.
- `google_calendar` already does the same on main (main's own note in `docs/DECISIONS.md:16852`), so the merge did not create this behaviour.
- All `posts.*` keys are off, so nobody is exposed now. TPO1S08b repairs the case inside one company. The case across companies is the open finding TPO1-F2.

**Repair:**
- Name both imports in the comments at `google-social.ts:7-8` and `46-47`, in TPO1-F1 and TPO1-F2 (`autobuild/FINDINGS.md:512-513`), and beside `docs/ARCHITECTURE.md:15152-15153`, which names only the calendar.
- Do not grant `posts.core` to a customer before TPO1S08b is in.

## Answers to the four questions

### 1. Does everything of both sides survive? Yes
- **Lines:** I compared main's added and removed lines per file (4117a9995..287ac68c80 against 9c7c8cae6f..931361380b), and ours the same way. The only differences are the new report, three lines in `docs/DECISIONS.md`, the `BEFORE` lines in `tpo1-e2e.mjs`, the joined title in `contract.test.ts`, and the count baseline, which was main's file whole.
- **Test files:** none of either side is gone.
- **Test titles:** the joined title in `packages/api-contract/test/contract.test.ts` holds both sides' keys. Every other title that is missing was changed by the side that owns the change.
- **Limits and lists:** `BEFORE` rose from 235 to 250. Main's higher `minPassed` (46 to 59) is kept. The files of `tools/checks`, `.dependency-cruiser.cjs`, `vitest.config.ts` and `pnpm-lock.yaml` are main's.
- **Catalogues:** `en.json` and `ar-XB.json` lost no entry of either side and have no double key.

### 2. Do the connectors of both sides affect each other? No, apart from finding 4
- **Main's three through our code:** they have no dialect. Without one, the end of the refresh token is not read, all well-formed scopes are kept as before, and PKCE stays on. `storeTokens` then writes null for the new end, which is what the column held.
- **`asked`, passed at every renewal:** used only where a dialect has `onlyAsked`, which is only our three.
- **Registry:** `connectors/types/index.ts`, `registry.test.ts` and the three lists in `alert-rules.test.ts` have the same order. The alert rules build their list from the registry, so all six connectors are in it.
- **Keys and variables:** no connector key, feature key or client variable is used twice by accident. `google_social` has its own pair, `OAUTH_GOOGLE_BUSINESS_*`.
- **Vendor keys, pacing and the staff stop:** only the sender in `connectors/send/` uses them. `callConnector`, which main's connectors use, does not.
- **Main's tests that walk all connectors** (`operation-sources`, `max-request-bytes`, `account-hosts`): as read, they accept connectors without operations.

### 3. Are the lists complete? Yes
- **Feature keys:** 120 in both files, in the same order. The eight `posts.*` keys stand behind main's three. They are off by default and left out of the test plans in `testing.ts` and `billing/support.ts`.
- **Migrations:** main brings only `platform/0646_limits_text.sql`, which changes data and touches nothing of 5800 to 5808. No number of this track collides with one of main.
- **Export and restore:** main brings no table. `refresh_ends_at` and `post_channels` are in the export columns. `post_channels` and the three platform tables that name a tenant have their restore rule, and the deletion covers those three.
- **Assistant:** neither side adds a procedure to the client contract, so no row is missing. Main's new `screen-versions.ts` is there; this track has no block.

### 4. Does group 1 meet anything main changed? No
- Of the files the group changes, main also changed only `docs/ARCHITECTURE.md`, `docs/DECISIONS.md`, `en.json` and `ar-XB.json`, in other places.
- Main changed nothing in `connectors/oauth/`, `connectors/send/` or `packages/server-admin/src`.
- `mayAsk` and `oauth_refresh_held` are reached only by a caller that passes `mayAsk`. `callConnector`, the refresh job and the import runner do not.
- A sign-in without `back` gives the same sealed box and the same outcome as before, so main's three still return to `/settings/connections`.
- No new test of the group opens the staff cron route, so main's new rule for such files does not apply.

**The rebase changed only context.** `git range-diff` shows three commits as equal and three that differ only in the lines around their entries in `docs/DECISIONS.md`. Every added and removed line is the same before and after.

## The merge report

Its claims that can be checked by reading are right: the conflict table, the 20 files marked (c), the untouched `call.ts` and `oauth/`, the frozen files and the counts of keys. I did not repeat its exit codes or the number of 250 browser tests.

## Frozen contract files seen

Main changed none, and neither the merge nor the group changed one. These differ from main by this track's earlier work only:

- `/home/user/System_infra/docs/contracts/tenancy.md`
- `/home/user/System_infra/packages/db/test/contract/platform-api.test.ts`

All 54 hashes in `tools/contract-frozen.json` match the files, at 931361380b and at 75e0b1969a.

## Not checked

- Any test, typecheck, lint, `pnpm check`, install or database command, by order. That the sign-in tests of main's three connectors pass on this tree is read from the code, not proven.
- The inside of main's new screens, blocks and import sources beyond where they meet this track.
- Group 1's own correctness, which its step reviews cover. I read only where it meets main.
- What Google really ends at a revoke. This needs the live check.
- The result of the verify run that was under way.

## What the session did with it

- Findings 1 and 2: the script in `autobuild/RUN.md` point 4 writes the totals now, takes the isolation files too and ends with `--show`. The baseline itself is repaired in a commit after group 1 is handed through, since the file counts in the hash of the verify that was running.
- Finding 3: repaired on the track branch before this review ended.
- Finding 4: its texts come in the same commit after the hand-through.
