# TPREP1S10 · The person goes, and a restore does not bring them back

## Outcome

One register knows every eraser of data that is not a record's field, for the erasure of a person that part 12 builds later. What was erased stays erased after a tenant restore: inside the swap a hook removes it again, and a restore without the hook is refused.

## First of all: this step is built (1 January 2027)

The draft named below was applied, repaired and tested in part; the code is on the branch. Do not apply it again. Read `autobuild/handoff/TPREP1/S10-as-built.md`: what is left is the full verify, the count baseline and the report. Look through the code once before the verify.

## Begin here: a draft exists, nothing of it was ever run

Another agent wrote this step ahead in a second work copy, by reading only, on S09 as built: `git apply --3way autobuild/failed/TPREP1S10-ahead.patch`. It is a draft, not a finished step. Read it against this brief and the design, repair it, run everything the brief names, and judge its decisions: those you keep become `Decision:` lines. S09's review may have changed the code since: the code in the tree wins.

**Decided by the track session (1 January 2027):**

1. `eraseWithAll` writes one audit row `person.erase` on the person's record, as in the draft: ids, the count of each eraser, `addresses` as a number or `not_kept`. Never an address and never a hash.
2. A malformed `TENANT_SECRETS_KEYS` counts as missing in `address-hash.ts`, as in the draft: an erasure a person asked for does not fail because of it, and its audit row says `not_kept`. Prove both: the erasure goes through with a malformed value, and the audit row says so.

S09's review added four race tests to `packages/server/test/checklists/erase.test.ts` and `gone.test.ts`; their names go into the count baseline with this step. It also made `tools/checks/checklist-erase-mark.mjs` stricter: run `--only check` early.

Its notes, as written then:

> Nothing was tested: no test, typecheck, lint, check, build or database command was run. The patch is made on "S09 as built, second work copy".
> ### Decisions the brief left open
> - The reading of the rows (later than the point less one minute, oldest first) is `erasuresSince(tx, kind, point)` in `checklists/restore.ts`: the hook uses it for `checklist`, S10b can use it for `address`.
> - `at` is read as text with microseconds and handed on as text. A `Date` would cut it off and the core would write a second row.
> - Audit reason of the hook: `restored`; actor: nobody, `requestId` the run's id, as the swap's own entry. Reason of the eraser `checklists`: `person_erased`.
> - `eraseWithAll` writes one audit row `person.erase` on the person's record: type and record id, count per eraser, `addresses` (a number or `not_kept`). It raises no event. Blank addresses are left out, one written twice in a call counts once.
> - `info` of the hash: `erased-address:<tenant id>`, with the salt of `secret-box.ts`. The ring is parsed with `parseKeyRing`; nothing imports `secret-box.ts`.
> - A malformed `TENANT_SECRETS_KEYS` counts as missing (`null`, `not_kept`, `key_gone`), where the secret box throws: an erasure must not fail for it. An empty tenant id or address is a `TypeError`, as in the secret box, but only when there is a key.
> - `privacy/erasers.ts` is not exported from `packages/server/src/index.ts`: nobody outside calls it before T12I.
> - `at` stands in the `detail` of the swap only, not in `reportSwap`.
> - No new procedure, table or job, so no K1 input, K2 case, text or assistant row. That another workspace is untouched is asserted in the new restore test.
> ### Files changed outside "Owns"
> - Seven existing tests pin the list of hooks; `preparation.erasures` was added after `knowledge.audience`: `restore/{imports,swap,voice,knowledge-replay}.test.ts`, `test/totals-lifecycle.test.ts` (server-admin), `tools/tenant-restore/test/cli.test.ts`, and the map in `guards.test.ts`. No test was renamed (count baseline), so the title in `cli.test.ts` still names two hooks.
> - `docs/ARCHITECTURE.md` is not touched (S16 has it); its list of `REPLAY_REQUIRED` near line 4109 now lacks one entry.
> ### Unsure
> - The new restore test drives the office of the checklist tests (five members, signed in) through two real restores. I read no reason for a refusal, but the access review and its time (limits 120 s a run, 180 s the setup) are unproven.
> - It expects `checklist.erased` for three ids: the one erased before the capture is still pending at the point, so its event stays and is delivered too.
> - The bundle test expects no `TENANT_SECRETS_KEYS` in the output. In `packages/db/src` the name stands only in a comment, which esbuild should drop.
> - The hook runs the core once for each erased id, about ten statements each, also when nothing came back. Fine for tens or hundreds; thousands since the point would lengthen the swap.
> - Formatting and import order were done by eye: run Biome first.
> ### Commands for the builder
> - `pnpm test packages/server/test/privacy packages/server-admin/test/restore packages/server/test/isolation/tenant-restore.test.ts packages/server/test/checklists/erase.test.ts`
> - `pnpm test packages/server-admin/test/totals-lifecycle.test.ts tools/tenant-restore/test/cli.test.ts apps/admin/test/tenant-restore-start.test.tsx`
> - `node tools/verify.mjs --only typecheck`, then `--only lint`, then `--only check`
> - `node autobuild/steps/tprep1-checks.mjs verify TPREP1S10`, then `wait TPREP1S10` until it ends; the count baseline after it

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

## Corrections after the second merge of main (76bcacd23a)

Read in the code on 31 December 2026. Where a line here differs from what stands above, this section wins.

- `const detail` of the swap: old `swap.ts:728`, new `packages/server-admin/src/restore/swap.ts:737`; the `reportSwap` it must stay out of is at `:813`.
- The swap now takes only what `tenant_fn.rule_of_restore` lets through (migrations 3811 to 3815). Nothing to do: the checklist tables are of kind `restore`, which is replaced also with a trigger (`packages/db/test/restore/rule.test.ts:456-457`); `preparation_erasures` is `keep` without a trigger, which needs nothing (`:454`). **Never put a trigger on `preparation_erasures`**: a `keep` table with one must be refused by name in that function (`:134`).
