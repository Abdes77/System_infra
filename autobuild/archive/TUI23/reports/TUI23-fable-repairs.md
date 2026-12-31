STATUS: DONE

# TUI23: the repairs of the independent review

The four SHOULD findings of `TUI23-fable.review.md` are repaired, each by its cause. Nothing was committed or pushed. No file of `packages/server`, of a `test/contract` folder, `docs/contracts`, `tools`, `templates`, `.github` or a `package.json` was changed. No command was refused.

All new cases were written first and run without the repairs: 12 cases failed, for the reasons given below. One new case passed then ("opens the file where the browser refuses the storage"), because it guards the repair itself; it was seen to fail with the `try` taken out.

## 1. A sign-out for a page of an old build

- Changed: `apps/portal/src/signin-api.ts`. `endSession` sends no `x-build-id`; asking for a code and sending it still do. A refusal of a sign-out for another reason is still told to the page, as before.
- Test corrected: `apps/portal/test/session.test.tsx`, "refused to an old build offers the new one…", fixed the wrong behaviour. It is now "on … ends the session for a page of an old build too", for "Sign out" on the profile and "Sign out again" on `/signin?left=1`: the cookie's session is ended, the plain sign-in page is there, nobody's name is shown, and the new version is offered by the next request, which does name its build. `apps/portal/test/server.ts` got the server's build check (`minBuild`) for it, so the case fails or passes by the header and not by a fixed answer.
- Seen to fail: both cases, the session was still there.
- What else in the portal's client could hold a sign-out back: every button (profile, menu, "Sign out and go on as", "Sign out again") calls `signOut` in the page's first files, which waits for nothing else and loads no further file. One thing is left: an old build that is loaded anew cannot read the company (`bootstrap` names its build) and shows "could not be loaded" with the line for the new version, so "Sign out again" is not on it. The hosting serves the page with `no-cache`, so a reload gets the new build; left as it is.

## 2. The tab of a file gets no copy

- Changed: `openTab` in `packages/blocks/src/files-model.ts`, beside `followIn`: it opens the tab, cuts it from the opener and empties the new tab's session storage, all within the press and before the address is asked for. `packages/runtime/src/data/files.ts` uses it. The opener keeps its own storage. A browser that refuses the storage still opens the file.
- Why not in `files.ts` itself: `packages/runtime/test/data/storage.test.tsx` allows no browser storage in the source of `packages/runtime/src/data`. That test is unchanged. A reviewer may want to look at this: the rule is about keeping data, and this only empties.
- The member app: its session storage holds what was asked at a sign-up (`signup.asked`), a purchase under way and a closed billing notice. Only the app's own pages read them, in their own tab; the tab of a file goes to the file's address and needs none of them.
- Tests: `packages/runtime/test/files.test.tsx`, "opens a tab that holds nothing of this one, before it waits for the address" (failed: the tab held `kept.here`) and "opens the file where the browser refuses the storage"; `packages/blocks/test/inboxConversation/files-model.test.ts`, "opens a tab that has no hold of this one…".
- Browser test: none. No case of `e2e/portal/links.spec.ts` can carry it: the page of its links shows a quote, which has no file. The unit tests use a made-up tab; that a real tab begins with a copy, and that emptying it leaves the first tab's alone, was proved in Chromium by the review (proof B), not again here.

## 3. Roles after a conflict

- Changed: `rebase` in `apps/client/src/views/settings/portal/person-form.ts` merges the roles one by one: what is stored, plus what was ticked since the opening, minus what was unticked.
- `storedAlready` compared through `rebase`. With the merge alone it would have closed the drawer with "… was saved" when a colleague gave the same role and took another. It now compares changed roles as a whole set, which is what it did before; the admin is told of the change.
- The words stay true: what was typed is still there, and "Stored now: …" stands under the roles only where they differ.
- Tests in `apps/client/test/portal-people.test.tsx`, through the drawer: "gives back no role that another admin took, when this one ticked another role" (proof A), "keeps a role that another admin gave, when this one took another role", "does not say that all was saved when another admin gave the same role and took one".
- Seen to fail: all three ("Client" ticked again, "Board member" lost). The third also fails with the merge and the old `storedAlready`.

## 4. Every spelling of `/l`

- Changed: `apps/portal/src/link-token.ts` judges `decodeURI(pathname)` with `/^\/+l\/*$/i`; what cannot be decoded is another page and throws nothing. The file still imports nothing.
- Not `decodeURIComponent`, as the review proposed: the installed router (1.171.0, router-core 1.172.0) decodes as `decodeURI` does, so `/l%2F` is not the page of a link for it.
- Tests: `/%4c` and `/%4C` in both tables (`link-token.test.ts`, `attacks.test.tsx`), and a new case, "is taken out on each address the router draws the page for, and on no other": it asks the app's own router about 34 addresses, among them `%2F`, `%5C`, `%256c` and seven that cannot be decoded, and the module must answer the same for each. It breaks when a newer router decodes differently.
- Seen to fail: the two tables and the new case, on `/%4c`, `/%4C` and `//%4c//`.

## What was run

- Without the repairs: the five test files, 12 failed, 182 passed.
- `pnpm test` on `apps/portal/test`, `portal-people.test.tsx`, `packages/runtime/test/files.test.tsx`, `packages/runtime/test/data/storage.test.tsx`, `packages/blocks/test/inboxConversation` and `packages/blocks/test/detail`, at the end: 30 files, 627 tests, all passed.
- `pnpm test packages/runtime/test packages/blocks/test apps/client/test/portal-people.test.tsx`: 270 files, 4,944 tests, all passed. After it only the format of one test file and the documents changed.
- `node tools/verify.mjs --only typecheck`: exit 0. `--only lint`: exit 1 once, for the format of `link-token.test.ts`; formatted, then exit 0. `--only check`: exit 0.
- `pnpm bundle:report --app portal`: exit 0; first load 194.9 kB of 250 kB, with the page runtime 320.58 kB of 330 kB.
- `pnpm bundle:report`: exit 0. `node autobuild/steps/TUI23S-gate.mjs client`: exit 0, 341.66 kB of 342.16 kB.

## Not done

- No browser suite, no server and no whole verify, as ordered. The typecheck ran before the format of one test file and the documents were changed.
- `packages/blocks/src/blocks/inboxConversation/Attachments.tsx` opens its tab in the same way as finding 2 did. It is in the member app only, where no token of a link lies, so it was left; `openTab` fits there.
- The marker in `localStorage` that the review proposes was not built, as ordered.

Deviations: finding 2 is repaired in `packages/blocks/src/files-model.ts`, called from `files.ts`; finding 4 uses `decodeURI`. Both reasons are above.

Skipped: none.

## For the documents

- `docs/THREAT_MODEL.md`: PB-3, PB-15 and the risks "A sign-out without an answer" and "The token lives in its tab" say what holds now; new risk "The browser's own history of the first address", named in PB-3.
- `docs/DECISIONS.md`: one line at the end, on the place of `openTab` and on what counts as saved after a conflict.
