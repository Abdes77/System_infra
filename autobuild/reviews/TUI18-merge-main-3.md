# TUI18: third merge of main, 29 December 2026

Merged into `claude/final-build-tui18-f-a`: main 5067f0a71 (base 4cdcc8344; 1,547 files). Written by the agent that made the merge; an independent review is still owed (section "Open").

Commit: d594e51bc, the merge, with the one repair in it (typecheck was red without it). The tests asked for no further repair. Commit 7fcffd94c (S23, not reviewed) is in it unchanged.

## Conflicts (11 files)

| File | Resolved |
| --- | --- |
| `apps/client/package.json` | both dependencies: `lucide-react` (ours), `qrcode-generator` (main) |
| `packages/server/src/procedures/knowledge.ts` | main's file with our import and our `registerShellEntries` (entry `knowledge`). The conflict was two import lines; main's rule of what may leave to a model (`toModel`, `readable`, `changedItem`, `changedSource`) is untouched |
| `packages/i18n/locales/en.json`, `ar-XB.json` | main's, with our section `channels` at the end and our `inbox.notSent.channel_unverified`. Main moved `assistant` before `inbox`; the conflict showed the old place as ours, so `assistant` stands once, in main's place. Merged value by value; `pnpm i18n:test-language` changes nothing |
| `packages/i18n/test/i18n.test.ts` | main's list and its new test, `channels` at the end |
| `e2e/README.md` | our paragraph on acme; main's paragraph on basic (it replaces ours: `expectBasicPlan`, and the note on track TUI02 is gone) |
| `autobuild/FINDINGS.md`, `docs/DECISIONS.md`, `docs/KPI_LOG.md` | both, main first |
| `autobuild/kpi.json` | K1: main's (4,280 cases; the track's 4,238 was older). K6, which main did not change since the base, merged without a conflict to the track's (346.1 kB, second merge). Neither was measured again |
| `pnpm-lock.yaml` | main's, then `pnpm install`: 22 lines added, all ours |

`tools/contract-frozen.json`: `pnpm contract:record` had nothing to record; it is main's.

Compared afterwards by a script: a file only one side changed is that side's in the merge (one exception, the repair below); in the 20 files both changed, every line either side added is there and none it removed came back, except our K1 reading.

## What no conflict showed

1. **Repaired.** `apps/client/src/views/settings/inbox-setup/ai/BusinessTab.tsx`: main gave `majorToMinor` and `minorToMajor` of `@erp/blocks` a third argument, the language, and lets them refuse a text with two readings ("2,500" in English). Our page reads the typed text itself (`parseAmount`) and hands over only a plain text with a point, so it passes `'en'` (`PLAIN`), in which such a text has one reading. What the page takes and shows is as before.

Looked at, nothing to repair:

- Shell menu: main added no entry; ours stay at 92, 94 and 96, with the same feature and right. The three pages are opened through Settings by `e2e/channels.spec.ts`.
- Router: main added `/login/second-factor` and a way there for a session without its second factor. Our pages are files in `screens/` and need no line.
- `packages/i18n/src/init.ts`: main's `intake` and our `channels`, merged by git.
- `knowledge.*` can now answer `FORBIDDEN` because of `ai.sends`: only to the assistant (`toModel`), never to a person on the knowledge page.
- The new check `assistant-actions` is green: the track has no new procedure. `url-can-parse` and `job-account` are green too.
- `scan` of `e2e/a11y/scan.ts` now waits until nothing loads or moves: our file passes.
- Migrations: 32 files from main, none from the track.

## Commands

| Command | Result |
| --- | --- |
| `pnpm install`, `pnpm db:setup`, `pnpm db:migrate`, `pnpm contract:record` | exit 0 |
| `pnpm typecheck` | first exit 1 (`BusinessTab.tsx`, two errors); after the repair exit 0, 58 of 58 |
| `pnpm lint` | exit 0 |
| `node tools/verify.mjs --only check` | exit 0, 45 checks, 71.3 s |
| `node tools/checks/frozen.mjs --reviewed`, `node tools/checks/e2e-gate.mjs --reviewed` | exit 0, exit 0 |
| `pnpm build:widget` | exit 0: KW2 8,111, KW3 15,106 bytes of 15,360 |
| `pnpm bundle:report` (client build and size check) | exit 0 |
| `pnpm test` with `packages/inbox-widget-client`, `packages/inbox-widget-chat`, `packages/server/test/{inbox,shell,knowledge,billing-stage,procedures,assistant}`, `packages/server/test/isolation/{inbox,chat-script}.test.ts`, `apps/client/test`, `packages/i18n`, `tools/build/test` | exit 0: 341 files, 8,034 passed, 621 s |
| `pnpm test` with `tools/{dev,seed,checks/test,bundle}`, `packages/blocks`, `packages/server/test/jobs/accounts.test.ts` | exit 0: 115 files, 2,224 passed |
| `pnpm test:e2e e2e/channels.spec.ts e2e/website-chat.spec.ts e2e/a11y/channels.spec.ts` | exit 0: 6 of 6 passed, 30.5 s of 40 |

No red was seen that main has too.

## First load (`pnpm bundle:report`)

- main 5067f0a71 alone, in a clean worktree outside the repository (removed): **344.25 kB**
- the merge: **344.86 kB** (0.61 kB more; at most 345.25 allowed)

## Open

- **Independent review of this merge**, by an agent that did not see the work.
- Main now refuses "2,500" in a money field of a record, since it can be read in two ways. The price list of AI replies still reads it by the language's own rule, as 2,500. The two differ for a person who uses both; to decide, not broken by the merge.
- Main's codes `account_not_active` and `inbox_send_cut_off` for a message that was not sent have no words of their own; `notSentKey` (`packages/blocks/src/inbox/not-sent.ts`) shows the general sentence. Main alone has this too.

## Not verified

- The full `pnpm verify` (the next step runs it), the other browser suites, `test:a11y` as a whole, `test:pwa`, `test:perf`, `test:second-factor`, and the KPIs K1 and K6 after the merge.
- The rest of `packages/server/test/isolation` and `packages/permissions` was not run here.
- The pages were not looked at by eye after the merge.
