# Review of TAB1S05

Two problems found and repaired. No fault found in the concurrency, the SQL or the rules of the moves.

## Found and changed

1. **Medium: some odd inputs crashed instead of being refused.** `checkTest` lets content of up to 16 KB through however deep it is nested, and does not recurse for that reason. The scan for unstorable text in `moves.ts` then ran `JSON.stringify` with a replacer over it, so content nested thousands deep ended in `RangeError: Maximum call stack size exceeded` (reproduced with 6,000 levels). The same scan read the whole goal, not only the stored fields: an unknown goal field that was cyclic or a BigInt gave a `TypeError`, and one with a NUL character refused a test although the field is never stored.
   Now: content nested more than 100 deep is `invalid` (path `versions[i].content`, code `depth`), and only the goal fields that are stored are read (`goalOf`, used by the check and by the draft). Tests in `packages/server-admin/test/experiments/store.test.ts`: 101 and 3,000 levels refused, 100 levels stored and started; a goal with a NUL character, a BigInt and itself in unknown fields is stored with its own fields only.
2. **Must (duplicate, `TAB1-common.md`): `unstorable` was a copy of the exported `unstorableText`** of `packages/server/src/offline/settings.ts`. Importing it from there would load the offline module into `@erp/server/experiments`, so it moved unchanged to `packages/server/src/storable-text.ts`; `moves.ts`, `offline/settings.ts` and `offline/devices.ts` import it.

One line in `docs/DECISIONS.md` records both.

## Checked, no change needed

- **Concurrency at `read committed`, by reading the code and the tests:** two starts of one test, a start against a replace, two stages and a stop against a stage all wait on the row lock and then decide on the committed row; the compare-and-set on `rev` stands behind it. Two starts of one subject wait on the advisory lock, and the look at the open tests is a statement of its own, so it sees the committed start. The unique index stays the last word. Lock order is always row, then subject.
- **Deviation "no savepoint":** right. postgres 4.2.0 keeps the first failed statement of a transaction (`uncaughtError` in its `src/index.js`) and refuses the commit.
- **Deviation "replace may change the kind":** right. The frozen story ST04 asks for it.
- **Rules only in store.ts that the tenant home needs:** none. The advisory lock, the audit row and `hasApply` belong to this home; TAB1S06 gets `subject_busy` from the unique index in its rolled-back change.
- Events and audit rows hold codes and numbers only; every value in SQL is a parameter; the column names come from a fixed list; an id that is no UUID never reaches a cast.
- The tests wait for real locks and mock nothing they claim to prove. The change in `kinds.test.ts` only adds the new export names.
- No frozen contract file changed, no file copied from elsewhere, no stub presented as finished (`hasApply` answers false as the brief says).

## Left as it is

- Other private copies of the same text check stand in `packages/server/src` (`workflows/hooks.ts`, `connectors/store.ts`, `procedures/reports.ts`, `money/entities.ts`, `money/manual-rates.ts`). They are older than this step and belong to other tracks.

## Commands after the changes

- `node autobuild/steps/tab1-checks.mjs told platform life packages/server-admin/test/experiments/platform-stories.test.ts`: `20 stories passed for platform`
- `pnpm test packages/server-admin/test/experiments packages/server/test/experiments packages/server/test/offline`: 9 files, 192 tests passed
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0
- The full `pnpm verify` was not run, as `TAB1-common.md` says for reviewers: code changed after the recorded run, and the next step's full run covers it.
