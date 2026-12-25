STATUS: DONE

# TUI06S14a · Connected accounts on the Connections page

No real vendor was tried: no connector in main has OAuth, so every account state and every `start` is proven against a fake API in component tests. `connectors.oauth` is not switched on in the seed.

Files: `apps/client/src/views/settings/oauth-accounts.tsx` (new: `AccountState`, `useOAuthReturn`), `connections.tsx` (one hook call, the notice, one line in the name cell), `apps/client/test/oauth-accounts.test.tsx` (new), `e2e/data-from-outside.spec.ts` (last leg), `packages/i18n/locales/{en,ar-XB}.json` (`connectors:oauth.*`), `docs/DECISIONS.md`. `test/connections.test.tsx` did not need a change.

## Done when

- **Component tests** (each state of point 1, one failing status among several, each refusal of `start`, each text of points 3 and 4, unknown codes, `oauth=ok` with an old, a fresh and no `connectedAt`, other parameters kept) and **feature off** (no `oauth.*` call, no state, no button, a failure in words, the neutral sentence) and **only `https:` is opened**: `pnpm test apps/client/test/connections.test.tsx apps/client/test/oauth-accounts.test.tsx packages/i18n` gives `Test Files 3 passed (3)`, `Tests 90 passed (90)`.
- **Browser**: `pnpm test:e2e e2e/connections.spec.ts` (unchanged): `2 passed`. `pnpm test:e2e e2e/data-from-outside.spec.ts --repeat-each=2`: `2 passed` (it runs alone on a freshly built `erp_e2e`). No `waitForTimeout`; every `page`/`expect` statement of the leg is awaited.

Browser seconds: 2.1

The new leg's own step time in three runs (Playwright's JSON reporter): 2.1, 2.1, 1.8 s (two page loads and one scan). Whole test before the change 21.0 and 17.4 s, after it 25.6 and 19.1 s: the other legs vary by more than the leg adds.

- **Plan checks**: `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` each `verify: ok`.
- **Full verify**, after dropping the local `erp_test*` databases, `pnpm db:setup`, `pnpm db:migrate`: `Test Files 1818 passed | 27 skipped`, `Tests 73217 passed | 50 skipped`, `verify: ok in 1969.7 s`.

Verify: exit 0 in 1969.7 s

First load: 328.93 kB

(`pnpm kpi:k6`, limit 350; `autobuild/kpi.json` put back and the line it added to `docs/KPI_LOG.md` removed. No `@erp/ui` part that no page used before.)

## Reviewer order 330

This step has no form or settings panel; "Connect" sends `{ connectionId }` only.

## Reuse (rule 14)

Searched the client and the packages for a date formatter, the product's name and the refusal helpers. Used `issuesOf` of `parts/problem.ts`, `t('common:brand')`, `Intl.DateTimeFormat` and `@erp/ui`'s `Button` and `Alert`. Nothing generic was written and no package added.

## Deviations

- The brief's list for `refreshFailedCode` misses what a refused refresh mostly stores: the vendor's own error as `oauth_<error>` (`refresh.ts`, `vendorErrorCode`). The RFC 6749 errors and `oauth_vendor_error` have one text, "<vendor> refused to renew the access". The gate's codes are never stored by `refresh.ts` today; they have their text as asked.
- The other choices are the `- TUI06S14a:` lines in `docs/DECISIONS.md`.

## Skipped

- A live sign-in at a vendor: there is no connector with OAuth (out of scope), so there is no `docs/HUMAN_TODO.md` entry.
- The account states were not seen or scanned in a real browser (none can appear there); the browser scans the return message only. The whole browser suite was not run locally.
