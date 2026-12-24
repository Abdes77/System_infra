# TAB1S01 review

Two problems found, both in `packages/experiments/src/check.ts`, both fixed with a test in `packages/experiments/test/check-run.ts` (runs in happy-dom and in node).

1. **Medium: a very long goal key could end the process.** A goal key has no upper length, so `text()` split a key of any length into a list of characters. A key of 2^28 characters ended Node with "heap out of memory" (100 million took 4.8 s). This broke "never throws". Now characters are counted only when the string has between `max` and twice `max` UTF-16 units; the answers for all other strings are the same as before. Test: "answers texts too long to be split into characters".
2. **Low: a list in `content` that lies about its length was accepted.** A proxy with length -1 was let through as valid content. One with length NaN also switched the size limit off, so 32 KB of text beside it passed. Now a length that is not a whole number of 0 or more gives `unreadable`. Tests: two cases in the rule "content is JSON". Run against the old `check.ts`, both inputs gave no problem.

## Checked

- The eight points with a Python program of my own that shares no code with the package: `9801, 118, 9950, 3383, 4819, 3789, 773, 8326`, all as in the brief. The draw was not changed.
- `checkTest` against every rule of the brief, by reading the code and the cases of the tests, among them `-0`, `'1e4'`, a share for a missing version and a goal key twice: each is refused.
- `nextState` against the brief, all 35 pairs; the types against the interface block of the brief.
- The shared files (`.dependency-cruiser.cjs`, `tools/checks/layout.mjs`, `pnpm-lock.yaml`): added lines only.
- Duplicates: the repository has two other FNV-1a functions (`packages/knowledge/src/text.ts`, `packages/config/test/gen.ts`). Neither hashes UTF-8 bytes or has the finaliser, and this package may import nothing, so the copy in `draw.ts` is needed.
- No copied file, no secret, no stub, no frozen contract file changed.

## Left as it is, for later steps

- As the brief words it, "no challenger above `a`" is not applied to `state: 'draft'`. The step that starts a test must check it again as `running`.
- `capMinor` and `uncutCapMinor` may be a fraction or negative, and a goal that is no `amount` may carry amount fields. The brief asks only for finite numbers. A step that stores them as whole minor units must refuse fractions itself.

## Commands run after the fixes

- `pnpm test packages/experiments`: 7 files, 228 tests passed.
- `ERP_SLOW_TESTS=1 pnpm test packages/experiments/test/split.slow`: 1 passed in 151 s.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0.
- `pnpm check:imports` and `node tools/checks/layout.mjs`: ok.
- The full `pnpm verify` was not run, as `autobuild/steps/TAB1-common.md` says for reviewers: the full run of the next step covers these two files.
