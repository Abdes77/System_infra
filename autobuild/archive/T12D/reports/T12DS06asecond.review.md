# Second review of T12DS06a · A preview never gives the previewer more than their live roles

Verify: exit 0 in 1333 s

50,458 tests passed, 46 skipped, 0 failed (1,380 files passed, 26 skipped). It ran on the final tree;
`.tmp/verify/vitest.json` is as that run wrote it. Only this report was written after it.

## Verdict

**I approve the two fixes of the first review** (§8.4 (d) and (e)): each closes what it names, and its tests
fail without it. They were not complete: one leak of the same kind was open, and (d) could be avoided.
Both are repaired below.

**Not independently reviewed:** my own additions, `withoutHiddenCopies`, `readsSame`, the type and
dropped-field cases of (d), and the text of §8.4 (f) and the added part of (d). They only refuse more, never allow more.

## Problems found and fixed

1. **HIGH: a `live` preview copied a hidden value into a field the live roles show.** The preview hides a
   draft formula over a hidden field, but the store keeps its result under the field's id. With `probability`
   hidden, a draft gave the shown number field `x_shown` the formula `probability`. A `live` update was
   accepted (200), so the value was stored where the next request without a preview reads it. A new
   field works too, once a later draft makes it a plain field. One publish does not open this, because the
   published formula hides the field.
   *Fix:* `create` and `update` are refused on a type where a computed field of the draft is hidden by the
   limited policy and not by the live one; `create` also for a number dated by or counted per a hidden field (§8.4 (f)).
2. **MEDIUM: refusal (d) could be avoided.** It compared the text of a default. The draft could give the key
   which that text reads to another field (remove and add an own field), change the locked field's type, or
   remove the locked field instead of its default.
   *Fix:* all three count as another default. A change the formula does not name still saves.

Code: `packages/config/src/preview-limit.ts`. Tests: two cases in `packages/config/test/preview-limit.test.ts`
and one through the API in `packages/server/test/permissions/preview-live-roles.test.ts`. The API case failed
before the fix (`expected 200 to be 403`). Problem 2 was found by reading and is proven by unit test only.

## Recorded, not repaired (publishing gives the same member the same; in DECISIONS)

- A changed formula of a field the published schema computes is stored by a `live` save. Where a live rule
  decides by that field (`delete` when `total < 1000`), it counts for later requests. The first review's line said this
  touches no right of a role; that is not so in this case.
- A draft that makes a locked required field optional lets a `live` create pass that is refused today.
- A draft rule over related records the previewer reads only under a condition tells about their shown fields.

## What was checked

- **Tests are honest:** I switched off five parts one at a time: (d), (e), (f), the changed key, the dropped
  field. Each time one to three cases failed. The file was restored and compared.
- **Not too wide:** a previewer from whom nothing is hidden or locked keeps every save (unit cases, and the two
  browser specs as admin: 4 passed, specs unchanged). A draft-only type still works for its author.
  One refusal is wider than strictly needed: a formula through a relation is not stored, but is refused too.
- **By reading the store, no further leak found:** unique checks (a draft-only `unique` has no state row, so it is not
  enforced), required and range messages, options, org units, search (matches tested again on shown
  fields), record index, labels, history, defaults (read only the values sent), relation targets,
  link rules, storage and columns, totals memory.
- **Entry points:** every caller of `loadAccess`, `accessFor` and `loadConfigInput` was listed. A request without a
  preview never reaches `limitedPolicy` (read, not measured).
- **Own step** (`f719ddfc4..3160acb20`): nothing else wrong found. CSV import, print, report and workflow code
  was not read in depth; it takes its access from `accessFor`.
- `pnpm typecheck`, `pnpm lint` and `pnpm check` pass. Nothing was copied, so `THIRD_PARTY.md` needs no row.

## Frozen contract files changed

- `docs/contracts/configuration.md`: §8.4 (d) extended, (f) new, with a new last CONTRACT line that names this
  report. The text of §8.3 and §8.4 was compared with the code.
- `packages/server/test/contract/preview-rights.test.ts`: new in the step, not changed by me.
