# TUI18: second merge of main, 25 December 2026

Merged into `claude/final-build-tui18-f`: main 55ff2d86d (base f91b68c12) and main 4cdcc8344 (base 55ff2d86d). It brings the shared shell of TUI01 under the three setup pages. Written by the agent that made the merge; an independent review is still owed (section "Open").

Commits: fd67893ab the merge of 55ff2d86d; 9591953f4 the menu entries and repairs; bbe456693 both brought into the track after S22; 1e848973e the merge of 4cdcc8344; a311b166b main's frame, table head and select; then the one with break 4, this file and the readings.

## Conflicts

| Merge | File | Resolved |
| --- | --- | --- |
| 55ff2d86d (9 files) | `apps/client/src/router.tsx` | main's: a page is a file in `screens/`; our route list is gone from it. In 9591953f4 only the header comment names our three addresses |
| | `packages/i18n/locales/en.json`, `ar-XB.json`, `packages/i18n/src/init.ts`, `packages/i18n/test/i18n.test.ts` | both sides |
| | `autobuild/kpi.json` | main's readings, and those only our branch has |
| | `.dependency-cruiser.cjs` | both entries |
| | `docs/DECISIONS.md`, `docs/KPI_LOG.md` | both, main first |
| 9591953f4 (1 file) | `docs/DECISIONS.md` | both |
| 4cdcc8344 (3 files) | `.dependency-cruiser.cjs` | both entries (`inbox-widget-chat`, `posts-wire-google`) |
| | `docs/DECISIONS.md`, `docs/KPI_LOG.md` | both, main first |

Compared afterwards by a script, for each file: a file only one side changed is that side's in the merge; of a file both changed, each line either side added is there and none it removed came back.

- 55ff2d86d: 9,296 added lines. Not in the merge: lines of `router.tsx` (above), our older K1 and K6 readings, and a line of each catalog that got a comma.
- 4cdcc8344: 4,351 added lines, none missing.
- Both catalogs, compared value by value: 1,743 and 995 changed values, all in the merge.
- S22's repairs in `FactForm.tsx`, `WebsiteSource.tsx` and `ai-page.tsx` are in; the first two were not touched by the merge.

## Who sees the three entries

| Entry | Address | Feature | Right | Order |
| --- | --- | --- | --- | --- |
| `channels` | `/settings/channels` | `inbox.core` | `customize` | 92 |
| `ai-replies` | `/settings/ai-replies` | `inbox.ai.reply` | `customize` | 94 |
| `knowledge` | `/settings/knowledge` | `knowledge.core` | `customize` | 96 |

