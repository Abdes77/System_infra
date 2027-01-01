STATUS: DONE

Merge of main 44b7b2e62cd7eb4ea2c109ae3f6781240d9644b2 (bundles 13 to 16, TADY, TIP10, TUP5, TUI18, TUI08's repair of the owner) into TUI01 part B (42e4f459aa), resolved and staged, not committed.

## The conflicts

- `apps/client/src/api.ts`: both. This track's rest, `keepWanted`, `signin-again` and the offline queue's client; main's event `personal-refused`, its type of an intercepted call, `bindInbox`, and `readMe`. Main's branch for `personal.*` had merged into this track's `interceptorsFor` by itself, so it also holds for the queue's client and the preview.
- `apps/client/src/router.tsx`, `apps/admin/src/router.tsx`, `apps/admin/src/views/shell.tsx`: only the header comments, which name the pages of both sides. The routes and menu entries themselves came in without a conflict.
- `apps/client/test/shell-other-user.test.tsx`: the tests of both sides, whole; only the imports conflicted.
- `packages/i18n/src/init.ts`, `packages/i18n/test/i18n.test.ts`: main's `channels`, then this track's `notifications` and `signin`.
- `packages/i18n/locales/en.json`: joined key by key against the merge base. No text was changed by both sides differently. 6197 texts in the base, 6550 ours, 7433 main's, 7786 now. `ar-XB.json` is generated.
- `packages/server/test/shell/entries.test.ts`: the rows of both sides. Where both changed the expected entries, main's list with `sign-in` after `members`, which is what the entries' `order` gives. Main's three new rows (`inbox.core`, `inbox.ai.reply`, `knowledge.core`) have `sign-in` too; this track's two (`signin.policy`, `notifications.inbox`) have main's four new entries.
- `docs/DECISIONS.md`: main's lines, then ours. Counted line by line: 18959 + 17876 - 17750 = 19085, none lost, none doubled; two new lines, 19087. Seven lines of ours that stood in the middle of the file since the merge base stay there.
- `tools/test/count-baseline.json`: main's file, unchanged. The nine repaired test files of the keeper are identical to main's.

## Merged without a conflict and repaired

**The console of the inbox's test channel (TUI18S05)** reads by itself every 1 and 3 seconds, directly and not through a query (`inbox-setup/test-channel/use-test-conversation.ts`). Between the two factors of a sign-in, also one in another tab, those reads would have gone on, been refused, shown "You are signed out" and raised the message meant for a press. They go through `whenAwake` now. Main's other two watches (website source, WhatsApp templates) read through a query and rest already.

## Looked at, nothing to do

- **TUI08's repair of `useOwnerOf` and `useTenure`** (`useStoreAtOnce`): this track changed neither function, so there are not two repairs of one fault. `Root` draws the platform address anew through its own event, and only the workspace shell uses `useOwnerOf`.
- **Main's `readMe`** drops a configuration held while nobody was known. Every reading of `me` for the app's client goes through `meQuery`, the window to sign in again and `goOnAfterSignIn` included. `change-plan.tsx` asks `me.get` directly and keeps nothing.
- **Main's new pages** (`/settings/personal`, `channels`, `ai-replies`, `knowledge`; staff `/money`, `/personal-switch`): all stand under the guard; none signs anybody in or out or sends the browser off. The leave question of AI replies lets the way to `/login` through, as this track's does. `channels:errors` has its own words for `SIGNIN_REQUIRED`.
- Staff `api.ts`: main's request id and this track's passkey calls touch different parts.
- Feature keys, permission lists, frozen contracts: `pnpm check` is green and asked for no change of the manifest.
- `plan.json`, `state.json` and `steps/` are this track's, unchanged.

## Changed tests

| file | from | to | reason |
| --- | --- | --- | --- |
| `packages/server/test/shell/entries.test.ts` | each side's expected entries | the entries of both sides, in their order | both sides added entries; still compared exactly |
| `packages/i18n/test/i18n.test.ts` | each side's namespaces | those of both, in order | the same |

New: two cases in `apps/client/test/inbox-setup/test-channel.test.tsx` (`reads no record / no list between the two factors of a sign-in, and goes on after it`). Each fails when its own read is taken out of `whenAwake` (run once each, restored).

## Commands

- `pnpm install`, `pnpm db:setup`, `pnpm db:migrate`: done, 10 migration files applied to the local database.
- `node autobuild/steps/tui01-checks.mjs light`: exit 0 (typecheck, lint, check), run again on the final code.
- `pnpm test apps/client/test apps/admin packages/runtime/test packages/i18n packages/server/test/shell packages/server-admin/test/auth packages/ui/test`: 358 files, 8495 passed, **1 failed** (the order of `channels` in `en.json`). The whole command was not run again. After that repair and the one above, green: `apps/client/test/inbox-setup`, `shell-other-user`, `packages/i18n`, `entries.test.ts`, `owner-gap.test.tsx`, `tools/bundle` (32 files, 1150 tests).
- `pnpm test:second-factor`: exit 0, 94 passed, 4.7 min (limit 420 s).
- `pnpm test:e2e` with the eight files asked for: exit 0, 41 passed, 4.7 min.
- More than asked: `pnpm test:e2e e2e/channels.spec.ts e2e/a11y/channels.spec.ts e2e/a11y/admin.spec.ts`: exit 0, 10 passed.
- `pnpm bundle:report`: exit 0. `Shell: 340.21 -> 341.33 kB` of 350. By chunk against the report of S20: entry +0.54, page runtime +0.23, styles +0.20, `api` +0.10, vendor +0.02. The code that grew there is main's: the shell following the personal layer, the two more menus' routes, `useStoreAtOnce`, `readMe`. That is read from the chunks and the diff, not measured part by part.
- `pnpm verify` and `tui01-checks.mjs shell-now` were not run. No server is left running.

## For the reviewer of sign-in and permissions, first

1. `apps/client/src/api.ts`: the one interceptor with both sides' rules, and `readMe` beside `lastPerson` and `keepWanted`.
2. `apps/client/src/views/shell.tsx`: main's `useConfigFollows` in the shell this track changed (the account entry, the locked workspace on the way to the sign-in).
3. `use-test-conversation.ts`: the rest. When it lasts longer than the 60 seconds a message is waited for, the console says that the message is late and offers "Look again".
4. `packages/server/src/procedures/me.ts` (main's, no conflict): the shell's entries are judged by the features as a browser is told them; `sign-in` and `notifications` go through the same list.
