# TBLK3merge1 · review of the merge 7b7e05e870 (main a41261b5da into TBLK3 d1e78a9158)

Verdict: the join holds, with one repair. One way round the rights rule was found, low in weight and
not reachable through the apps of today; it has a test that failed and a repair. Nothing else was
changed in code. Three cases were added that pin what the merge claims and had no test.

Read: `git show --remerge-diff 7b7e05e870 -- packages apps docs tools .dependency-cruiser.cjs`, the
24 files both sides changed (the nine that merged without a conflict too), and around them
`RuntimeDataProvider.tsx` (where `modules` is made), `cache.ts`, `own.ts`, `live/rest.ts`,
`apps/client/src/api.ts`, `session-signal.ts`, `AnswerScreen.tsx`, `personal/usePersonal.ts`,
`unpublished.ts`, `link-config.ts`.

## Findings

### 1. MUST-level for the rule, low weight: an operation stayed visible and pressable for a client without a `call` of its own

- Where: `packages/runtime/src/render/OperationsProvider.tsx`, the merge's line
  `const there = blocks.modules;` (now lines 155 to 172).
- What: before the merge the provider asked `Object.hasOwn(api, 'call')` at each drawing (brief
  TBLK3S02a, "Only when"). The merge replaced that by "the data layer gave `modules`". The data layer
  decides this once, for as long as the runtime lives (`RuntimeDataProvider.tsx` line 1856, main's
  choice, with main's test for it). So when the client of a living `AppRuntime` is exchanged for one
  that has no `call` of its own, `operation(name)` went on answering, the page kept its run, and a
  press went to `api.call` of a client that answers any name: a request for a procedure named
  `call`, which `module-call.test.ts` says must never be sent. Our side alone refused this; it is the
  one case in which the merged rule allowed more than one of its sides.
- Reach: none in the apps today. The shell's client is a constant, `Preview` keys its `AppRuntime` by
  the kind of preview, and the document preview has one client. It is a rule lost in the join, not an
  open door.
- Failing test first: `packages/runtime/test/modules/operations.test.tsx` line 327, "has no
  operations any more once the client has no `call` of its own": a quiet operation is sent once from
  a page, then the client is exchanged. On the merged code it failed with
  `probe: expected { name: 'own.start', … } to be null`.
- Repair: the provider asks the client again at each drawing (`canCall`, line 123; `calling`, line
  158). Without it there are no operations, no run for a page, and `createRunFor` starts nothing
  (line 96), also for a block that kept the `run` it was given before. The views of the data layer
  are not touched.

### 2. No fault, tests added: the rights rule of views had no case for what the merge changed

- The merge put views under `mayUse` (`modules/access.ts` line 64), and `docs/DECISIONS.md` says that
  a view with a staff `permission` is therefore none for the tenant app. No test said so.
- Added to `packages/runtime/test/modules/views.test.tsx` (lines 61 to 65 and 313 to 316): a view
  that names no feature, one that asks for a right of the staff, one whose grant is a member every
  object has, one whose grants are all such members. Taking the `permission` line out of `mayUse`
  now fails in views.test.tsx and in operations.test.tsx.

### 3. No fault, test added: the person's own layer cannot make a page ours

- Main's `personal` reaches `RuntimeShared` beside our `preview`. Only the members `personal` and
  `rootOf` are handed on (`AppRuntime.tsx` line 206), so nothing in a layer can say `ours` or bring
  the key. Pinned in operations.test.tsx line 616.

## What was checked and holds

1. One rights rule. Views: feature, grant (a list means any, an empty list nobody), retired, kind,
   and now the staff permission and a missing feature; always a subset of what main allowed alone.
   Operations: our `mayUse` unchanged, and in addition only where the data layer gives `modules`
   (own `call`, tenant, person, features and grants known). Both read the same `me` of the same
   query client and the same catalogue through `clientCatalogue`. Neither side looks at `scope`, the
   portal or a support session in the browser, before or after: the portal's client has no `call`
   (design D14), the server decides the rest. Nothing of main's views is lost (`...there`); the
   second list of empty answers is gone and the hooks of `@erp/blocks` answer in its place.
2. Previews. The three mounts of `AppRuntime` in `packages/builder/src` (`Preview.tsx`,
   `ViewPreview.tsx`, `DocumentPreviewPanel.tsx`) set `preview`; `ProposedPage` draws `Preview`.
   Taking the flag out of `Preview.tsx` or `DocumentPreviewPanel.tsx` fails runtime-knows.test.tsx
   and preview.test.tsx. The second stop is unchanged: `previewApiFor` is the only maker of a preview
   client, with `preview: true`; the document preview draws with the builder's `previewApi`.
   `withoutUnpublished` keeps the client's own `call`.
3. Whose run. `runWorkflow` keeps both: main's look (`ownCache` before the guard, `askFor`, no word
   for the next person) and our guard. Without the guard "ignores a second press" fails; without the
   look both "tells the next person nothing" cases fail. `moduleCall`: first look before the wait,
   second in the tick of the send; without the second look 13 cases fail. Main's `signOuts` guards
   only which page is kept for a sign-in and is no second opinion on whose a call is;
   `endOwnWork` still follows the server's answer to a sign-out, on main for every answer.
