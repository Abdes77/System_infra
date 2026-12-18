# Review: TSCH merge of origin/main (commit 066e132a), restricted record store

Independent review (docs/REQUIREMENTS.md section 12). I did not see the work.

No changes needed.

## What was reviewed

- `git diff 066e132a^1 066e132a` for `packages/server/src/binding/by-keys.ts`,
  `packages/server/test/isolation/schedule.test.ts`, `packages/server/src/inbox/records.ts` and
  `packages/server/src/schedule/records.ts`. Also `git diff 066e132a^2 066e132a` for the inbox
  files: the merged `inbox/records.ts` replaces main's inline `only()` store with
  `restrictStore(inner, INBOX_TYPE_KEYS.map(...), (t) => new InboxTypeNotBoundError(t))`. That is
  the same check, and the same 11 methods with the same frozen result. `freezeDeep` matches
  main's. The inbox test `packages/server/test/inbox/records.test.ts` is identical to main's.
- `restrictStore` read whole (`by-keys.ts` lines 309-342). The `RecordStore` interface on this
  branch is in `packages/records/src/contract.ts` lines 494-530, and the factory is
  `createRecordStore` in `packages/records/src/store/index.ts`. `recomputeJobs` and
  `computeJobValues` are in `packages/records/src/store/computed.ts`.

## (1) and (2): every method of `RecordStore` and its verdict

The interface has 11 methods. `restrictStore` defines all 11 explicitly. It does not spread
`inner` and has no prototype pass-through, and the result is frozen.

| Method | Verdict |
|---|---|
| `list(q)` | Restricted. `{ ...q, typeId: only(q?.typeId) }`: the checked id overwrites the copied query, so a getter or Proxy cannot show one id to the check and another to the store. |
| `get(typeId, id)` | Restricted: `only(typeId)`. |
| `totals(q)` | Restricted, by the same copy-and-overwrite as `list`. |
| `labels(typeId, ids)` | Restricted: `only(typeId)`. |
| `getMany(typeId, ids)` | Restricted: `only(typeId)`. |
| `create(typeId, input)` | Restricted: `only(typeId)`. |
| `update(typeId, id, input)` | Restricted: `only(typeId)`. |
| `remove(typeId, id, input)` | Restricted: `only(typeId)`. |
| `history(typeId, id, opts)` | Restricted: `only(typeId)`. |
| `computed(typeId, ids, fieldIds)` | Restricted: `only(typeId)`. It answers only fields of the bound type, for that type's records. `readComputed` loads inputs (lookups and rollups) through the inner system store. Those inputs are in the same tenant (`ctx.db` comes from `getTenantDb(tenantId)`) and come back only as values of the bound type's own fields. `get` exposes stored `save`/`job` values in the same way, so nothing new is reached. |
| `recompute(typeId, ids)` | Restricted: `only(typeId)`. `recomputeJobs` locks and writes only rows of `tableOf(type)` with `type_id = type.id`, plus that type's rollup links. The extra records it recomputes ("still counts a source moved") are records of the same bound type. It writes through one `commitChange` in the tenant's db. |

`only()` refuses a non-string, `''`, an unknown id, and any id outside the set built from the
bindings at construction time. The bindings are deep-frozen clones. No method passes through
unrestricted. The test's `methods: Record<keyof RecordStore, ...>` is typed against the
interface, and it asserts `Object.keys(store)` equals that list. A method added to the interface
later without a wrapper breaks the typecheck, and a wrapper added without a test breaks the test.

Severity of findings: none.

## (3) Inbox protected tests

`pnpm test packages/server/test/isolation/schedule.test.ts packages/server/test/inbox packages/server/test/schedule`
passed before and after the mutation check: 31 files, 377 tests, exit 0. This includes
`test/inbox/records.test.ts`, which already covers `computed` and `recompute` from main.

## (4) Mutation check: the attack case without the guard

I replaced `inner.computed(only(typeId), ...)` with `inner.computed(typeId, ...)` and
`inner.recompute(only(typeId), ...)` with `inner.recompute(typeId, ...)` in `by-keys.ts`, then
ran `pnpm test packages/server/test/isolation/schedule.test.ts -t "TSCH attack 11"`.
- Result: exit 1, "Failed Tests 1".
- `accepted` listed `computed(<A type id>): answered` for A's other types, B's types, the draft
  types and the shared type. It listed `computed(<unknown>): NotFoundError ...` for the others,
  and `recompute(<type id>): answered` entries.
- I then restored the file from a copy. `git status` shows `by-keys.ts` unchanged against HEAD.

## Final commands

- `pnpm test packages/server/test/isolation/schedule.test.ts packages/server/test/inbox packages/server/test/schedule`:
  exit 0, 31 files and 377 tests passed.
- `pnpm kpi:k1 --gate`: exit 0. "K1: 0 leaks (1772 cases, 0 failed; tenant tables covered 76 of
  76; tenant procedures covered 160 of 160; tenant jobs covered 38 of 38)". The run rewrote
  `autobuild/kpi.json`, the measurement's own file.

## Frozen contract files

This merge changed no frozen contract file (`packages/*/test/contract/**`, `docs/contracts/**`)
among the reviewed paths. No file was copied from elsewhere in the reviewed paths, so there is
no `THIRD_PARTY.md` row to check.
