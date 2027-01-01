Changed: apps/client/src/views/login-password.tsx, apps/client/test/login-password.test.tsx, docs/DECISIONS.md

Review of merge b8613e4c03 (e7f918cfc4, TUI01 part B, with ac70546eec, main; merge base 44b7b2e62c) and of commit 63d5ae95f8 (a test only), done without having seen the work. Nothing is committed; the changes are in the working tree.

## Verdict for sign-in and permissions

**Approved, with the repair of finding 1 in the working tree.** No way was found by which the join lets a person in, hands a page, a form or an answer of one person to the next, keeps something after a sign-out, sends the browser to an address somebody steered, or tells a stranger whether an address has an account. Every page main brought stands under a guard. The one finding is low and repaired; it let nobody read or do anything.

Frozen contract files: neither the merge by hand nor this review changed one. Nothing is copied from elsewhere; `THIRD_PARTY.md` needs no row.

## Findings

1. **Low, repaired. The first repair of the merge missed one link.** In the staff workspace's own app (`kind: 'workspace'`) the sign-in form offers no link to the platform address any more, because the platform knows no workspace by that app's address. The page `/login/password` still did: where the address takes no password it showed "Set your password on <platform>" with this app's address as the workspace to come back to. The person would have set a password there and then read that the address was not found. Nobody got in anywhere by it.
   - Now: in such an app the page says "Passwords are not used here." and leads back, as the platform's own page does (`linksToPlatform` in `login-password.tsx`). No new text.
   - Test: `an app of another address without passwords has no link to the platform, says so and leads back` (`login-password.test.tsx`). It fails with the repair taken out (run once: 1 failed, `expected '...Here you do not ...' to contain 'Passwords are not used here.'`; restored).
   - The first load is not touched in substance: the page is a late chunk and `app-kind.ts` is in the first load already. See the line `Shell:` below.

2. **No change, for the record.**
   - Main's sentence under the card in the staff workspace's app begins "Sign in here with the code we email you", also where that workspace accepts a password and the form offers it. MERGE_B4.md says so. Two texts that do not fully agree; nothing is refused or lost.
   - `list` and `get` of the chat's runner are also made after a press (opening a kept conversation, "Check again"). Between the two factors such a press now waits and is answered after the rest, instead of being refused with the message of a press. It loses nothing and asks nothing in another person's name.
   - `SIGNIN_REQUIRED` reaches a Confirm only from the session stage, before the procedure runs (`middleware/session.ts`); the procedures that ask for a fresh sign-in inside their work (payments, API keys, the rules of signing in) are not reached by a proposal. So "did nothing" is true.

## The three repairs of MERGE_B4.md

Each new test was made to fail once by taking its repair out, then restored:

