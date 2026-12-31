STATUS: DONE

Step built ahead in a worktree: all other texts of track TUI05 (267 keys; 297 with S01).

Verify: exit 0 in 3390 s

*Orchestrator:* this is the shared full verify of S01b, S20, S05, S08 and S10 (board order 159), on the reviewed step and main 42dad6d6b: 89,238 tests passed. Every other run named in this report is the builder's own, before the review and that merge.

## Done when

- `put-texts.mjs <worktree> later`: "267 texts".
- `node autobuild/steps/tui05-checks.mjs keys TUI05S01b`: "267 keys", exit 0; `... keys`: "297 keys", exit 0.
- `pnpm i18n:test-language` run again: exit 0, both locale files unchanged (sha1).
- `git diff --stat`: en.json, ar-XB.json, packages/i18n/src/init.ts, packages/i18n/test/i18n.test.ts, plus this report. All under "Owns".
- Through `tui05-checks.mjs heavy` and `tui05-iso.sh S01b`:
  - `pnpm test packages/i18n/test packages/formula/test/messages.test.ts`: exit 0, 2 files, 15 tests.
  - `node tools/verify.mjs --only typecheck`: exit 0.
  - `node tools/verify.mjs --only lint`: exit 0.
  - `node tools/verify.mjs --only check`: exit 0.
- Full verify: left out (built ahead); the orchestrator runs one for several steps.

## Read of the diff

- Groups sit beside their neighbours or at the end of their parent; `views` is last in en.json and in `NAMESPACES`, and was added to the test's expected list.
- The catalogs are i18next, not ICU: `{{name}}` is a placeholder, single braces (number pattern hint, `{seq}`) are literal text; plurals use `_one`/`_other`.

Deviations: none beyond the rules for building ahead (no full verify, no commit). No default taken, so no line in docs/DECISIONS.md.

Skipped: none.
