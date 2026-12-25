STATUS: DONE

`apps/admin/src/routes/connectors.tsx` is now `origin/main`'s version (`4258035c0`), taken with `git show`. The diff, read before applying, was only `className="whitespace-normal"` on the hosts and operations cells and their line breaks.

Also: one line at the end of `docs/DECISIONS.md`; `TSCH2-09-2` in `autobuild/FINDINGS.md` marked as repaired.

Done when:

- `pnpm exec playwright test --trace off e2e/admin/connectors.spec.ts`: `1 passed (11.3s)` ("the owner reads the connector types from the navigation"). Afterwards `ps` showed no dev stack, vite, stripe-mock or renderer process.
- `node tools/verify.mjs --only typecheck`: exit 0, `verify: pnpm typecheck ok in 6.7 s`.
- `node tools/verify.mjs --only lint`: exit 0, `verify: pnpm lint ok in 3.1 s` (93 warnings, 38 infos, no errors).
- `node tools/verify.mjs --only check`: exit 0, `verify: pnpm check ok in 54.9 s`.
- `git diff --quiet origin/main -- apps/admin/src/routes/connectors.tsx`: exit 0.
- `grep -q 'TSCH2S09a.*reuse existing' docs/DECISIONS.md` (plan check): exit 0.
- No full `pnpm verify` was run, as the brief says; TSCH2S09b runs it next, together with the other acceptance suites.

Deviations: none.

Skipped: none.

Code search (rule 14): none needed; the repair was reused from `main`.
