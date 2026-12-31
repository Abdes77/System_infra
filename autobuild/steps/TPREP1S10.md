# TPREP1S10 · The person goes, and a restore does not bring them back

## Outcome

One register knows every eraser of data that is not a record's field, for the erasure of a person that part 12 builds later. What was erased stays erased after a tenant restore: inside the swap a hook removes it again, and a restore without the hook is refused.

## Read

- `autobuild/steps/TPREP1-common.md`; `docs/design/part-50.md` section 4 ("The register of erasers", "After a restore" point 1, "Known limits"); `autobuild/SPEC.md` Q50.124
- `packages/server-admin/src/restore/{replay.ts,intake.ts,knowledge-replay.ts,engine.ts}`, `swap.ts` from "4. records.versions.raise" to the events; `packages/server-admin/src/auth/secret.ts` (why the staff side has no tenant key); `packages/server-admin/test/restore/{guards.test.ts,knowledge-replay.test.ts,support.ts}`
- `packages/server/src/connectors/secret-box.ts` and `parseKeyRing` in `packages/db/src/seal.ts`; `exports` of `packages/server/package.json` (`./knowledge/restore` is the pattern)

## Owns

- `packages/server/src/privacy/erasers.ts` (new) and `privacy/address-hash.ts`; `packages/server/src/checklists/restore.ts` (the few names the staff side may load) with the export `./checklists/restore`
- `packages/server-admin/src/restore/preparation-erasures.ts` (new) with its import in `engine.ts`; one line in `REPLAY_REQUIRED`; the member `at` in the detail of `tenant.restore.applied` in `swap.ts`
- tests: `packages/server/test/privacy/erasers.test.ts`, `packages/server-admin/test/restore/preparation-erasures.test.ts`; the map in `guards.test.ts`

## Do not change

- The order of the swap's steps; the other hooks; `packages/server-admin/src/auth/secret.ts`. The staff side imports neither `@erp/server` whole nor anything that reads `TENANT_SECRETS_KEYS`.

## Interfaces

- `registerPersonEraser({ key, erase(c, { subject, emails }): Promise<{ count: number }> })`, `personErasers()` in the order of registration, `eraseWithAll(c, input)` that runs each and adds up. The form is shared with parts 12, 52 and 54: change no name of it. One line here: `checklists`.
- `eraseHash(tenantId, address): { key: string } | null` in `address-hash.ts`, exported by `erasers.ts` too: HMAC-SHA-256 of the trimmed address in small letters under a key derived per company with HKDF from the first entry of `TENANT_SECRETS_KEYS`, **another `info` than `secret-box.ts` uses**, the text `<kid>:<hex>`. `matchesHash(tenantId, address, stored)`: `true`, `false` or `'key_gone'`. Without the variable `null`, and nothing throws.
- `eraseWithAll` writes one row `address` in `preparation_erasures` per address given, **each time** (the time is in the key, S02): an address erased, rightly entered again and erased again has two rows, and a restore to between them finds the later one; without a key none, and its audit entry says `addresses: 'not_kept'`.
- The hook `preparation.erasures`: a list of handlers per kind of id, today only `checklist` with the core of S09. It reads rows whose `at` is later than the restore point **less one minute**, and leaves the row's own time as it is, so that a second restore finds it again. It uses the core of S09, so the rows of `checklist_reports` the restore brought back and their files go too. It runs after the raise of versions as `erp_admin`, needs no key and no feature. Rows `address` are not its business (S10b).
- `at` in the detail: the restore point as an ISO time, ids and counts only as today.

## Done when

- `pnpm test packages/server/test/privacy packages/server-admin/test/restore packages/server/test/isolation/tenant-restore.test.ts packages/server/test/checklists/erase.test.ts` passes
- erased, restored to before it: still erased, its unlocked reports and their files too, and `checklist.erased` raised by the hook is delivered; removed for its age, restored: it is back
- a checklist made after the erasure and before the restore point stays; an erasure in the minute before the point is repeated; an address erased on day 1 and again on day 5, restored to day 3: the row of day 5 is read
- the hook works in a process without `TENANT_SECRETS_KEYS`; a run without the hook is refused with `replay_missing:preparation.erasures`
- an address hashed under an older key of the ring matches; one whose key is gone says so; no row, log or audit entry holds an address
- the import graph of the staff side's hook holds no `auth/`, no Stripe and not `packages/server/src/index.ts` (a bundle test)
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; the report has `Verify: exit 0`

## Out of scope

- The handler after the restore and the matchers (S10b); `privacy.eraseRecord` (T12I); places and partners (TPREP5, TPREP7).

**Owed on Fable**: the review of an erased checklist that must not come back. The line names the commits of TPREP1S10b too (`--grep '^TPREP1S10'` finds both): the way back after a restore is one subject.

## Corrections after the merge of main

Read in the code on 31 December 2026, at main ac70546eec, which is merged into this branch since. Where a line here differs from the brief above, this section wins; `main:` in a path means the merged code. Nothing here changes what is required.

- `REPLAY_REQUIRED` is a map table -> hook name (main:packages/server-admin/src/restore/replay.ts): the line is `preparation_erasures: 'preparation.erasures'`. The exact map is pinned at main:packages/server-admin/test/restore/guards.test.ts:571.
- Hook import: beside main:packages/server-admin/src/restore/engine.ts:62-63 (`./intake.ts`, `./knowledge-replay.ts`).
- `at`: into `const detail` of main:packages/server-admin/src/restore/swap.ts:728 **only**. The event carries the same object, so S10b gets it. Do not put it into `reportSwap`: new in main, `apps/admin/test/tenant-restore-start.test.tsx:349-370` (TUI19) pins the keys of `reportSwap`, of `emptyCount` (`restore/count.ts`) and of `ACCESS_LISTS`, and other cases there read `restore/deleted.ts`, `review.ts`, `errors.ts`, `explain.ts`. While working run also `apps/admin/test/tenant-restore-start.test.tsx`; the full verify has it anyway.
- `replay_missing:preparation.erasures` needs no text: the staff page has words for `replay_missing` with whatever follows the colon (main:apps/admin/src/views/care/restore/run/why.ts).
- There is a reusable-looking `forgetPersonal` / `forgetPersonalIn` (main:packages/server/src/personal/forget.ts:111, 130), kept for T12I. "One line here: `checklists`" stays; do not register it.
- S06 added `checklist_reopenings` (5009) with text a person typed and `reopened_by`: the restore must not bring its rows back for an erased checklist, and what is done to the other columns that name a person is done to it.
