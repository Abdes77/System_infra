# TUI04: the remaining briefs corrected against the merged tree (25 December 2026)

Read against the working tree (merge commit 4e033bbe17, main 67c333883b) and `origin/claude/final-build-tui05-f` with its bundle of work built ahead. Nothing was run but `ab.mjs validate`: valid, 29 steps, no error, the two warnings of before. S01 to S06 and S19 are unchanged. Every check and test minimum stays.

| Brief | Changed, and why |
| --- | --- |
| all with a screen | "Blocks first" with its four cases and the case of this step. S09a is (b); the editor steps and S11 to S14 are (d) with their line; S10, S15, S16, S16b bring no new screen. |
| S07 | People are searched through `useBuilder().api` with the limits of the contract (20 people, 80 characters). `UserPicker` is a pattern only: it needs a block's runtime. |
| S08 | No second loader: `useConnections` and its types came with TUI06. The brief says what differs from a data source (id not key, all operations). |
| S09a | Only added lines in the lookups: TUI05 changes the same functions. A dead line number went. |
| S09b | **Split.** It keeps the refusal: one check now answers for all objects together, so each problem is said once and main's texts for the others stay. The open workflow moves to the builder's context, because TUI05 mounts sections anew. |
| S09c (new) | The draft's problems (from S09b) and the rename of a workflow that uses something hidden. The body: the check says it already, its words get "or you may not see it". The role's condition: a notice from `previewApi.config.resolved()`, no second rule on the server. |
| S10 | Depends on S09c; `galleryFeatures()` as the pattern for the override; helpers that exist now; the refused tree change said twice (left by S05). |
| S11, S12 | They register their own shell entry. `packages/server/src` stays protected but for `procedures/approvals.ts` (S11) and `procedures/workflows.ts` (S12); the entry states a standing right, with a test for a person without it; a changed right is BLOCKED. No route, no menu line. `PageFrame` and its parts, `ownWork()`. The tests of the shell are in the first check, whose time is 1,500 s. S12: a limit of 0 allows none (main's new rule); order 96, since 95 is taken by scheduling. |
| S13, S14 | `ownWork()`, TUI06's parts, no route; the router, gate and shell are protected. S14: the search is read in the page, because a loader is not given the address; words for `account_waited`. |
| S15 | Checks what S03b, S11 and S12 made, and does the four limits. "No positive number counts as unset" was wrong since bundle 2: 0 counts. TUI05's list of shown fields only when it is in the tree. Title and reason follow. |
| S16 | Settings through `openSettings`; the number is the shell's; no lock for a member without the right. |
| S16b | `pnpm test:pictures` exists; the script writes its JPEG itself, because `picture()` writes PNG at twice the pixels to `.tmp`. |
| S17 | The entries, `me.shell`, a second person signing in and the notice of S09c join the table and the tries; `workflows.check` is run again after TUI05. |
| S18 | HOWTO by heading; main fetched before `shell`; the `NOT FROM BLOCKS` lines are handed over for `TBLK12`. |
| SPEC.md | 1 (S09c), 2.1 (limits with 0), 2.5 (screens by file), 4.4, 5 (shell, builder files, drawer), 6 (blocks first, `ownWork()`, main's new checks, merge done before S07), 9 (QU04.4 stands). |
| plan.json | S09c added; S10 waits for it; `protect` of S11 to S15; checks and reasons of S11 and S12; title and reason of S15. |

**Why the split.** With the rename S09b had about 16 files and two subjects; the limit of `autobuild/PLANNING.md` is about 12.

**How `protect` leaves one file open.** `ab.mjs` knows no exception, so the folder is written as patterns. Compared with all 868 files of `packages/server/src`: each step leaves out exactly its one file. A new file whose name begins like the open one (`app…`, `wo…`) is not caught by the patterns; the reviewer looks for it.

## Open

- The notice of S09c covers a condition on a hidden field. A record type hidden as a whole, and a published field that only the draft makes hidden, are told by the refusal alone.
- S01e's notices of a template upgrade have no source in a workspace; S09c names this in its report.
- `docs/design/part-60.md` section 11 has no row for TUI04: its pages need a line for `TBLK12`.
- Not verified: whether a change of the address' search runs a screen's loader again (S14 tests it); the size of pictures at `scale: 'css'`; the browser seconds; whether main's three parts of the suite are board order 112.
- TUI05 merges later with conflicts in `store.ts`, `Builder.tsx` and the catalogs: whoever merges second keeps `refused` and `refusedCode`.
