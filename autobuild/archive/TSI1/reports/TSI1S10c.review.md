# Review of TSI1S10c (and of the page of TSI1S10b)

## Found and changed

1. **Medium, sentences that were not true** (`apps/admin/src/routes/automations/version.tsx`, S10b). While "Use the version of
   the code" is on for all or for the automation, every run uses the version of the code. The version page did not say so, and
   putting a version back still promised "It holds from the next run on", in the question and after it. Staff could think
   that a repair works when no run uses it. Now "About this version" has a note, and the question and the message say that runs use the version
   only when the switch is off. Four texts in `admin.automations` (`detail.switched`, `putting.textSwitched`,
   `putting.textNoneSwitched`, `putting.doneSwitched`); `ar-XB.json` generated again. New test "does not say that it holds
   while every run uses the version of the code"; the variant with no version in use (`textNoneSwitched`) has no test.

No frozen file changed, no file copied, no dependency added.

## Checked

- `tsi1-checks.mjs browser TSI1S10c`: exit 0, 18.7 s of 60 (journey 6.6, scan 12.1), after the change; it renewed the stamp.
- `tsi1-checks.mjs tests` with the three files of S10b: 91 passed. `tsi1-checks.mjs static`: typecheck, lint, check exit 0.
- `pnpm exec vitest run apps/admin packages/i18n`: 176 passed. `pnpm --filter @erp/admin build`: exit 0.
- Not run: the full `pnpm verify` and the whole accessibility suite (TSI1-common, "Reviewers"). Product code changed here, and
  no full run covers that change.
- The version page with the switch on, by a temporary spec (removed): pictures at 1600 and 390 px, and `scanEverywhere` with
  the put-back question open: no finding. The list and the write drawer were not looked at in pictures again.
- The journey against its brief: each act is asserted on what the page shows. The `finally` puts the version and the switches
  back through the staff API. Support is refused on both addresses and has no entry in the menu.
- The helper in `e2e/db.ts`: real base and hashes. One worker and a fresh database per run, so the two files do not meet.
- `e2e/plan-pages.ts` leaves the header of the shared frame out of the 44 px measure. This makes the helper measure less. The
  same lines are in commit `49e3c103a` (TUI19S05a), and only the new scan uses the helper on this branch. Accepted: the header
  belongs to TUI01, and axe still reads it.
- Screen reader, from the accessibility tree: heading 1 with name and version, a heading 2 per region, a heading 3 per part; the
  state as term and definition; "Before (version 1, in use)" and "After (version 2, this one)" in words. The open version is in
  heading 1 and has `aria-current` in the list (component test). A refused part is invalid, described by its problem and
  has the focus (journey).

## Left as it is

- The reason's help says "1 to 500 characters" under the label "at least 3 characters": it is fixed in `page-parts.tsx`, which
  both briefs freeze. A shorter reason is refused in words.
- The region "Versions" holds a table box with the same name, so it is heard twice (`TableBox` needs a label).
- After a link to another version the focus is not moved to the new title; no page of the admin app does that. For TUI01.
- For S13: the three controls of the admin header stay under 44 px on a phone (builder's report, for TUI01).
