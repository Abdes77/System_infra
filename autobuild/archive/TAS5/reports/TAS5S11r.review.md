No changes needed.

Nothing under `packages/`, `docs/` or `tools/` was changed by this review, so no full `pnpm verify` was run again. The full run is the
builder's (`Verify: exit 0 in 2923 s`, `autobuild/reports/TAS5S11r.md`); I did not repeat it.

## Frozen file changed by the step

- `docs/contracts/permissions.md`: clause 5.7 is new and is word for word the text of the brief (compared by script). No other clause
  changed, and no file under `packages/*/test/contract`. The hash in `tools/contract-frozen.json` and in the `- CONTRACT` line of
  `docs/DECISIONS.md` is that of the file. The clause was compared with `literalStays`, `cutValues` and `takeOut` of
  `packages/server/src/assistant/screens.ts`: what it says stays, stays, and everything else in a filter takes the block, or the entry of a
  calendar, along. The record line says why it differs from design section 6 and from the number 5.6.

## What was checked by reading

- **Who may open.** The handler reads `tenantContext`, so no API key and no portal session; `openableShare` gives null for an unknown id, no
  UUID, a copy, a link that expired or was taken back, and an owner who is no member now, and reads only this tenant's rows. Every one of
  these is the same `NotFoundError` as `assistant.screens` off.
- **What they get.** `openShared` hands the viewer's own configuration, policy and store to `trimScreen`, with `dropText` for everybody but
  the owner. A wrong shape is `null` and 1; an error of the store is thrown on. The name comes from `listPeople`, never an address.
- **Preview.** Grants, schema and policy come from the published version, and a preview as roles does not widen the policy; the tests show
  the same parts and number with and without the header, after showing that the header is honoured.
- **The note.** Awaited, after the cut, not for the owner; a failure is logged with the share's id and the error's code or name, no message.
- **`sharedRevoke`.** `core` and `lockExempt`; still the caller's own shares only, still refused to a support session and a preview.
  `LOCK_EXEMPT_FEATURES` does not get `assistant.share`; `share`, `sharedGet` and `sharedList` are not freed.
- **Tests.** They go through `testApp()`, count what the brief asks (31, 3, 4, 6 and 11) and assert bodies, database rows, audit rows and
  events. The mocked module in `shared-get-between.test.ts` wraps the real function. The one test turned to its opposite (taking back
  without the feature) is what the brief orders.
- **Documents.** The row in `docs/ARCHITECTURE.md`, the comments and the lines in `docs/DECISIONS.md` say what the code does. No file was
  copied from elsewhere, so `THIRD_PARTY.md` needs no row. No protected path was changed.

## Commands run

- `pnpm test` on `shared-get.test.ts`, `shared-get-between.test.ts` and `procedures.test.ts` of `packages/server/test/share`: 3 files, 67
  tests passed.
- `pnpm test packages/api-contract/test packages/server/test/billing-stage packages/server/test/api-keys`: exit 0, 28 files, 473 passed, 1
  skipped.
- `node tools/checks/frozen.mjs`: `frozen ok: 54 frozen files match the manifest`.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- `pnpm kpi:k1 --gate`: exit 0, 0 leaks, 3856 cases, 310 of 310 tenant procedures. `pnpm kpi:k2 --gate`: exit 0, 23830 of 23830.
  `autobuild/kpi.json` is unchanged by these runs.
