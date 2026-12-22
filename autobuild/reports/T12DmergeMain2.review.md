# T12D, second merge of main (83ee01ae5, with 64505c1ca and f8fbc0dc1): independent review

Verify: exit 0 in 1638 s

**The merge: approved.** The preview path is main's design with this track's parts fed in correctly. I changed nothing in it.

**`packages/server/src/access-explain.ts` (point 4): approved as it is now, not as I found it.** The version of the commit "T12DS08: review" had two defects: it could give away a hidden value, and it could answer `true` where the member may do nothing. Both are fixed.

One more defect of the track, older than the merge, came out of the preview test and is fixed: the `export` answer never reached the browser.

The reviewer had not seen the work before.

## Problems found and fixed

1. **MUST. `access.explain` could give away a field the admin cannot see.**
   - The total took a role's whole rule as proof. With two links in one rule, the admin sees the first allow the record and the second not. When another role breaks the read rule of the first link's type, only the second link is left. If a third role reads that link's type by a hidden field, that field decided `total.holds` and `record.visible`.
   - Now a role's rule is proof only by its parts (its condition, or one branch). Each part is asked anew under the unchanged policy of all roles.
   - Test: "takes no more of a role as proof than what the admin sees of it". On the old code it got `[true, true]` where `[null, null]` is right.
2. **MUST. A total could be `true` when nothing is allowed.**
   - The proof replaced the total's `read` by the role's own. With a role whose `read` condition is broken, the store refuses the `read` of all roles together, yet `total` said `update` holds.
   - Test: "allows nothing on a record in total when the read rule of all roles together is refused". It failed on the old code.
3. **SHOULD. `null` where the admin sees everything that decides.** Examples: read by one role and updated by another, or a link rule of one role with the client read rule of another, beside a third role with a hidden condition. A branch could say `true` beside `holds: null`. Test: "is null only when what the admin cannot see decides". It failed on the old code.
4. **MUST, by the track (T12DS03c), not by the merge. `config.resolved` lost `access.export`.**
   - The resolver computes it (configuration.md §5.8) and the browser PDF reads it, but `resolvedRecordTypeSchema` in `packages/api-contract/src/schemas/config.ts` had no such member, so the API dropped it. The browser takes an absent answer as "may print", so the PDF button (`records.pdf`) printed records the role may not export. CSV export and server PDFs were not affected.
   - The member is added. Tests: one in `packages/api-contract/test/body-members.test.ts`, and the published answers in the new preview test, which failed before the fix.

Two lines are added at the end of `docs/DECISIONS.md`.

## Point 1: the preview path

Read in full: `resolve.ts`, `loader.ts`, `context.ts`. The policy, schema and attributes of a preview come from the published stack. Every role that becomes a policy is expanded with the schema of its own stack. The only roles expanded with the draft are those that decide which draft-only fields are drawn.

New test `packages/server/test/permissions/preview-tags.test.ts` attacks it through the API, on both storages, with `1`, `live` and as roles:

- **Opening drafts:** a tag removed, tag rules removed (of the role and of the type), named actions removed, `export` widened, a named action added, a wide role only the draft has.
- **Closing drafts:** a tag added, `export` refused.
- **Compared with the published answer:** list, get, filters on hidden fields, totals, CSV export, updates and `config.resolved`. All were equal.
- **Fields only the draft has:** drawn empty, by the draft's own tags and tag rules.
- **`access.explain` with the preview headers:** the published explanation. As a role, it names nothing that role does not see.

As a control I made the loader use the draft's roles for a moment: 8 of the 14 tests failed. That change was undone.

The file takes 29 s in the full run. It is not in the file list of the steps' time gate.

## Point 2: what was taken out

- No code, contract, test or tool refers to the removed version. What is left is history in `docs/DECISIONS.md`, `autobuild/plan.json`, `autobuild/FABLE_OWED.md` and two briefs that say it is gone.
- `neverHeld`, `typesWrittenByOthers`, `addedTypeIds` and the exception for a record type the publish itself creates are all there, used and tested.
- The two changed tests are not loosened. The cache test now expects the published answer from the published entry. The delegation case now also asserts that the live preview is refused (404), and makes the old record through the store.

## Point 3: main's new code

Searched for everything that builds policies, writes roles, publishes, hands out records as a file, caches by policy, or answers which fields someone sees. Nothing of it goes round this track's rules:

- **Imports in the background** act with `recipientAccess` (tag rules expanded), and only the importer reads the status.
- **Converted totals** go through the caller's own store, and the shared totals key holds the read rule and hidden fields.
- **The AI step** renders its text as the run's principal.
- **Roll-outs** use the shared upgrade check, which compares roles with their tags expanded. They are staff's, so the delegation rule does not apply (design part 12, 2.13).
- **Workspace limits, portal domains, legal entities, currencies and rates** build no policy.
- No new code writes roles, and no new tenant path publishes.

## Point 5: contracts and logs

- The texts of both sides do not contradict each other and match the code.
- `autobuild/FINDINGS.md`: one line has new last words (repaired by pull request 107); nothing is lost.
- `docs/DECISIONS.md`: every line of main is there. Two CONTRACT lines of 18 December have main's later wording in place of the older one; nothing else is missing.

Frozen contract files merged:

- `docs/contracts/configuration.md` (also changed after the merge: §7.3, §7.14; those two sentences are right)
- `docs/contracts/records.md`
- `docs/contracts/permissions.md` (this track's text; main did not change it)
- `docs/contracts/tenancy.md` (main's text)
- `packages/server/test/contract/preview-rights.test.ts` (main's file, unchanged)

This review changed no frozen file.

## Reported, not changed

- **NOTE.** `access.explain` still says `null` for an action whose own visible rule refuses the record while `read` is unknown. That is more careful than needed, never wrong.

## Commands run

- Full `pnpm verify` after the last change: 1461 files passed and 26 skipped, 57958 tests passed and 48 skipped.
- `pnpm typecheck`, `pnpm lint`, `pnpm check`: exit 0.
- `pnpm test:e2e` for `e2e/builder-*.spec.ts`: 14 passed. `e2e/extras/pdf.spec.ts`: 3 passed.
- `node tools/checks/frozen.mjs --reviewed`: missed only this report.
- A throwaway random test of `access.explain`, not kept: random role sets, every known total compared with the member's own store, and pairs of records that differ only in hidden values. The final form ran 70 rounds per seed. With the same seed the old code gave 4 wrong answers and the new code none; a second seed on the new code also gave none. It did not hit defect 1 on the old code, so that one rests on its own test. A third seed was stopped before it ended.
