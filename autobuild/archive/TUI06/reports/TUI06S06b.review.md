# Review of TUI06S06b · The money flow end to end, and the seams of the money part

Two problems found and fixed. No full `pnpm verify` was run after my changes: the brief replaces it, for the reviewer, by the plan's checks. The builder's `Verify:` line is from before them.

## Found and changed

1. **Low to medium, correctness: a currency the person chose could still be replaced by the base currency.** The brief forbids it. With EUR chosen in a SEK workspace, the money context lost and read anew (the runtime resets its queries when the user's rights change, `clearClient` in `packages/runtime/src/data/cache.ts`), and the amount typed on in that moment, the input took the text for one typed before the first answer and turned 13 EUR into 13 SEK. `MoneyControl.tsx` now reads again only what was typed while nobody had named a currency. Test in `packages/blocks/test/fields/money.test.tsx`: "nor when the amount is typed on while the context is read anew"; it failed before the change. The loss was reproduced at the field; that a change of rights causes it was read in the code, not run.
2. **Low, test: the journey failed when the default company is in EUR.** The brief wants it to pass with a company whose currency is the base. For base EUR it took USD as the second currency, but the company every workspace starts with is in USD, so USD is in use already and the page does not offer it: the test ran into its 30 s limit. It now takes the first of EUR, USD and GBP that `money.context` does not list. Run with a default company in EUR: failed before, passes now.

Two lines `- TUI06S06b (review):` are added to `docs/DECISIONS.md`.

## Looked at and left

- The builder's line in `docs/DECISIONS.md` says the journey "also proves that a rate typed in settings needs no reload". It proves less: the gallery page opens for the first time after the rate is typed, so its rates are read then anyway. The proof for a page that is already open is `apps/client/test/money-seams.test.tsx`, which does fail when the mutation is not named `money`.
- A save sent before the context is there stores USD (reported by the builder; the `form` folder is not this step's).
- If a currency was chosen, the context is lost, and the amount is cleared and typed anew in that moment, the input starts again as a new value, in the base currency. The person sees it in the select.
- The clean-up of the journey stands at its end, not in `finally`: after a failure its company, currency list and rate stay until the next run makes a new database (reported by the builder).
- Statements of the two `e2e` files: each `page.`, `locator.` and `expect(locator)` statement is awaited; the bare `expect` calls are on plain values.
- The shared helpers (`controls.ts`, `countries.ts`): same behaviour as the copies they replace. The select's class now has the `disabled:` part everywhere, which only shows on a disabled select.
- The two money pages use the default `staleTime` of 0, so a company changed on one page is read anew when the other opens.
- The two tests of S05 that were removed held exactly the behaviour the brief replaces; the new ones cover both cases.
- No frozen contract file (`packages/*/test/contract/**`, `docs/contracts/**`) and no path of the plan's `protect` list changed. No file was copied, so `THIRD_PARTY.md` needs no row. No permission, tenant or server code changed. The saved sign-in lies under `.tmp/`, which git ignores.

## Ran

- `pnpm test:e2e e2e/money-settings.spec.ts`, final code, twice, each on a fresh database, the first without a saved sign-in: 1 passed each, 14.3 s and 14.9 s (limit 16).
- The same with a temporary spec before it (removed again) that makes a default company: in SEK 13.1 s passed, in EUR 13.0 s passed; the old line with EUR: failed.
- The plan's test command with `packages/blocks/test/fields` and `money-seams`, `countries` and `connections` of `apps/client/test` added: 18 files, 428 tests passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each. The plan's text checks of `journey.ts` and of the report's lines hold.
- Planted faults, each taken out again (`git diff --stat` the same before and after):

| Fault | Result |
|---|---|
| the typed text not read again when the context arrives | 5 tests fail |
| a stored value treated as new | 1 fails |
| `props.currency` ignored | 1 fails |
| the held currency ignored without a select | 1 fails |
| the change of the default company not named `money` | 2 fail |
| the change of the currency list not named `money` | 2 fail |
| applying a pack not named `money` | 1 fails |
| saving a company not named `money` | 1 fails |

Not run: the gallery specs with a company there and `pnpm kpi:k6`; both rest on the builder's report.

## Read

- `autobuild/steps/TUI06S06b.md`, its checks in `autobuild/plan.json`, `autobuild/reports/TUI06S06b.md`, the reviews of TUI06S01a, S01b, S03, S04, S05 and S06a (not their diffs again; S02a's review was not read), the end of `verify-TUI06S06b.log`
- The whole diff of the step
- `packages/blocks/src/fields/{MoneyControl,DraftControl}.tsx`, `packages/runtime/src/data/money.ts`, parts of `cache.ts` and `RuntimeDataProvider.tsx`
- `apps/client/src/views/settings/currencies/{queries.ts,UsedCurrencies.tsx}`, part of `legal-entities.tsx`, `apps/client/src/page-data.ts`, part of `api.ts`
- `packages/server/src/money/currencies.ts` (the usable currencies)
- `e2e/helpers.ts`, `e2e/a11y/scan.ts`, `e2e/fixtures/gallery/README.md`, `playwright.config.ts`
