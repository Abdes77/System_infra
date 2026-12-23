# Review of TINB2S11: attack cases, permission matrix, leads across channels (KINB13)

## What I checked

- I read the brief and the whole diff `d14322d3..e6887921`. The diff covers the 17 `TINB2 attack` cases, the job entries for media and template sync, the part 36 field matrix, the KINB13 test, the DECISIONS lines, and the THREAT_MODEL row repair.
- **Earlier cases.** No earlier TINB case was loosened. The only lines this step removed from `isolation/inbox.test.ts` are import lines, which it replaced with wider imports.
- **Mutation spot checks.** I reverted guards one at a time. Every source file was restored afterwards, and `git status` shows no change under `src/`.
  - **Case 16.** I added the rotated widget secret to the audit of `inbox.widget.rotateKey` (`widget/connection.ts:209`). The case **fails** with `audit row: rotatedSecret`.
  - **Case 4.** I removed the per-unit `own()` filter (`routes/inbox-hooks.ts:354`) on its own, and the case still passes. The parsers already name only the unit's account: `parseMetaMessagingEntry` uses `entry.id`, and a WhatsApp unit holds its one change. With the per-change split (`:215`) also reverted, the case **fails**. So this is layered defence. The report names `:354` as the guard, but in practice it is the second layer behind the split.
  - **Case 17.** I made `conversationOf` (`widget/service.ts:720`) look up the conversation by the identity's lead. Case 17 **fails**. Case 12 still passes, because it has no joined lead.
  - **Case 14.** I removed the floor wait in `refuseAfterFloor` (`inbox/refusal.ts:174`). The case **fails** (`5.38 >= 60`).
  - **Case 5.** I removed `takesHooks` from `channel()`, and the case still passes. As the report says, the guard is `inbox_route_find` of migration 3610, which refuses shut and closed tenants.
  - **Case 6.** The `connection.tenantId !== db.tenantId` check is redundant behind row-level security: `readConnection` reads through the tenant's database. I did not count this one as a spot check.
- **KINB13.** The counts are honest:
  - Every message is found by its own id.
  - Each person must have exactly 3 stored messages on 1 lead, and that lead's `channels` must be `email,whatsapp,widget`.
  - The number of distinct leads must equal the number of people.
  - In the no-shared-key case, three people end with three leads.
- **Job entries.** The `isolation-jobs/inbox.ts` entries do real work for A: `produced` throws when no call was made. The attachments value is a string array, so `not.toContain(fileId)` in case 15 is a meaningful check.
- **Permission matrix.** The part 36 field cases follow the oracle for the three roles on both storage settings.
- **Seam check.**
  - Every literal `inboxText('…')` key under `packages/server/src` exists in `inbox/locales/en.json`.
  - I accepted the builder's duplicate and `THIRD_PARTY.md` analysis. Nothing in this step was copied.
  - The `docs/THREAT_MODEL.md` edit is outside Owns. It was needed for `findings.mjs --schema`, and it matches `origin/main`, so I accept it.
- **Frozen contract files.** None was changed.

## Problems found

1. **Low (test hygiene).** `TINB2 attack 14` set `refusalHooks.floorMs` to `0` in its `finally`, instead of restoring the value it found. That leaks state if the file's default is ever anything other than 0. I fixed it: the case now saves the value before setting `null` and restores that value afterwards (`packages/server/test/isolation/inbox.test.ts`). No assertion changed.
2. **Info (report accuracy, nothing changed).** Case 4's single-line guard `:354` cannot be detected on its own, because the parser makes it redundant. The case does detect the combined loss of the per-change split and the filter.

## Commands run after the fix

- `pnpm test packages/server/test/isolation/inbox.test.ts packages/permissions/test/matrix/part-36.test.ts packages/server/test/inbox/leads-channels.test.ts`: 3 files, 263 tests passed. The grep count of `TINB2 attack` cases is 17.
- `node tools/checks/findings.mjs --schema`: ok.
- `pnpm verify`: exit 0. It printed `verify: ok in 866.8 s`, under the 900 s limit but with only 33 s of margin. The builder's run took 838 s.
