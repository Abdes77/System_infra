# T13A merge review: origin/main into claude/final-build-t13a

Independent review (docs/REQUIREMENTS.md section 12) of the merge commit 29f0183e and its repairs
0fb45f6e and 8e1c73b8. Read: `git show --remerge-diff 29f0183e`, the diffs of the merge against
both parents for the server, contract, db, runtime and client files, and both repair commits.

Frozen contract file changed by the merge: `docs/contracts/permissions.md`. Its record line in
`docs/DECISIONS.md` is a merge line (`merge of: 27df9f57…, 67bbd584…`). Checked: the two parent
hashes are the file at 29f0183e^1 (this track's §5.3) and 29f0183e^2 (main's §1.2, §2.8, §2.9,
§2.10 and the Deviations line); the merged file (sha256 bd2e96d3…) is exactly the union of both,
and the two sets of clauses do not touch each other (§5.3 speaks of `getMany` and the device copy;
main's clauses of grants and preview policies), so the file is consistent. Per docs/HOWTO.md "How
to change a frozen contract" item 3 a merge line needs no clause and no review report;
`node tools/checks/frozen.mjs --reviewed` passes with it as it is, so the line is unchanged.

## Findings

1. **Medium (tenant data on devices, design part 13, 2.7): a preview request with main's new header
   value got a device key.** `deviceMode` treated only `x-config-preview: 1` as a preview. Main
   added a second value, `live` (configuration.md §8.3; honoured for a holder of `config.publish`,
   whose preview is the whole draft), and the preview as roles, which rides on one of the two
   values. `device.open` with `x-config-preview: live` therefore answered `mode: 'device'`, a key,
   a store id and type digests computed from the preview's access, where 2.7 says a preview request
   never gets a key. No current client sends `device.open` through a preview client, so this was
   a server-side rule gap rather than a live leak. **Fixed:** `packages/server/src/device/mode.ts`
   treats both `PREVIEW_VALUES` (`1`, `live`) as a preview, honoured or not; anything else (for
   example `0`) is still no preview, as before. **Tests:** `packages/server/test/device/mode.test.ts`
   (new case: `live`, and `1` with `x-config-preview-roles`) and
   `packages/server/test/device/open.test.ts` "T13A 4" (admin and viewer with `live` get no key).
   Both failed without the fix (seen: `mode: "device"` and a key came back) and pass with it.

2. **Low (security documentation, checks): the merge moved the eight "Device copy (track T13A)"
   rows of `docs/THREAT_MODEL.md` out of the boundary table** into the table of the client role's
   functions (T01AS23, five columns), where they were malformed and where
   `node tools/checks/findings.mjs --schema` no longer reads them. Put back in the boundary table,
   that check failed on them, because their proof cells mixed paths with notes ("(T13A 4)", "the
   row …"). **Fixed:** the rows are back at the end of the boundary table; each proof cell lists
   test paths only (the row that pointed to another row now lists that row's two test files); the
   case names moved into the control cell; the preview row names both header values.
   `findings.mjs --schema` passes.

## Checked, no change needed

- `packages/server/src/procedures/me.ts`: `buildMe` is main's `me.get` body verbatim (user, tenant,
  held roles, the published grants, features, permissionsVersion, configVersion, billingAlert,
  `locked` = shut, `stage`, `readOnlyAt`, `shutAt`, `support`), with nothing extra; `me.get` adds
  only the first-open funnel record. `device.open` returns `buildMe(ctx)` in both modes, and
  open.test.ts compares it with `me.get` per member (`toEqual`).
- `packages/server/src/middleware/rpc.ts`: main's error-reporting interceptor, `reportable`,
  `stageRefusal`, `holdsAnyGrant` and `noGrants()` are all present unchanged; the T13A `noStore`
  wraps the whole stage, so handler answers, 500s from handlers and every refusal of the stage are
  `no-store`. `packages/server/src/app.ts` equals main plus the `/api/rpc/` `no-store` in the first
  middleware's after-part, which covers refusals before the stage (origin, body limit, build check,
  host, settings refusal) and `onError` 500s. All covered by open.test.ts cases.
- `packages/server/src/procedures/device.ts`: `checkIds` re-raises a store failure as a new `Error`
  with a fixed text, the error's `name` and a 5-character SQLSTATE only, no message, stack or
  cause; no other thrown error carries index data (`openIndex` returns null on any failure,
  `index_too_large` is a 422 contract error and not reported). Nothing logs. The open.test.ts case
  "a 500 inside device.open names neither the key, the store id nor the index, anywhere" checks
  the answer, console, reporter and audit/outbox. `effect`: `open` and `settingsGet` are `read`,
  `settingsSet` is `change`; none is `lockExempt`, so in `restricted` the two reads answer and the
  write is `TENANT_READ_ONLY`, and in `shut` all three are `TENANT_LOCKED` (right: `device.open`
  returns record rows). The client keeps the profile on `TENANT_LOCKED` and shows the locked
  layout. The generic stage matrix (`packages/server/test/billing-stage/matrix.test.ts`, all
  features on) covers the three procedures.
- Isolation: `device_settings` sits beside main's tenant tables in the schema, `tenant-rows.ts` and
  `client-role.extras.json`; `1300_device_settings.sql` keys on `tenant_id`, calls
  `tenant_fn.protect`, and has no SECURITY DEFINER function (no other `13*.sql` migration exists).
  Main's `erp_dispatch` role gets no default privileges on schema `tenant`. Settings need the grant
  `customize` and the feature `device.copy`; support sessions get `memory` (open.test.ts T13A 4).
  K1: 23 of 23 tables, 54 of 54 procedures.
- Client: `apps/client/src/views/home.tsx` reads `configQuery()` from the app's `queryClient`
  (cleared at sign-out, the same per-user configuration the router loader and the device copy
  seed); `apps/client/src/api.ts` `signOut` still clears the cache, emits `signed-out` and wipes
  every device copy (bounded), and every `UNAUTHENTICATED` answer wipes too, beside main's
  `read-only-refused` event and preview clients; `apps/client/src/views/shell.tsx` still takes the
  boot only through `useDeviceBoot(me.data)` → `deviceBootFor`, which matches tenant and user ids.
- Repairs 0fb45f6e (e2e hosts through `tenantHost()`) and 8e1c73b8 (readings, floors, decision
  lines): no behaviour change. The runtime and client test fixture changes only add main's five
  `config.*` grant keys; the `warmApp` test change follows main's rule that a held role's home page
  opens by itself and adds a case; no test was weakened.
- THIRD_PARTY: the merge adds main's own rows only; nothing copied by the repairs.

## Changes made

- `packages/server/src/device/mode.ts`: both preview header values give `memory`.
- `packages/server/test/device/mode.test.ts`, `packages/server/test/device/open.test.ts`: the
  tests of finding 1.
- `docs/THREAT_MODEL.md`: finding 2.
- `docs/DECISIONS.md`: one line at the end recording both.

## Commands and exit codes

- `pnpm test packages/server/test/device/mode.test.ts packages/server/test/device/open.test.ts`
  against the code without the fix: exit 1, 2 failed (the new cases), as expected.
- `pnpm test packages/server/test/device apps/client`: exit 0, 16 files, 160 tests passed.
- `pnpm verify`: first run exit 1 on `packages/permissions/test/org/units.test.ts` (main's suite: a
  30 s timeout and a deadlock in its `purgeTenant` clean-up under the full run's load; it passes
  alone, 46 of 46, exit 0, and touches no file of this merge); second run exit 0 (`verify: ok`).
- `pnpm kpi:k1 --gate`: exit 0; 0 leaks, 802 cases, tenant tables 23 of 23, procedures 54 of 54,
  jobs 5 of 5.
- `pnpm kpi:k2 --gate`: exit 0; 100%, 6627 of 6627.
- `node tools/checks/frozen.mjs --reviewed`: exit 0; 52 frozen files match and are reviewed.
- `node tools/checks/findings.mjs --schema`: exit 0.
