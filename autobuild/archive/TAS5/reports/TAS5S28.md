STATUS: DONE

# TAS5S28: One's own shares, with take back

`/settings/shared` lists what a person shared, says whether the mails went out, and takes a share back. It has an entry in Settings (`assistant.share`, no right), and `/shared/<id>` links to it for the owner.

## Done when

- `pnpm test apps/client/test/shared-list.test.tsx`: `describe('own shares')`, 40 tests passed (all eight states, four of an address, `not_sent`/`partly_sent` unconfirmed, second page and its own error, one call a visit, 5 s / 60 s / hidden / none afterwards, failed round, empty, loading, error, support session, feature off and app host with no request, copy and open, `ar-XB` directions, take back with 0/1/2, unconfirmed, cancel, `NOT_FOUND`, confirmation texts, network and `FORBIDDEN` failures, offline, closed while running, round under way, another user with an answer and with `NOT_FOUND`).
  The hand check asked for: with the app's `queryClient` in place of `ownCache(queryClient)`, the two "somebody else signed in" cases were red (`expected 2 to be 1`: the next one's list was asked twice); the other 38 passed. The file was then restored.
- `pnpm test apps/client/test/shared-screen.test.tsx`: 40 passed, with new cases in `describe('the shared page')` for the link (owner, `screen: null`, read-only; none for a colleague and in a support session).
- `pnpm bundle:report`: `Client shell (entry and static imports), gzip: 349.05 kB (target <= 350 kB)`; `3.65 kB assets/settings.shared-DsAK9VXQ.js` is a lazy file of its own.
- `pnpm test apps/client/test packages/i18n/test packages/runtime/test/share`: 64 files, 1355 tests passed.
- `pnpm test packages/server/test/shell`: 7 files, 104 passed; `entries.test.ts` has 36 tests.
- `pnpm verify`: exit 0 (3162 files passed, 37 skipped; 140903 tests passed, 84 skipped). `typecheck`, `lint` and `check` passed on their own first.

Verify: exit 0 in 4311 s

Rule 14: no package or registry search: the step is a screen over the module's own procedures, from parts already in `@erp/ui` and TanStack Query.

Reuse: `PageFrame`, `useReturnFocus`, `Dialog`, `Badge`, `Button`, `Alert`, `Input`, `loadFresh`, `chunkPending`, `ownCache`, `registerShellEntries`, `inAppHref`, the icon `share-2`, and the texts `sharing:form.ownShares`, `copied`, `notCopied`, `address`. `CopyButton` of the Email page was not reused: its visible texts are the `email` catalog's.

Screens: `/settings/shared` (parts above; rows as cards in the manner of `NavSettingsV2.dc.html`, badges and buttons of `Components.dc.html`); the link in the title row of `/shared/<id>`. The browser test is TAS5S20, and `pnpm test:a11y` was not run by this step.

NOT FROM BLOCKS: /settings/shared: a list over a module's data with row actions, which needs TBLK2, TBLK3 and TBLK5 of part 60

Deviations:
- A share that is gone meanwhile is also said in the status line ("This share is no longer there."). A copy says "Expires <date>", not "Can be opened until". Both are in `docs/DECISIONS.md`.
- No row was needed in `page-data-chunks.test.tsx`; `shell-of.ts` got the entry.

Skipped: none.