- All three stand in Settings, for a member who holds `customize` in a workspace that has the feature. The features are off unless granted. They are not sold apart, so nobody is shown a lock.
- The server decides: the entries are registered in `packages/server/src/procedures/inbox.ts` and `knowledge.ts`, `shellOf` (`packages/server/src/shell/answer.ts`) picks them and `holds` (`rights.ts`) checks the right. The client draws what `me.shell` holds.
- Seeing an entry gives no data: each procedure behind the pages checks feature and right itself. Main changed some of them for the knowledge base (audience, profile, `readKnowledge`); resolving the merge changed none.
- The page checks the same feature and right again (`parts/access.ts`, from `routes.ts`) and shows the not-found page to everybody else.
- Tests: `packages/server/test/shell/entries.test.ts` (each feature alone, all but each, each grant, the four roles); `setup-pages.test.ts` (new: the entries say what the client's table says; red with a wrong feature planted in `inbox.ts`); `apps/client/test/inbox-setup/routes.test.tsx`; `e2e/channels.spec.ts` goes in through Settings.
- The S22 review proposed the same entries, word for word.

## Files of both sides that touch isolation, permissions or sign-in

- `packages/server/test/billing-stage/matrix.test.ts` and `apps/client/src/api.ts` (first merge only): additions of both, no shared lines.
- `tools/checks/layout.mjs`, `egress-allow.json`, `pins.mjs`, `.dependency-cruiser.cjs`: additions only.
- `isolation/world.ts`, `isolation-inputs/*` and the permission matrix: only main changed them.

## Breaks no conflict showed

1. Four client tests were red: their `me` had no `shell`. The harness gives it now; no assertion changed.
2. On a phone "Save" of AI replies stood behind the app's bottom bar. It now stands above it, by `useBottomBarHeight`, moved out of `scheduling.tsx` into `settings/parts/bottom-bar.ts`.
3. The same once more, found by looking at the page: the hook measures at the resize, before the shell has drawn the bar, so on a window that becomes a phone's "Save" still lay under it. `ai/use-bar-offset.ts` measures again a frame later. The new step in `e2e/a11y/channels.spec.ts` is red without it and green with it.

4. The knowledge page said things main had made untrue; no test was red. Main's TWS5 gives a fact an audience (`public`, `internal`), three more origins (`file`, `public`, `answer`), and the setting `ai.sends`, which can keep every fact from the AI; a website source is then `ready` with the code `ai_off`. The page showed a raw key for the new origins, said the AI "always has" and "may tell customers" an internal fact, and did not mention `ai_off`. Now each has its words, an internal fact is marked in the list and in "Try a question" and not counted, and a sentence says when the AI gets no fact. Tests in `knowledge-facts` and `knowledge-website`; one compares the origins with the contract, so the next new one is red.

## Parts joined with TUI06's

| Ours | Now |
| --- | --- |
| section, title and help of `parts/page-frame.tsx` | main's `PageFrame`; ours adds who may open the page and the links between the three. The pages are 936 px wide instead of 1,152 |
| `HEAD` in `parts/looks.ts` | `TABLE_HEAD_CLASS` of `@erp/blocks` |
| `SELECT` in `parts/looks.ts` | main's `SELECT_CLASS`, with 44 px and 16 px text on the phone |
| `issuesOf` from `connections.tsx` | from `parts/problem.ts` |

Changed in main's part: `PageFrame` has one optional property, `titleSlot`, for a title that can take the focus. A page that does not name it is drawn as before (test in `settings-parts.test.tsx`).

Ours that stay, because they do more:

- `form-drawer.tsx`: can be closed while a send is on its way, takes the note of a conflict with "read again", is off with a reason in a read-only workspace, and gives the focus to the title when its opener is gone. TUI06's stays open while it saves and asks before typed words are lost, which ours does not.
- `query-state.tsx`: keeps the list on screen when a later reading fails; `PageStateView` puts the error in its place.
- `conflict.tsx`, `use-send.ts`, `error-text.ts`: lost answers and versions; TUI06 has no counterpart.
- `useIsMobile` (768 px) and not `usePhone` (640 px): our tables are too wide for the widths between.

## Commands

| Command | Result |
| --- | --- |
| `pnpm install`; the test databases dropped; `pnpm db:setup`, `pnpm db:migrate` | ok |
| `pnpm typecheck` | ok, 58 of 58 |
| `node tools/verify.mjs --only check` | exit 0 |
| `node tools/checks/frozen.mjs --reviewed` | ok, 54 files |
| `apps/client/test`, `packages/server/test/shell`, `packages/i18n` | 2,146 passed |
| `apps/client/test`, `packages/i18n`, after repair 4; `pnpm typecheck` again | 2,042 passed; ok |
| `packages/server/test/{shell,isolation,permissions,inbox,knowledge,procedures,billing-stage}`, `tools/build/test`, `tools/seed` | 7,857 passed |
| `pnpm test:e2e` with 13 files: `channels`, `website-chat`, `inbox`, `signin`, `members`, `navigation`, `two-users`, `connections`, `org-units`, `a11y/{channels,inbox,shell,connections}` | 38 of 38 passed; before repair 3 |
| `pnpm test:e2e e2e/a11y/channels.spec.ts`, after repair 3 | passed, 15.0 s (11.8 s before the new step) |
| `pnpm test:e2e` with `channels`, `website-chat`, `a11y/channels`, and `node tools/verify.mjs --only check`, after repair 4 | 6 of 6 passed, 31.4 s of 40; exit 0 |
| `pnpm build:widget` | 14,802 bytes of 15,360 |
| `pnpm kpi:k6 --gate` | exit 0 at the first run: navigation p95 58.7 ms; no red warm start |
| `pnpm kpi:k1 --gate` | exit 0: 0 leaks, 4,238 cases; tables 140 of 140, procedures 327 of 327, jobs 74 of 74 |
| `pnpm verify`, once, nothing beside it, at 6dbee0d5b | **exit 0**: 138,650 passed, 0 failed, 84 skipped; 4,165 s (2,758 s at the first merge) |

## First load (`pnpm bundle:report`)

- main 4cdcc8344 alone, in a clean worktree: **345.52 kB**
- the merge: **346.10 kB** (0.58 kB more; at most 346.52 allowed)

The target is 350 kB. Main alone has grown by 20.89 kB since the first merge (324.63 kB at f91b68c12); its own reading in `autobuild/kpi.json` still said 325.57 kB.

## Open

- No screen lets a person choose a fact's audience or `ai.sends`; both can be set through the API only. For S23 or S24 to plan.
- **Independent review of this merge**, by an agent that did not see the work: it decides who sees three menu entries.
- `/settings/scheduling` (TUI17) uses `useBottomBarHeight` directly and probably has the fault of repair 3. Not tried and not changed: it is main's screen.
- `meta/meta-flow.ts` makes two or more calls after one press; another person signing in between them is not guarded (S23).
- Order 92 is also that of Scheduled imports (TUI06); by key, Channels stands before it.
- What the S22 review left open: a fact edited after a lost answer can be stored twice; "Test" clears "not known" at a channel's row; the cause of the K6 run that was red once in S22 is unknown. It did not come back here.

## Not verified

- The browser suites not named above, `test:a11y` as a whole, `test:pwa`, `test:perf` and the other KPIs.
- The three pages at 936 px were looked at on a wide screen in English only; a list with every kind of channel was not.
