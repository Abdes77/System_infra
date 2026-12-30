STATUS: DONE

Independent review of the staged merge of `origin/main` (79c123d8e2) into track TPO11 (eb62b7863e); merge base 29de9b5ee. Not committed.

## Verdict

The merge is right. No changes needed; nothing was edited but this report.

## Findings

1. **Only this track's work, nothing of main lost.** Outside `autobuild/` the index differs from main in 268 files: the track's own, the shared lists (`.dependency-cruiser.cjs`, `pnpm-lock.yaml`, `tools/checks/layout.mjs`, the `./restli` export of `packages/ads-wire-linkedin/package.json`, `docs/DECISIONS.md`), `packages/ads-signals/test/source-tokens.ts` and `packages/ads-wire-google/test/fields.ts`. No file is deleted. Every file main changed since the base is staged. Against HEAD, the one staged file that main did not change is `fields.ts`.
2. **`docs/DECISIONS.md`.** The only file both sides changed. Compared line by line (with counts) with base + both sides: none lost, one added (the line of this merge). No marker. The lines that stand twice stand twice in main and in HEAD too.
3. **`fields.ts` is d2c1137d32's version of the file, byte for byte.** Old and new pattern:
   - Same `bare` text for 2,000,000 generated valid JSON texts (escapes, `\"`, `\\` at the end, empty strings, blanks in and out of strings, U+2028/U+2029, lone surrogates) and for all 9,492 valid texts of up to 6 characters over 11 critical characters: 0 differences. This is a test, not a formal proof; in valid JSON both patterns also describe the same strings.
   - Both refuse a doubled member, `1.0`, `1e3`, `-0`, `\/` and `\u0061`; both accept spaced JSON with `\\` and `\"`.
   - 7 MB, 30 MB and 60 MB of plain characters pass with the new pattern.
4. **Note, not blocking: the stack failure was not reproduced at 6 or 7 MB.** On this machine the old pattern passes 7 MB (fresh process, worker, five V8 settings; `media.test.ts` 3 of 3 with the old file, in a copy outside the repository). It runs out of stack above 8,388,427 characters. So the comment in `fields.ts` and the line in DECISIONS ("ran out of stack on the 6 MB") repeat TVSP2's finding from a whole run; this review does not confirm it. The change is still safe and gives more room.
5. **Note, not blocking: the new pattern has a lower limit for escapes.** It runs out of stack above about 3.35 million escape pairs in one string (6.7 MB of nothing but escapes); the old one passed 3.5 million. That is above the request gate of 6,291,456 bytes, and base64 has no escapes. It would throw, never pass wrongly.
6. **What main brought does not touch what this track relies on.** No change since the base in `packages/posts`, `posts-wire-google`, `ads-wire-linkedin`, `ads-signals`, `tools/posts`, `tools/checks`, the dependency rules or the lock file. The changed `tools/test/vitest-projects.test.ts` passes on the merged tree.

## Commands

- `pnpm test packages/ads-wire-google/test/media.test.ts packages/ads-wire-google/test/attacks.test.ts tools/posts packages/posts-wire-linkedin`: exit 0, 30 files, 6044 tests.
- `pnpm test tools/test/vitest-projects.test.ts packages/ads-signals packages/linkedin-restli packages/ads-wire-google packages/ads-wire-linkedin packages/posts`: exit 0, 159 files, 20746 tests.
- Throwaway scripts outside the repository for findings 2 to 5; the comparison of the patterns took 23 s.
- Not run, as asked: full verify, typecheck, lint, check.
