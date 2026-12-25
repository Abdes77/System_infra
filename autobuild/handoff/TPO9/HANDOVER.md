# TPO9: a follow-up kept as a patch, not applied

`marks-linear.patch` (board order 870) is made against commit 31a198e21; sha256 `cd5864fa018193af4689da034353261e49e6bf743c06be88c1916917b8f172d3`. It makes three slow text patterns of `packages/posts` linear with the same answers (one in `src/text.ts`, two in `src/stand-in/words.ts`), with counted tests. It goes in as its own small pull request after the bundle (pull request 250) is in `main`: `git apply autobuild/handoff/TPO9/marks-linear.patch`.

Reviewed on Opus by an agent that did not see the work. Full `pnpm verify` with the patch applied to 31a198e21 (which holds `main` fccd63fb6), 25 December 2026: exit 0 in 2,953 s; 2,507 test files passed, 34 skipped; 114,452 tests passed, 63 skipped. Not run with it: `pnpm test:e2e` (no app imports the package).

Left: `look()` in `packages/posts/src/stand-in/words.ts` (used by tests only) takes time that grows with the square on made-up texts, about 2.5 s for 20,000 signs.
