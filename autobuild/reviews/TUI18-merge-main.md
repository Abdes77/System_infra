# TUI18: merge of main, 25 December 2026

Merged: `origin/main` f91b68c121d638fd5cce8a645cbe0399939a7cbc into `claude/final-build-tui18-f` (875a7c82e), base 1a4435b2d. Written by the agent that made the merge; an independent review of the merge is still owed (last section).

Commits: 08020c514 the merge alone; df440135f the repair "late answers"; 44a1be5ec a catalog key renamed; then the one with this file and the K1 reading.

## Conflicts (9 files)

| File | Resolved |
| --- | --- |
| `.dependency-cruiser.cjs` | both entries (`inbox-widget-chat`, `ads-wire-google`) |
| `apps/client/src/router.tsx` (3 places) | one header text naming both sides' lazy pages; `schedulingRoute` and `setupRoutes`, both in the tree |
| `autobuild/kpi.json` | main's whole. Ours alone was only an older K1 reading (3,634 cases); no key was ours alone |
| `docs/DECISIONS.md` | both, main first; our block under a heading of its own |
| `packages/i18n/locales/en.json`, `ar-XB.json` | both: `inbox`, `meetings`, `channels`, with the two closing braces the sides shared. Every value of both sides is there, except `knowledge.error.knowledge_ai_limit`, which only main changed. `pnpm i18n:test-language` changes nothing |
| `packages/i18n/src/init.ts`, `packages/i18n/test/i18n.test.ts` | `money, inbox, meetings, channels` |
| `tools/checks/egress-allow.json` | our reason for `inbox-widget-client` once (it names the signed upload address), main's new entry for `intake-docs` |

Only main had changed `docs/acceptance/suites.json`, `tools/accept/suites.json`, `tools/contract-frozen.json` and `isolation/world.ts`: main's version whole.

Compared afterwards for the 22 files both sides changed (all but `kpi.json`): each line either side added since the base is in the merge, except the two header lines of `router.tsx` that became one. In the merge commit no file differs from main that our branch had not changed.

