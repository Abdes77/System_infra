# TUI18: fourth merge of main, 29 December 2026

Merged into `claude/final-build-tui18-f-a`: main 29de9b5ee (base 5067f0a71; 1,842 files). Written by the agent that made the merge and the repairs; an independent review of both is still owed (section "Open").

Commits: f0ac3f4ac, the merge, no repair in it (typecheck was green at once); 2d95ffbff, repairs 1 and 2 under "What no conflict showed"; 144bfad8c, the two SHOULD of `TUI18-merge-main-3.review.md`; the last one, this report and the count baseline.

## Conflicts (14 files)

| File | Resolved |
| --- | --- |
| `apps/client/src/router.tsx` | the comment that lists the pages: ours, with main's `/settings/shared` and `/shared/<id>` |
| `packages/i18n/locales/en.json`, `ar-XB.json` | main's, with our section `channels` at the end (after main's `sharing`) and our `inbox.notSent.channel_unverified`. Merged value by value: 0 conflicts; `pnpm i18n:test-language` changes nothing |
| `packages/i18n/src/init.ts`, `packages/i18n/test/i18n.test.ts` | both names, `sharing` then `channels` |
| `packages/server/test/inbox/widget/client-contract.test.ts` | our imports and main's `closeConnections`; main's undo block stands |
| `packages/server/test/shell/entries.test.ts` | our rows with main's `shared` between `voice` and `device`, main's row "all but assistant.share" with our three pages. The server's own order (92, 94, 96, 98, 99, 100) gives the same |
| `docs/acceptance/suites.json` | main's file. Main has an entry for each suite the track recorded, so nothing of ours was added; our newer readings (`test:e2e` 240 passed, `kpi:k1`, `kpi:k1:selftest`) stay as rows of `docs/BUILD_REPORT.md` |
| `docs/BUILD_REPORT.md` | both, main first. The security line needed nothing: `findings.mjs --report --write` finds 121, 111 closed, 7 accepted, 3 open |
| `autobuild/kpi.json` | main's readings. None was measured again |
| `autobuild/FINDINGS.md`, `docs/ARCHITECTURE.md`, `docs/DECISIONS.md`, `docs/KPI_LOG.md` | both, main first |

No conflict, but settled by hand:

- `pnpm-lock.yaml`: main's, then `pnpm install`: 22 lines added, all ours. `tools/contract-frozen.json`: `pnpm contract:record` had nothing to record; it is main's.
- `tools/accept/suites.json`: `test:e2e` 241 (ours 240, main 217, main's new `shared-screens.spec.ts` is one test), `test:a11y` 47 (both sides stood at 46, each with one test the other had not). By `playwright --list`: 241 and 47 tests. The full suites were not run here.

Compared afterwards by a script over 21,880 paths: a file only one side changed is that side's, without exception. In the 24 files both changed, the lines missing from either side are those of the table above and no others.

## What no conflict showed

1. **Repaired.** Main's rule from TVSP2: a test file on the node side that changes what its worker shares starts and ends with fresh modules, else it gets a process of its own. The rule is explained in `vitest.config.ts`; `docs/HOWTO.md` names only the older half. `nodeIsolationReasons` named four files of ours: `no-browser.test.ts`, `chat-bytes.test.ts` and `chat-served.test.ts` got the block. `snippet-to-chat.test.ts` writes a global (a page of happy-dom), which fresh modules do not undo, and stays isolated, as the rule says; so do the files of `test/isolation`.
2. **Repaired.** `docs/BUILD_REPORT.md`: with main's `suites.json` the first row of `kpi:k1` must be main's ("fail", stopped at 240 s). `tools/checks/report.mjs` was red with ours above it.
3. **Count baseline.** `tools/test/count-baseline.json` is main's, with the 441 files run here read anew (the way TS7B did it): 3,368 files, 147,195 tests. 49 files are new in it. Two names of main's are gone, both renamed by the track with more in them: "has the 19 cases in order" (23 now) and "only the token is ever stored" (the token and the cursor).

Looked at, nothing to repair: main added no page in our places (`shared` has order 99); the new checks `region-sweeps` and `ci-workflow` and `packages/server/test/isolation/regions.test.ts` (which wants every open route that is not a GET named) are green; the settings registry and the permission lists have no entry of the track that main moved; 7 migrations from main, none from us.

## The two SHOULD of the third merge's review (144bfad8c)

**SHOULD 1.** `hasTwoReadings` leaves `@erp/blocks`. The amount inputs of the price list and the high-value threshold store no amount for a text with two readings and, at "Save", show `records:field.twoReadings` with the language's own sign; nothing is sent.

- `parseAmount` is unchanged in what it reads: the whole numbers of the other inputs go through it (first trap). The rule sits in `typedAmount`, which only the amount inputs use.
- `formatAmount` writes no sign between the thousands (second trap): stored 2,500 yen stand as "2500" and become 2500 dinars.
- It holds in every currency, as in a record's money field: "2,500" in dollars is refused too. This is the review's text ("such a text") and `hasTwoReadings` knows no currency; it is recorded in `docs/DECISIONS.md`.
- One text more than the review names: "0,500" in English (and "0.500" in German) was read as 500. `hasTwoReadings` does not know it, because no thousand begins with a zero. It is refused with the same words.

Tests that changed: four cases expected a stored amount with a sign ("1,250.00", now "1250.00"), and one typed "1,500" in dollars, which now has two readings, and types "1500". New: 24 cases, among them KWD and USD in `en` and `de` for both inputs. Before the repair 22 were red, 18 new ones and the 4 with a changed value; the other 6 new ones hold what must stay as it was. After it all are green.

**SHOULD 2.** `channels.create` and `channels.update` name `page: '/settings/channels'`; a case in `packages/server/test/assistant/rules.test.ts`, red before.

Both lines of `autobuild/FINDINGS.md` are marked CLOSED.

## Commands

| Command | Result |
| --- | --- |
| `pnpm install`, `pnpm db:setup`, `pnpm db:migrate`, `pnpm contract:record` | exit 0 |
| `pnpm typecheck` | exit 0, 58 of 58, after the merge and at the end |
| `pnpm lint` | exit 0, both times |
| `node tools/verify.mjs --only check` | exit 0, both times (80.3 s at the end) |
| `node tools/checks/frozen.mjs --reviewed`, `node tools/checks/e2e-gate.mjs --reviewed`, `node tools/checks/report.mjs --extras` | exit 0 each |
| `pnpm build:widget` | exit 0: KW2 8,127, KW3 15,124 bytes of 15,360 |
| `pnpm test` with `packages/inbox-widget-client`, `packages/inbox-widget-chat`, `packages/server/test/{inbox,shell,assistant,procedures,knowledge,billing-stage}`, `packages/server/test/isolation/{inbox,chat-script,regions}.test.ts`, `apps/client/test`, `packages/i18n`, `tools/build/test` | exit 0: 345 files, 8,205 passed, 552 s |
| `pnpm test` with `packages/blocks`, `tools/{dev,accept}/test`, `tools/test`, `tools/bundle`, `apps/client/test/inbox-setup` | exit 0: 120 files, 2,568 passed, 136 s |
| `pnpm test:e2e e2e/channels.spec.ts e2e/website-chat.spec.ts e2e/a11y/channels.spec.ts` | exit 0: 6 of 6 passed, 53.7 s |
| `node tools/accept/run.mjs --floor` | **exit 1**, see "Open" |

## First load (`pnpm bundle:report`)

- main 29de9b5ee alone, in a clean worktree outside the repository (removed): **344.85 kB**
- the branch: **345.43 kB** (0.58 kB more; at most 345.85 allowed)

## Open

- **Independent review** of this merge and of 144bfad8c, by an agent that did not see the work.
- `node tools/accept/run.mjs --floor` is red on the kept entries of main: its `test:e2e` stands as "fail" (stopped at 2,400 s; red on main alone too), and its `test:a11y` counts 46 where the floor is now 47. Recorded runs of both suites on this branch settle it (`pnpm accept:run --only test:e2e`, then `--only test:a11y`). No check of `pnpm verify` asks for it.

## Not verified

- The full `pnpm verify` and the full browser suite (the session runs them), so also the floors 241 and 47 as passed tests; `test:a11y` as a whole, `test:pwa`, `test:perf`, `test:second-factor`; the KPIs, K1, K2 and K6 among them.
- The rest of `packages/server/test/isolation` and `packages/permissions`.
- The new refusal of an amount was proven in tests, not looked at in a browser.