4. `ours` and the key are read in `pageOf` alone, from the `RuntimeCtx` and the block runtime of the
   open page; nothing in the merged tree sets `ours`. An `AnswerScreen` spreads the runtime above it
   but has no `modules`, so nothing runs there.
5. Changed tests. module-call.test.ts: main's case with the preview headers is covered by our four
   kinds; its sign-in case calls a view through the preview client and still counts three events;
   "takes a catalogue handed in" is kept under its new name. operations.test.tsx: the `unavailable`
   case now waits for the state instead of reading the first drawing, because a view is `pending`
   until the catalogue is there; it still asserts that nothing is called. cost.test.tsx: our case
   draws `PageView ownTitle`, as `AppRuntime` now does by itself, and asserts all it did.
   i18n.test.ts: the list holds both sides' namespaces and our case of a namespace loaded later.
   No assertion is weaker than on its own side.
6. Frozen files. `node tools/checks/frozen.mjs --reviewed` exits 0. Reviewed:
   - `docs/contracts/configuration.md`: the only frozen file both sides changed. The merged file is
     the base with our 4 changed lines (§2.7 twice, §4.3) and main's 20, neither altered; sha256
     `ec7ccd8c20e9267ae8a1d42eea2fe9642ee621b455e36df8cdef3532fea186bf` stands in
     `tools/contract-frozen.json` and in the merge line of `docs/DECISIONS.md` with the two parents
     `665cbcbd…` and `ba6c4d44…`.
   - From our side, unchanged: `packages/config/test/contract/format.test.ts`,
     `packages/config/test/contract/resolve.test.ts`.
   - From main, unchanged: `docs/contracts/permissions.md`, `docs/contracts/records.md`,
     `docs/contracts/tenancy.md`, `packages/blocks/test/contract/define.test.ts`,
     `packages/config/test/contract/resolve-cases.json`,
     `packages/db/test/contract/client-role.allow.json`,
     `packages/db/test/contract/platform-api.test.ts`,
     `packages/permissions/test/contract/system-importers.allow.json`,
     `packages/permissions/test/contract/system-importers.test.ts`.

Known and left alone, as told: `closePages` and the `then` of `runOperation` (main's new §5.6 does
not reach into it), `readAgain` and views, TBLK3-F1.

Not recorded: the repair has no line in `docs/DECISIONS.md`, because this review changes code and
tests only. The line to add: "TBLK3, review of the merge of main: operations are there only while the
client has a `call` of its own, asked at each drawing; the data layer decides it once for its views."

Rule 7: nothing was copied.

## Files changed

- `packages/runtime/src/render/OperationsProvider.tsx`
- `packages/runtime/test/modules/operations.test.tsx`
- `packages/runtime/test/modules/views.test.tsx`

## Tests run

- `pnpm typecheck`: 65 of 65 tasks.
- `npx biome check` on the three files: clean.
- `pnpm test packages/runtime`: 181 files, 3690 tests passed.
- `pnpm test packages/builder apps/client/test/module-call.test.ts packages/i18n`: 154 files, 4337
  tests passed.
- `pnpm test apps/client`: 145 files, 4771 tests passed.
- `pnpm test packages/config/test/contract` with the preview and action tests: passed.
- Not run, as told: `pnpm verify`, `tblk3.sh`, the browser suites.
