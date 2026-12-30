Changed: apps/client/src/api.ts, apps/client/src/session-signal.ts, apps/client/test/shared-sign-in.test.tsx, docs/DECISIONS.md

Review of merge 536f0d6d1e (TUI01 part B with main 18e051dd6d), judged for sign-in and permissions without having seen the work. My own reading of the code came first; `MERGE_B1.md` was read after it and its claims checked.

## Verdict

**Approved for sign-in and permissions**, with the two repairs below. Both promises hold on the reviewed tree:

- Main: a stranger who opens a share link arrives on it after signing in; so does the person whose session ended there, also through the second factor; the platform address keeps and opens nothing of it.
- This track: the address of the sign-in pages never names a page kept for one person; that page is handed to its person alone (plain, reload, other tab, "Back", second factor, set-up, password page, the platform's methods and back); nothing is kept after a sign-out; no request or text before the first factor changed.

No frozen contract file changed. Nothing was copied from elsewhere (`THIRD_PARTY.md` unchanged by the hand-made part).

## Findings

1. **Low, repaired. A sign-out could leave the page kept for the person who signed out.** `lastPerson` was cleared when the sign-out began, but an answer of `me.get` asked for before it could name the person again; the next refusal at `/shared/<id>` (the browser's "Back") then kept the page for them. `MERGE_B1.md` names the race and says the end of the sign-out replaces the entry; that holds for the entry of that moment, not for the next one. Repair: `personLeft()` in `apps/client/src/api.ts` clears the person and counts the sign-out; an answer of `me.get` asked for before a sign-out (or while it ran) names nobody. Test: "nor when an answer of before the sign-out names the person after it" (red before, green after).
2. **Low, repaired. A sign-out in another tab left the shared page kept in this one.** The tab heard of it, asked the server, and kept `/shared/<id>` for the person as for an ended session, although they had signed out. Repair: the message of a sign-out calls `personLeft()` (`apps/client/src/session-signal.ts`). It only ever takes a kept page away; who is signed in stays what the server says, and when the session in fact lasts, the next `me.get` names the person again. Tests: "a sign-out in another tab of the browser: the sign-in page alone, here too" (red before, green after) and "another tab that only says so, while the session lasts, takes nothing away".
3. **Low, repaired. Product changes of the merge without a test.** `keptOf` on the password page and in "Start again" of the second-factor page keep the person, and nothing asserted it. Added, for "its person" and "somebody else" each: "\"Start again\" at the second factor keeps the page for its person" and "the way over the password page keeps the page for its person". With the person dropped in those two places, all four fail. Added too: "nor does the browser's \"Back\" lead them from there to the page"; with the person check of `/login` switched off it fails.
4. **Low, repaired. One test of main asserted less than before.** "signed out at a shared address with %s: the sign-in page alone" asserted only the address `/login`, which every case has now. It asserts what the entry keeps (the plain path, for nobody in particular), the address after the sign-in, and still that no share is asked for. Title unchanged.

Not repaired, each low and on the safe side (the person lands on the first page, or the page stays for the same person alone); described by area only:

- A sign-in page that already stood in another tab before a sign-out there keeps its entry, for that person alone (`docs/DECISIONS.md`, last line).
- Two ways lose the page kept for a person, who then arrives on the first page: a password set on the platform's page for a workspace without passwords (named in `MERGE_B1.md`), and a method of the platform followed by the workspace's own page for the second factor. Main's promise is not met there; nobody else gains anything.
- The history entry, and the tab's `sessionStorage` while somebody is away at the platform, hold the shared address with the id of its person. The browser's own history holds the same address, the server judges every opening, and the storage entry is taken at the first guarded page or sign-in page of the tab, whoever is there.
- A document that never had a confirmed session (a reload after the cookie ran out) keeps the page for whoever signs in. That is S11b's rule, not this merge's.

## Each changed test of `shared-sign-in.test.tsx` against main

- Stranger at `/shared/<id>` (2 cases), search and hash, "says nothing about the share": the address was `/login?next=`; now `/login` and the entry keeps the path for nobody in particular. As strict; the way on is still proven by the sign-in that follows.
- Session ended (3 cases): now the entry keeps it for `u1`. Stricter, and ten cases by the merge plus the ones above prove who gets it.
- `/`, `/p/7?view=1#row`, `/settings/members`, `/builder`: main asserted the first page afterwards, the merge asserts that page. A change of behaviour, S11b's rule, said openly in `MERGE_B1.md`; main's promise is about the share, which is still asserted (`asked` stays empty).
- Ill-formed shared addresses: see finding 4.
- App host: also asserts that the entry keeps nothing. Stricter.
- The two sign-out cases: nothing kept from the first moment. Stricter.
- The fake API client became the real one against a fake `fetch`: the tests now pass through the interceptor that decides. Stricter.

## Claims of `MERGE_B1.md` checked

- `docs/DECISIONS.md`: 16745 lines = 15792 + 16663 - 15713 + 3; main's file is unchanged inside it; no line of either parent lost. True.
- Lines that either side added and the merge does not have: only in `next-path.ts`, `router.tsx`, `views/root.tsx`, each the old way back. Files changed on one side only arrived unchanged, except those the note lists. True. Catalogs and routes: nothing lost.
- No caller is left on main's `loginHref(next)`, `secondFactorHref(next)`, `nextSearch`: typecheck is green, and a search of `apps` and `packages` finds none.
- "Nothing is kept after a sign-out": not fully true before this review (findings 1 and 2).
- "With the check of the person switched off, seven tests fail": not run again as such; the mutations of finding 3 were run instead.
- `pnpm i18n:test-language` changes nothing: not run again; `pnpm check` is green.

Shell: 344.32 -> 344.36 kB

Ran: `pnpm vitest run apps/client/test/shared-sign-in.test.tsx` (before the repair: 2 red of 42; after: 43 of 43); `pnpm test apps/client/test` (exit 0, 70 files, 1689 tests, on the final tree); `node autobuild/steps/tui01-checks.mjs light` (exit 0: typecheck, lint, check; on the final tree); `pnpm test:second-factor` (exit 0, 76 passed, 4.2 min); `pnpm test:e2e e2e/a11y/shared-screens.spec.ts e2e/two-users.spec.ts` (exit 0, 13 passed); `pnpm bundle:report` (exit 0, 344.36 kB of 350). `pnpm verify` was not run, as asked. No server is left running. The two browser suites and the bundle ran on the final product code; afterwards only the test file and `docs/DECISIONS.md` changed.

Files read: `autobuild/steps/TUI01B-DESIGN.md`; `git show --remerge-diff 536f0d6d1`; `apps/client/src/next-path.ts`, `after-sign-in.ts`, `api.ts`, `router.tsx`, `session-signal.ts`, `signin-options.ts`, `page-data.ts` (part); `apps/client/src/views/root.tsx`, `login.tsx`, `login-password.tsx`, `login-second-factor.tsx`, `sign-in-form.tsx` (the platform links), `shared-screen.tsx`; `apps/client/src/screens/shared.$shareId.tsx`, `settings.shared.tsx`; `apps/client/test/shared-sign-in.test.tsx` (merge and main 18e051dd6d), `next-path.test.ts` (diff), `session-channel.ts`; `e2e/a11y/shared-screens.spec.ts` (part); `playwright.second-factor.config.ts`; main's `next-path.ts`; `docs/DECISIONS.md` (end, and counted against both parents); `docs/ARCHITECTURE.md` (the changed line); `autobuild/handoff/TUI01/MERGE_B1.md`.
