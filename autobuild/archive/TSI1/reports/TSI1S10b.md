STATUS: DONE

The page `/automations/<key>/<number>` of the admin app is built: `apps/admin/src/routes/automations/version.tsx` (head,
facts, versions, put back), `parts.tsx` (parts and differences), `write.tsx` (the drawer), additions to `queries.ts`, the
route in `router.tsx`, `admin.automations` in the catalog (`ar-XB.json` written again) and
`apps/admin/test/automations-version.test.tsx`.

## Done when

1. `node autobuild/steps/tsi1-checks.mjs tests apps/admin/test/automations-version.test.tsx apps/admin/test/automations-page.test.tsx apps/admin/test/staff-catalog.test.ts`
   -> `90 tests passed in 3 files`, `tsi1 tests ok`.
2. The test draws the page with the real catalog and a stand-in API: loading; failed with "Try again"; not found (unknown
   number, no number, 0, a key the server refuses); no permission (nothing asked for); read only; a version in use, a kept,
   a returned and a written one; all five kinds of part shown and edited; refused parts at their fields; put back with a
   reason, a too short one, the second question (from the state and from `needs_confirm`), `stale` with the reason kept and
   the new `rev`; keyboard paths for retry, "Show more", the drawer, discard, put back and focus return.
3. Every code of `checkContent`: the test "every code checkContent can answer has a sentence" takes the codes from
   `packages/automations/test/cases/contents.json` (part of the run in 1).
4. `pnpm --filter @erp/admin build` -> `built in 1.20s` (the chunk size warning is not new in kind).
5. `node autobuild/steps/tsi1-checks.mjs static` -> `node tools/verify.mjs --only typecheck`, `--only lint` and
   `--only check` each exit 0. `pnpm exec vitest run apps/admin packages/i18n` -> 13 files, 175 tests passed.
   `node autobuild/steps/tsi1-checks.mjs full TSI1S10b` -> 1964 files passed (28 skipped), 78976 tests passed, 52 skipped:

Verify: exit 0 in 1988 s

Not run: the page was not looked at in a real browser; browser and accessibility tests are TSI1S10c's.

Existing code: built from `views/page-parts.tsx`, `@erp/ui` and the files of S10a. No diff library (brief). Nothing generic
to search for outside; no dependency added.

## Deviations

- "Put this version back" is also offered for a `ready` version that staff set aside, because the server allows it
  (contract TSI1 section F); the brief names `kept` and `returned` only.
- `events.tsx` of S10a: `useEventWords` is now exported, so the second question uses the same words as the event list.
- "The event that sent it back": no build writes such an event yet. The page shows the newest event of that key and number
  that has a `code`, else the newest one, else says that there is none. The step that sends versions back (TSI3) must write
  its event so that `events({ key, number })` answers it (`number` = the version sent back), or this choice is changed.
- No buttons when this build has no definition of the automation (`inCode` false): the server would refuse both.
- The reason's minimum of 3: `ConfirmDialog` allows 1, so the page refuses a shorter one in the dialog without sending. The
  label says "at least 3 characters"; the fixed help line of `page-parts.tsx` still says "1 to 500".
- A list part is edited as one text field per item, with "Add an item" and "Remove", so an item with a line break stays one.
- Writing what is a version already says "Version N already has these parts. Nothing new was written."
- No line in `docs/DECISIONS.md`: TSI1-common gives the documents to S14.

## For the documents

- Staff page `/automations/<key>/<number>` (TSI1S10b): parts, differences to the version in use, versions, write a version,
  put one back with a reason.
- The choices under "Deviations" about the sending-back event and `ready` versions set aside.

## Skipped

None.