Changed by hand without a conflict: `tools/seed/index.mjs` (three feature keys of acme came from both sides; they stay in main's `acmeInbox`, ours adds `inbox.widget` and `knowledge.core`) and `e2e/README.md` (one description of acme instead of two; "not bound until a test binds it" was no longer true).

## Files of both sides that touch isolation, permissions or sign-in

- `packages/server/test/isolation/inbox.test.ts`: ours attack 1 of TUI18 and `origin`; main's attacks on `replyOptions`. Both stand.
- `packages/server/test/billing-stage/matrix.test.ts`: ours who reads `origin`; main's new procedures in the lists.
- `packages/server/src/procedures/inbox.ts`, `packages/api-contract/src/contract/inbox.ts`: ours `origin` of `settings.get`; main's `conversations.replyOptions` and `senderProven`. No shared lines.
- `apps/client/src/api.ts`: ours exports `link`; main's handling of another person signing in (`followOwner`, `onOtherUser`, `leaveTo`), `bindSchedule`, and saves that fail at once without a connection.
- `tools/checks/layout.mjs`, `tools/checks/egress-allow.json`, `.dependency-cruiser.cjs`: additions only.
- Only ours: `isolation/chat-script.test.ts` (S20) ran against main's changed server, green. Only main's: `world.ts`, `whole.ts`, the sign-in, network and two-factor changes.

## Two breaks no conflict showed

1. `apps/client/test/inbox-setup/ai-page.test.tsx`, 3 tests red: a made-up price without amount and currency. The server's schema requires both, and main's `currencyDigits` does not take a missing currency. The test now holds a whole price; no assertion changed.
2. `packages/server/test/ai/model-callers.test.ts` (main's), red in the first full verify: it reads every source for `askText`, and our catalog key was `website.renew.askText`. Our key is now `askBody`; the test is untouched.

## The repair: late answers

Main empties the app's client in the tick in which another person signs in; our setup pages wrote an answer into it whenever it came. Now each of them writes through `ownCache(queryClient)`, taken when the call starts.

Test: `apps/client/test/inbox-setup/late-answers.test.tsx`, 13 places with three cases each (the second person's list stays as it is; nothing appears where they have read nothing; no reading of theirs is stopped). Before the repair 24 of its 41 tests were red: the first case in all 13 places, both others only where the code could do that harm, and the two single tests. The one of the move was red then for a mistake in its own data; put right, it is red without the guard and green with it.

| Where | Actions in the test |
| --- | --- |
| `readiness.tsx` | connect the inbox |
| `channel-actions.tsx` | pause, remove, AI mode |
| `ai/ai-page.tsx` | save; read again after a conflict |
| `knowledge/FactForm.tsx`, `FactList.tsx` | add, pin, archive, move |
| `knowledge/use-source.ts`, `WebsiteSource.tsx` | add, read again, remove |

- Beyond the list of the preparation: `cancelQueries` before two of the writes also stopped the second person's own reading, and moving a fact would have sent its next write under the second person's session. Both are repaired and tested.
- The two single tests: that move, and a save without a connection (fails at once, not sent later). For the second the harness client takes the mutation defaults of the app's own client.
- Looked at and left: every other use of the query client under `inbox-setup` only reads again (`refreshInbox`, `refetchQueries`, `invalidateQueries`), as `members.tsx` does too.

## Commands

| Command | Result |
| --- | --- |
| `pnpm install`; `erp_test` dropped, `pnpm db:setup`, `pnpm db:migrate` | ok, 211 files applied |
| `node tools/checks/frozen.mjs --reviewed` | red before the merge was committed (it looks for main's merges in git), 0 after |
| `pnpm contract:record` | nothing to record: no merge record line needed |
| `pnpm typecheck`; `pnpm lint` | ok, 54 of 54; ok, warnings only |
| `node tools/verify.mjs --only check` | ok |
| `apps/client/test`, `packages/i18n`, `packages/runtime/test/inbox`, both `inbox-widget` packages, `tools/build/test`, `tools/dev` | 3,022 passed |
| `packages/server/test/{inbox,isolation,billing-stage,procedures}`, `tools/seed` | 6,676 passed |
| `pnpm verify`, first (df440135f) | **exit 1**: 116,330 passed, 1 failed (break 2 above), 63 skipped; 2,703 s |
| `pnpm verify`, second, nothing beside it (44a1be5ec) | **exit 0**: 116,331 passed, 0 failed, 63 skipped; 2,758 s |
| `pnpm test:e2e` with `smoke`, `website-chat`, `inbox`, `a11y/inbox`, `two-users` | 17 of 17 passed |
| `pnpm kpi:k1 --gate` | exit 0, 202 s: 0 leaks, 4,012 cases (main: 3,992); tables 133 of 133, procedures 316 of 316, jobs 69 of 69. Written to `autobuild/kpi.json` |

The first verify ran while the failing test was looked at (one short test run beside it); the second is the one that counts.

## First load (`pnpm bundle:report`)

- main f91b68c12 alone, in a clean worktree: **324.63 kB**
- the merge with the repair: **325.25 kB** (0.62 kB more; at most 325.63 allowed)

Measured at df440135f; the later rename touches a lazy page and a catalog, not the first load.

## Open

- **Independent review of this merge**, by an agent that did not see the work: both sides changed isolation and permission tests, and the repair is about one person's data in another's client.
- `meta/meta-flow.ts` (connect Facebook, Instagram or WhatsApp) makes a connection and then the channel, two or more calls after one press. If somebody else signs in between them, the next call goes out under their session. It writes into no cache, so it is outside this repair; the remedy would be the one of the move (`mine()` before each call).
- The two ways to call a procedure named `bind` (`bindSchedule` of main, our `parts/bind-inbox.ts`) still stand side by side: S22 makes one of them.
- The smoke test does not say that acme has `inbox.widget` and `knowledge.core`; the seed gives them.

## Not verified

- Main has moved on to 1d977f9e2 since; that is not merged.
- The other browser suites, `test:a11y` as a whole, `test:pwa`, `test:perf` and the other KPIs.
- `docs/acceptance/suites.json` holds main's entries; our own suites were not run through `accept:run` again.
- A real second sign-in while a setup page waits for an answer was tried in the unit tests only; `two-users` proves the shell's part in a browser.
