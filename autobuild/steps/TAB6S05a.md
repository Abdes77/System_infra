# TAB6S05a · Putting words into use, and the staff procedures of the groups

## Outcome

In a transaction it is given, the platform can put a wording into use and take it back exactly to what was there before (Q43.607), and staff can ask which groups exist with their words in use, and whether a wording they wrote may be sent (Q43.601, Q43.604). The functions already have the shape the engine asks for; TAB6S05b registers them once TAB3 is there.

## Read

- autobuild/steps/TAB6-common.md
- packages/server/src/experiments/kinds/text-rules.ts (all its exports); packages/db/migrations/platform/4350_text_versions.sql
- packages/server-admin/src/procedures/experiments.ts (`answered`, `refuse`, `experimentsList`; the head comment), its entries in procedures/index.ts, packages/server-admin/src/audit.ts (lines 10 to 80 and ~185)
- packages/api-contract-admin/src/contract.ts from "---- experiments" to the end of the group; packages/api-contract-admin/test/contract.test.ts lines 125 to 190
- the lists that name every staff procedure: packages/server-admin/test/{coverage.test.ts (~119),gate/gate.test.ts (~184),overrides/no-record-data.test.ts (~357 and ~487),experiments/permissions.test.ts}
- packages/server-admin/test/experiments/procedures.test.ts (the way staff procedures are called in a test)

## Owns

- packages/server-admin/src/experiments/texts.ts (new); packages/server-admin/src/procedures/experiments-texts.ts (new), its entries in procedures/index.ts; packages/server-admin/src/audit.ts (two lines); the group `experiments.texts` in packages/api-contract-admin/src/contract.ts with its types
- packages/server/src/experiments/kinds/text-in-use.ts (new) with its export in ../index.ts
- packages/server-admin/test/experiments/{texts.test.ts,texts-race.test.ts,texts-procedures.test.ts} (new); added names in the lists above; vitest.config.ts: `texts-race.test.ts` in `ALONE_FILES` (TAB6-common.md, "Tests that share the texts")
- tools/checks/experiments-imports.mjs: one line for `procedures/experiments-texts.ts` with its reason

The new handlers stand in a file of their own because TAB3S10a is changing procedures/experiments.ts on its own branch at the same time.

## Interfaces

```ts
// packages/server/src/experiments/kinds/text-in-use.ts: for the client and the staff process
/** The words in use of a group: the built-in ones without a stored version; made with `textVersion`, so `builtIn` is always today's. */
export async function textInUse(platform: PlatformApi, subject: string): Promise<{ ref: string; content: TextContent } | null>; // null: no such group

// packages/server-admin/src/experiments/texts.ts
export const textApply = {
  apply(tx: SqlRunner, input: { subject: string; version: TestVersion; testId: string | null }): Promise<{ before: Json; after: Json }>,
  undo(tx: SqlRunner, input: { subject: string; before: Json; after: Json }): Promise<'done' | 'changed_since'>,
};
```

These are the members of TAB3's `ApplyFns<SqlRunner>`, quoted from packages/server/src/experiments/apply-fns.ts at eb3fc7780: "How a kind changes what is in use, always in the transaction of the record, which holds `lockSubject`. … `apply`: Puts the version into use and says what was there before. `undo`: Puts `before` back, or answers `changed_since` when `after` is no longer in use." Write the types out here with what `main` has (`TestVersion`, `Json` of `@erp/experiments`); import nothing that does not exist yet and imitate nothing of TAB3.

- `before` and `after` are `{ versionId: string | null }`; null is the built-in words.
- **`apply`**: refuses with a thrown error that names no text (code `invalid`) when the content's group is not the subject, `faultsOfTexts` finds something or `ref` is not the one `textVersion` gives, a stand-in `proposal:<id>` too; nothing is written then. Built-in content sets the pointer to null. Else its `texts` are stored once: insert `on conflict (group_key, sha256) do nothing`, then read the id; `origin` is `'ai'` when `testId` names a test whose `platform.experiments.origin` is `ai`, else `'staff'` (`kind` too, and `testId: null`: staff put it into use without a test). The pointer row is locked (`for update`) or made, `rev` grows by one, `updated_at` is set.
- **`undo`**: one update that asks for `version_id is not distinct from` the one of `after`; no row: `changed_since` and nothing written.
- They read and write through `tx` alone, never on a second connection.
- **`experiments.texts.groups`** (permission `experiments.read`, no input) → `{ groups: [{ key, inUse: { ref, content }, keys: [{ key, part, builtIn, marks: string[] }] }] }`. `part` is the last piece of the key (`subject`, …). The words in use of a key are the content's, else `builtIn`.
- **`experiments.texts.check`** (permission `experiments.read`, input `{ group, texts }`) → `{ faults: [{ key, lang, code }], version: { ref, content } | null }`; `version` is null when there are faults, else made with `textVersion`: exactly what belongs into `experiments.create`. A group that does not exist is `VALIDATION` at `group`. It writes nothing. The limits of the staff are not asked here: the start does that.
- Both join `READ_ONLY_PROCEDURES`. The words are the platform's own and no tenant's data.

## Done when

- `texts.test.ts` passes: apply from built-in, from another version, of the built-in words, the same version twice (one row); a foreign group, a faulty text, a wrong `ref` write nothing; undo to built-in and to a version, after somebody else changed it, twice; a transaction that breaks leaves nothing; the origin stored for a test of the AI, of staff and of a kind, and for `testId: null`; a key holding `'` and `$1`. Every case runs in a transaction that is rolled back
- `texts-race.test.ts` passes, with the only cases that must commit: two applies at once on one group in two transactions end in one order with right `before` (the lock on the pointer row, also when there is no row yet)
- `texts-procedures.test.ts` passes: both procedures as owner and support, a role without `experiments.read` refused; the answer of `check` for five cases of packages/server/test/experiments/text-cases/cases.ts; the `version` of `check` is accepted by `textApply.apply`
- `pnpm test packages/api-contract-admin packages/server-admin/test/experiments packages/server-admin/test/coverage.test.ts packages/server-admin/test/gate packages/server-admin/test/overrides/no-record-data.test.ts packages/server-admin/test/staff-roles` passes; the lists only grew
- `packages/server-admin/test/tenant-access/logged.test.ts` passes as it is: the new handlers import nothing of `../experiments/` yet
- `node tools/checks/experiments-imports.mjs` and `node autobuild/steps/tab6-checks.mjs phases` exits 0; one full `pnpm verify` ends with exit 0 (TAB6-common.md); the report has `Verify:` and `Settled details:`

## For the reviewer

This step is read in TAB6S11, with the whole of milestone M1.

## Out of scope

- `registerPlatformApply`, the kind and its goals (TAB6S05b); the page (S09a); storing on `prepare` (it writes nothing: S06).
