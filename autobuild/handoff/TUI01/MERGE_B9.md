# TUI01 part B: ninth merge, chain F's bundle 23 (523eda7cf8, 1 January 2027)

It holds main a2562ec47d, chain E's bundle 3 (repairs 16: what follows a sign-out comes only after the server's yes), TAS1, TUI04, TUI09, TUI10 and the keeper's cut of the first load.

| File | How it was joined |
| --- | --- |
| `apps/client/src/api.ts`, `signOut` | chain E's way: ask, cover (`untilSignedOut`), forget, wait. Ours on top: the other tabs hear of the sign-out (`announce(null)`) in the moment the server says yes, also when it says so only after several tries; never before. `personLeft` runs before every forgetting, so an answer that was under way names nobody |
| `apps/client/src/api.ts`, interceptor | both: nothing is asked under the cover; our marks of the rest between two factors |
| `views/root.tsx` | `SignOutGuard` around both the page (with our key `drawn`) and the window to sign in again, so that nothing stands over the cover. `leftAtLast`: the pages with a sign-in of their own stay (`signsInThere`), and `/login` keeps its address, which names where its person wanted to go; any other page leads to `/login` |
| `views/signup/signup.tsx` | another tab told of a sign-out: as by the button here, nothing stays (ours). The session only ended: chain E's rule (past the form "signed out", on the form no address) |
| `apps/admin/src/api.ts` | chain E's `signOut`, which resolves only after the server's yes; `post` stays exported for the passkeys |
| `apps/admin/src/views/passkeys.tsx` | follows it: no "could not be signed out" of its own any more (text `admin:passkeysPage.againFailed` removed), the cover says it. Its test now waits for the second answer |
| `views/shell.tsx` | both lists of imports |
| `packages/runtime/src/data/RuntimeDataProvider.tsx` | the chat's calls go through the bundle's `own`; its two reads also wait between two factors (`whenAwake`) |
| `packages/runtime/src/data/index.ts` | both; `TAX_CODES_STALE_MS` lives in `cache.ts` now and nobody outside needs it |
| documents, catalogs, `docs/acceptance/suites.json` | both sides; the readings of the browser suites are ours (the higher counts) |

Read by script: no other line or text key of either side is missing.

Found by the tests, in the bundle without this track as well: `packages/runtime/test/invoicing/invoicing.test.tsx` read before the invoicing layer, loaded on first use since bundle 22, was there. It is loaded before the tests now; no expectation changed.