| repair | taken out | result |
| --- | --- | --- |
| no links in the workspace app (`offered`, `sign-in-form.tsx`) | `linksToPlatform()` replaced by `true` | `a workspace app has 0 links ...`: 1 failed |
| the chat's reads wait (`historyMembers`) | `whenAwake` removed | `the runner's "list" / "get" waits ...`: 2 failed (`called 1 times`) |
| ... and are not made for the next person | `askFor` removed | the same two: 2 failed (`promise resolved ... instead of rejecting`) |
| `SIGNIN_REQUIRED` leaves the proposal open (`decisions.ts`) | the code removed from `STAYS_OPEN` | `a locked workspace, a session that ended or a sign-in too weak ...`: 1 failed |

Callers followed:
- `linksToPlatform` gates `offered`, the one place that decides which platform methods the form draws; the form is drawn by `/login`, the invitation's page and the window to sign in again, so all three are covered. `platformLink` and `platformHref` have no other caller. The only other link of a workspace to the platform was that of finding 1. `accountHref` is used on the platform address only.
- `historyMembers` is made in one place (`MeGate`); `list` is called by `useConversations`, `get` by `useConversation` (opening, after an answer, the timer of `useHours`, "Check again"). `whenAwake` marks the read in the tick of the call, so the interceptor of `api.ts` takes it for a read the page makes by itself; `askFor` checks the person before the call and after the answer. A read that waited when nobody is signed in afterwards ends as `UNAUTHENTICATED` without a request.
- `STAYS_OPEN` is read by `isRefusal`, `standingOf` and `codeNote`; the new code behaves as `UNAUTHENTICATED` in each.

## Timers, polls and direct reads of main between two factors

- TUI16: the only timer is `useHours` (the hour of a proposal), which reads through `get`; the chat has no other read outside the query client. A question, Confirm and Dismiss are presses.
- TUI19 in the client: `app.tsx`, `app-kind.ts`, the block `staffws.note` and the record opener read nothing. In the staff console the new pages read through queries; the console has no rest and needs none, as MERGE_B4.md says.
- TSHO18 and bundles 17 and 18 bring nothing to the browser but `packages/market/src/parse.ts`, which asks no server.
- A search through everything main added to `apps/client/src`, `packages/runtime/src`, `packages/blocks/src`, `packages/blocks-staff/src` and `packages/ui/src` for timers, focus and visibility listeners, `fetch`, storage, channels between tabs and changes of the address found the one timer above and nothing else.

## The claims of MERGE_B4.md

- Conflicts: as described; `git show --remerge-diff` shows nothing else decided by hand but the three repairs and their tests.
- No page of main outside the guard: `/chat` is a child of the workspace's guarded route and answers "not found" on the platform address; the six routes of `views/care/routes.tsx` are children of the console's `authRoute`; `apps/workspace` mounts the client's router and adds none. `/passkeys` and "Your passkeys" are in the console as before.
- The server: main changed `adapters/model.ts`, `ai/proposals.ts` and `procedures/ai.ts` only; no route of the sign-in, no limiter, no session code.
- Nothing lost, counted by script against both parents: `docs/DECISIONS.md` 18959 lines in the base, 19088 and 19256 in the parents, 19389 in the merge, none missing, four new; `en.json` and `ar-XB.json` 7433, 7786, 8831, 9184 texts, every key has the value of the side that changed it, none changed by both. No file was deleted by either side, and every file of either parent is in the merge. `entries.test.ts`: every row is this track's with main's `chat`, or main's with `sign-in`, compared with the whole answer as before. `detailHref` over `recordPageOf` is the same walk as this track's own, word for word.
- The picker and the invitation's page stand once each in `router.tsx`; the picker's chunk is loaded first in the loader of `/` on the platform address.
- Commit 63d5ae95f8 adds one `await vi.dynamicImportSettled()` to the closing of `personal-settings.test.tsx` and takes no assertion away.

## Changed tests

| file | from | to | reason |
| --- | --- | --- | --- |
| `apps/client/test/login-password.test.tsx` | (none) | `an app of another address without passwords has no link to the platform, says so and leads back` | finding 1 |

The tests the merge changed assert as strictly as before: `app-entry.test.tsx` now asks for the sentence as the next sibling of the card (and that the card exists); `decide.test.tsx` has one more code under the same assertions; `entries.test.ts` as above.

`docs/DECISIONS.md` has one new line at its end for finding 1.

Shell: 342.85 -> 342.85 kB

Ran: `pg_ctlcluster 16 main start` (was running, left running); `pnpm test packages/runtime/test/live/rest.test.tsx packages/blocks/test/chat/decide.test.tsx apps/client/test/app-entry.test.tsx apps/client/test/personal-settings.test.tsx` before any change: exit 0, 4 files, 114 tests; the same files four times more with one repair of the merge taken out each time: 1, 2, 2 and 1 failed, as they should (restored); `pnpm test apps/client/test/login-password.test.tsx`: exit 0, 45 tests, and once with this review's repair taken out: 1 failed (restored); `pnpm test apps/client/test apps/workspace apps/admin/src/views packages/runtime/test/live packages/runtime/test/data packages/blocks/test/chat packages/server/test/shell packages/i18n` after the changes: exit 0, 182 files, 4715 tests; `node autobuild/steps/tui01-checks.mjs light` after the changes and again on the final tree: exit 0 both times (typecheck 0, lint 0, check 0); `pnpm test:second-factor`: exit 0, 94 passed, 4.4 min (limit 420 s); `pnpm bundle:report`: exit 0, 342.85 kB of 350. Not run: `pnpm verify`, `pnpm test:e2e`. No server is left running.

Files read: CLAUDE.md; autobuild/handoff/TUI01/MERGE_B4.md, MERGE_B3.review.md (for the form); autobuild/steps/TUI01B-DESIGN.md sections 1 to 5 and 7; the remerge diff of the merge, the diff of main against the merge base for the browser and the server, the diff of the merge against this track's parent for `apps/client/src`, `packages/runtime/src` and `packages/blocks/src/hooks.ts`; commit 63d5ae95f8; apps/client/src: app.tsx, app-kind.ts, main.tsx (main's change), router.tsx, page-chunk.tsx, after-sign-in.ts (the links), views/login.tsx, login-password.tsx, sign-in-form.tsx, chat.tsx, ask-panel.tsx (main's change), search.tsx, settings/inbox-setup/ai/BusinessTab.tsx (main's change); apps/client/test: app-entry.test.tsx, login-password.test.tsx, personal-settings.test.tsx; apps/workspace: src/main.tsx, src/marker.ts, server/index.ts, vercel.json; apps/admin/src: router.tsx, api.ts (main's change), views/care/routes.tsx, views/shell.tsx; packages/runtime/src: data/RuntimeDataProvider.tsx (the chat's runner, the owner), data/own.ts, data/live/rest.ts, data/live/resting.ts, AppRuntime.tsx (main's change), nav/record-href.ts, render/record-page.ts; packages/runtime/test/live/rest.test.tsx; packages/blocks/src/blocks/chat: decisions.ts, useDecisions.ts, useConversation.ts and useConversations.ts (the reads), parts (the links); packages/blocks/test/chat/decide.test.tsx; packages/server/src: routes/signin.ts, middleware/session.ts, tenant-payments/access.ts, adapters/model.ts, ai/proposals.ts and procedures/ai.ts (main's changes), auth/instance.ts (the workspace's address); packages/server/test/shell/entries.test.ts; packages/ui/src/layout/auth-layout.tsx; docs/ARCHITECTURE.md (the two sections on the staff workspace); docs/DECISIONS.md and both catalogs (by script).
