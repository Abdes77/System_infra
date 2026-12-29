# TAS5S28 review: One's own shares, with take back

Two problems found, both in `apps/client/src/views/settings/shared.tsx`, both fixed. Each fix has a test that was red with the builder's file and is green now.

1. **A failed take back could go unread (medium).** Take back pressed for share A, the confirmation closed while the call ran, share B's confirmation opened, then A's call failed. The failure was put in the status line behind B's dialog, and pressing "Take back" for B cleared it. The page then said only "Taken back." while A's link might still work.
   Now the failure of a share stays in the status line until that share is asked about again, whatever comes of another one. Test: `a failure that comes while the next share is asked about is still said after that one`.
2. **A link that was taken back still said "Can be opened until <date>" (low).** It stood next to the badge "Taken back". It now says "Expires <date>", the text a copy has already. Test: the case `taken_back` of `says the state %s in words, and offers what it allows`.

Also changed: one line in `docs/DECISIONS.md` for these two choices. No frozen contract file, no path of the "not allowed" list and no catalog text was changed.

## Checked

- `packages/server/test/shell/entries.test.ts`, line by line: every row that was there keeps its entries and their order and gains at most `shared`, between `voice` and `device`. The two new rows are right.
- `screens-shared.ts`: only the call of `registerShellEntries`, its comment and its import were added.
- The contract and `publicState` against the page: eight states, four of an address, the unconfirmed badge, Copy and Open for every link that has not ended.
- The reading: one call at a visit, the rounds, hidden, a failed round, "Show more" together with a round or a take back.
- The take back: every cache access goes through `ownCache`, a round under way is cancelled before the row changes. The shell is keyed by the user, so an open confirmation does not survive a change of user.
- The hand check with the plain `queryClient` in place of `ownCache(queryClient)`, done again: the two "somebody else signed in" cases are red (`expected 2 to be 1`), the other 39 pass. The file was restored and compared.
- `/shared/<id>`: the link for the owner, also with `screen: null` and in a read-only workspace; none for a colleague or in a support session.

## Known, not changed

- Two failures of the same kind are said once, and the sentence does not name the share: the brief fixes the words. The badges of the rows tell them apart.
- When the only share is gone meanwhile (`NOT_FOUND`), the empty state replaces the page's content, so "This share is no longer there." is not seen.
- `pnpm test:a11y` and a browser test were not run for this page: the browser test is TAS5S20.

## Commands

- `pnpm test apps/client/test/shared-list.test.tsx apps/client/test/shared-screen.test.tsx`: 81 passed (41 and 40).
- `pnpm test apps/client/test packages/i18n/test packages/runtime/test/share`: 64 files, 1356 passed.
- `pnpm test packages/server/test/shell`: 7 files, 104 passed.
- `pnpm bundle:report`: client shell 349.05 kB (target 350); `settings.shared-Xh_SdzR0.js` 3.7 kB, a lazy file of its own.
- `typecheck`, `lint` and `check` of `tools/verify.mjs`: exit 0 each.
- `pnpm verify`: 3162 files passed, 37 skipped; 140904 tests passed, 84 skipped.

Verify: exit 0 in 4416 s
