STATUS: DONE

Merge of main ac70546eec (bundles 17 and 18, TUI19, TUI16, TSHO18) into TUI01 part B, merge base 44b7b2e62c, resolved and staged, not committed.

## The conflicts

- `apps/admin/src/router.tsx`, `apps/admin/src/views/shell.tsx`: only the header comments. The routes (`/passkeys` of this track, `careRoutes(authRoute)` of main) and the menu ("Your passkeys", main's `careNav`) came in without a conflict.
- `apps/client/src/router.tsx`: the header comment, and the invitation's route. Both sides had made the invitation and the workspace picker chunks of their own, so each stood twice. One of each is left: main's, with its text while the chunk loads. The picker is loaded before anything of a workspace's `/`, as this track had it.
- `apps/client/src/views/login.tsx`: this track's page. Of main's two additions, the sentence `<SignInNote />` stands where the design asks for it (directly under the card, in `UnderSignIn`), and the page is one `<main>` whose buttons and fields are 44 px high on a phone. The box "Stay signed in" is left out of that rule; it would have become a bar.
- `apps/client/src/views/search.tsx`: `detailHref` stays in `@erp/runtime`, where this track moved it, and takes the page from main's `recordPageOf`. The walk through the pages stood there twice after the merge.
- `packages/i18n/locales/en.json`: joined key by key against the merge base with a script. No text was changed by both sides, none deleted. 7433 texts in the base, 7786 ours, 8831 main's, 9184 now. `ar-XB.json` is generated.
- `packages/server/test/shell/entries.test.ts`: the rows of both sides; main's `chat` in the user menu, this track's `sign-in` and `notifications`. Compared exactly as before. Two rows of this track (`all but signin.policy`, `all but notifications.inbox`) have `chat` too.
- `docs/DECISIONS.md`: main's lines, then ours. Counted line by line: 19088 + 19256 - 18959 = 19385, none lost, none doubled; four new lines, 19389.

## Merged without a conflict and repaired

1. **The staff workspace's own address (TUI19S11, `apps/workspace`) offered links that lead nowhere.** That app draws this track's sign-in form. Where the workspace accepts a passkey, Google or Microsoft, the form would have shown links to the platform address that name this app's address as the workspace to come back to; the platform knows none by it. Main's sentence on the same page says that these ways work elsewhere. The form shows none of them there (`linksToPlatform`, `apps/client/src/app-kind.ts`); what is typed stays.
2. **The chat's kept conversations (TUI16) are read outside the query client**, once by a timer when the hour of a proposal is over. Between the two factors of a sign-in those reads went on. Both (`list`, `get` in `historyMembers`, `RuntimeDataProvider.tsx`) go through `whenAwake` now, and one that waited is not made for the next person (`askFor`).
3. **A Confirm on a proposal refused with `SIGNIN_REQUIRED`** said that nobody knows whether it was done. The refusal comes before any work, so the proposal stays open, as after `UNAUTHENTICATED` (`chat/decisions.ts`). The window to sign in again opens over it from the one interceptor.

## Looked at, nothing to do

- **This track's staff pages in main's console**: `/passkeys` stands under the guard and in the user menu of every role; "Remove authenticator" stands in the members tab, which main's `detail.tsx` still draws; "Sign in with a passkey" on the sign-in page is untouched by main. `staff.spec.ts` drives all three, also at 390 px.
- **Main's staff pages** (`/alerts`, `/catalogue`, `/upgrades/waves`, `/upgrades/change-sets` and their details): all are children of `authRoute`; none signs anybody in or out. The new tabs of a customer hang on their permission.
- **Main's timers in the console** (alerts, the count in the menu, waves, restore) go through queries. The console has no rest between two factors and needs none: "Sign in again" there signs out first, for every tab. On the way to `/login?next=passkeys` a late refusal finds the address already changed and does not replace it.
- **`/chat`** stands under the guard of the workspace. Its questions and presses go through `api`, so `SIGNIN_REQUIRED` and `UNAUTHENTICATED` have this track's answers.
- `app.tsx` (main's start of the client): this track had not changed `main.tsx`, so nothing was to be carried over.
- `plan.json`, `state.json` and `steps/` are this track's, unchanged; `autobuild/archive` and `autobuild/ab.mjs` are main's, no difference.

## Changed tests

| file | from | to | reason |
| --- | --- | --- | --- |
| `packages/server/test/shell/entries.test.ts` | each side's expected entries | the entries of both sides, in their order | both sides added entries |
| `apps/client/test/app-entry.test.tsx` | "Below the form, not in it": the sentence is the form's next sibling | the sentence is the card's next sibling | the design of this track puts it under the card |
| `packages/blocks/test/chat/decide.test.tsx` | "a locked workspace or a session that ended did nothing, and the card says why" | "a locked workspace, a session that ended or a sign-in too weak did nothing, and the card says why" | one more code, the same assertions |

New: `app-entry.test.tsx`, "a client app has 3 links to the methods of the platform address" and "a workspace app has 0 ..."; `packages/runtime/test/live/rest.test.tsx`, "the runner's "list" / "get" waits for the end; a question goes out at once". The latter two fail when `whenAwake` is taken out, and again when `askFor` is (run once each, restored).

## Commands

- `pnpm install`, `pnpm db:setup`, `pnpm db:migrate`: exit 0.
- `node autobuild/steps/tui01-checks.mjs light`: exit 0 (typecheck, lint, check), run again on the final code.
- The unit tests asked for: exit 0, 379 files, 9344 passed. After it only `historyMembers` got its `askFor`, with its test, and the documents their lines. Run on the final code: `packages/runtime/test`, `packages/blocks/test/chat`, `packages/server/test/shell` and the client's `app-entry`, `shell-entries`, `chat`: exit 0, 171 files, 3313 passed.
- `pnpm test:second-factor`: exit 0, 94 passed, 4.2 min (limit 420 s).
- `pnpm test:e2e` with `e2e/admin`, `navigation`, `signin`, `picker`, `rtl`, `ai-chat`, `ai-actions` and `a11y/{staff-care,admin,workspace,search,shell,ai-chat}`: exit 0, 79 passed, 8.1 min.
- `pnpm bundle:report`: exit 0. `Shell: 341.33 -> 342.85 kB` of 350. Not measured part by part. The sign-in form, the window to sign in again and the passkey library are in no file of the first load.
- `pnpm verify` and `tui01-checks.mjs shell-now` were not run. No server is left running.

## For the reviewer of sign-in and permissions, first

1. `apps/client/src/app-kind.ts` and `offered` in `views/sign-in-form.tsx`: which ways the staff workspace's address offers. A workspace that accepts none of the typed ways can be entered at its own address only; the page then says that this page does not offer its way, and main's sentence still begins with "Sign in here with the code we email you".
2. `packages/runtime/src/data/RuntimeDataProvider.tsx`, `historyMembers`: the rest, and whose name a read that waited goes out in.
3. `apps/client/src/router.tsx`: the two chunks that stood twice, and the order in the loader of `/`.
4. `packages/blocks/src/blocks/chat/decisions.ts`: `SIGNIN_REQUIRED` among the refusals that leave a proposal open.
5. `apps/admin/src/router.tsx` with `views/care/routes.tsx`: every new staff page under `authRoute`.
