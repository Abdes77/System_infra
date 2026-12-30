# Review of TSI1S10a: the page Automations

## Found and changed

1. **Medium, race in `switches.tsx` (`AllSwitches`).** Whoever turned "Nothing new is tried" and at once "Use the version of
   the code" lost the question: the end of the first change closed it. Now a change closes only the question it was asked in.
   New test "the question while another switch is still being saved"; it fails with the old code.
2. **Medium, sentences that were not true** (`admin.automations`).
   - The introduction promised "how to stop one". No switch stops an automation; the base switch takes it back to the version of the code.
     The sentence now says that.
   - The help of "Nothing new is tried" said that runs keep the version in use. `freeze` does not stop a release from bringing
     a new version of the code (decision P8). The help now says so, and that the automation goes on working.
3. **Medium, one tenant's switches for who may only read (`TenantCard`).** An automation was shown as "off" with no hint when
   the switch of all, of the automation or of the whole tenant holds it on. Now it says so beside it, with the same words
   as the drawer (one hook, `useWiderNotes`). The read-only test asserts both notes.
4. **Low, `stale` in the card "All automations".** The shared text says "What you typed is still here", but the card keeps
   nothing: the switch shows what somebody else has set. The card has a text of its own (`automations.staleAll`). The
   assertion of the existing test named the shared text, which was wrong for the card, so it now names the new one. The drawer
   keeps what was typed and keeps the shared text.
5. **Low, tenant search.** Only the first 20 matches were listed, without a word. Now a line says that more match
   (`automations.tenant.more`), with a test.

`ar-XB.json` was generated again with `pnpm i18n:test-language`. No frozen file changed, no file was copied, no dependency added.

## Checked

- `node autobuild/steps/tsi1-checks.mjs tests apps/admin/test/automations-page.test.tsx apps/admin/test/shell-navigation.test.tsx apps/admin/test/staff-catalog.test.ts`: 67 passed, `tsi1 tests ok`.
- `node autobuild/steps/tsi1-checks.mjs static`: typecheck, lint and check exit 0. `pnpm --filter @erp/admin build`: exit 0.
- `pnpm exec vitest run apps/admin packages/i18n`: 149 passed.
- Not run: the full `pnpm verify` (TSI1-common, "Reviewers"). The stamp of the builder's full run is of the code before this review.
- The built page in Chromium with a stubbed API, as a manager, at 390 and 1280 px: at 390 px the page does not scroll
  sideways; every button, link, field and menu entry of the page and the drawer is at least 44 px high; after Escape in the tenant
  drawer the focus is back on the menu button. Smaller are the shell's sidebar button (28 px) and user menu (40 px), which are TUI01's.
  The read-only view was not looked at in the browser.
- Read against the server: the fields per scope, `rev`, key `''`, `NOT_FOUND` of a tenant that is not active, the event
  names and codes, `replacedAt` (set at registration).

## Left as it is

- The events say that a switch was changed, not which one or to what: the answer of `automations.events` does not carry it
  (the database has it in `detail`). Changing the procedure is outside this step.
- The link to `/automations/<key>/<number>` leads to the not-found page until S10b.
- Names and keys in the list may break in the middle of a word (`break-all`). Today's one name fits.
