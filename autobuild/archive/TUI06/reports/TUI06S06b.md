STATUS: DONE

# TUI06S06b · The money flow end to end, and the seams of the money part

Verify: exit 0 in 1795.9 s
(Local `erp_test` dropped and rebuilt with `pnpm db:setup` and `pnpm db:migrate` just before; `verify-TUI06S06b.log` of this step ends `verify: ok in 1795.9 s`, its `.done` holds 0. 72,760 tests passed, 50 skipped by the suite itself. No code file changed after it started.)

Browser seconds: 14.8
(The slower of the last two runs alone, 13.4 and 14.8 s; 11.6 s after other specs. Limit 16, so about 1 s is spare on a cold start.)

First load: 324.48 kB (`pnpm kpi:k6`, limit 350; S06a had 324.35). `autobuild/kpi.json` and `docs/KPI_LOG.md` were put back. No `@erp/ui` part that is new to the pages.

## Done when

- **The journey passes alone, twice in a row**: `pnpm test:e2e e2e/money-settings.spec.ts`, two runs on the final code, each on a fresh `erp_e2e`: `1 passed` each. **With a company there before it**: in the run below, `1 passed` (11.6 s). Its four scans (company drawer, pack dialog, rate drawer, gallery page with field, value and figure) have 0 serious or critical findings.
- **The gallery specs with a company there** (one run, `61 passed (6.4m)`, exit 0; a temporary spec, first in the list reporter and removed since, called `ensureCompany` and made `Gallery AB`, SE, SEK):

  | Spec | Result |
  |---|---|
  | `e2e/a11y/calendar` | 1 passed |
  | `e2e/a11y/role-apps` | 7 passed |
  | `e2e/blocks-actions` | 4 passed |
  | `e2e/blocks-board` | 5 passed |
  | `e2e/blocks-calendar` | 9 passed |
  | `e2e/blocks-form` | 3 passed |
  | `e2e/blocks-list` | 1 passed |
  | `e2e/device/wipe` | 7 passed |
  | `e2e/modal` | 4 passed |
  | `e2e/money-settings` | 1 passed |
  | `e2e/rtl` | 5 passed |
  | `e2e/signin` | 7 passed |
  | `e2e/skeleton` | 4 passed |
  | `e2e/support` | 2 passed |

- **What stays in `gallery`** after the journey: its company, archived, with its country rules applied. The currency list is set back, its rate and its two items are removed. If a test fails half way, its rows stay until the next run makes a new database. After `ensureCompany`: `Gallery AB`, not archived.
- **Plan's checks**: the test command, the word checks, typecheck, lint and check exit 0; `docs/DECISIONS.md` has seven `- TUI06S06b:` lines. In both `e2e` files each `page.`, `locator.` and `expect(locator)` statement is awaited.

## Repairs

1. **An amount typed before `money.context` has answered** (`fields/MoneyControl.tsx`): read again in the base currency when the answer comes. Tests in `packages/blocks/test/fields/money.test.tsx`: SEK with focus and selection kept, JPY with "12.50" (with a select and with one currency), a refused text, a stored USD value (untouched, edited, cleared and typed again), a value from outside, `props.currency`, a chosen currency, a context that fails. Also seen in Chromium with the answer held back: USD became SEK, focus and caret stayed.
   Two tests of S05 held the behaviour this step's brief replaces ("a value typed while the context loads stays ... with its currency" and the same for a refused text); they are replaced by the new ones.
2. **Found with it**: with one usable currency, an amount refused in the base currency was judged in the old currency at the next key. Test: the case "one currency".
3. **Second copies of helpers**: `usePhone`, the classes of a native select (three copies, one in `connections.tsx`) and of a table's head, and the names of a country and a currency now stand once in `views/settings/parts/` (`controls.ts`, new, and `countries.ts`). Tests: two cases in `apps/client/test/countries.test.ts`; the pages' own tests are unchanged and pass.
4. **Test gap closed**: nothing proved that a change on the real pages reaches a block. `apps/client/test/money-seams.test.tsx` (new) mounts each real page beside a real value and input in the real provider: a rate added and removed, a currency added and removed, another default company.

Three faults planted and taken out again, each caught by one test: the rate's mutation not named `money`; the held currency ignored without a select; the value from outside ignored.

## Seams looked at, nothing to repair

- Page and `loadData` of both pages use the same object and `pageAllowed`. The menu does not exist yet (TUI06S15b).
- Every money mutation of the two pages has a key that starts with `money`.
- Open findings left: a rate that somebody else removed answers `NOT_FOUND` with the general text (a feature that is off gives the same code, so "removed" could be false); the last write wins on the currency list, and a country can change between opening and applying the pack dialog (both need a contract change); the shared `DialogContent` in right-to-left and the order of dates in right-to-left sentences (shared parts).

## For the reviewer

- **A save can still be sent before the context is there.** The form does not know that the input waits, so a new amount saved within that moment is stored in USD. The `form` folder is not ours.
- An input that is taken away before the answer comes (another page) leaves its USD value as it is; mounted again, it sees a stored value.
- The gallery page was also looked at in Chromium with a temporary spec (removed): 1280 px, 390 px without sideways scrolling, and `ar-XB` at 1280 px, the last two scanned without findings.

Plan changes needed:
- **TUI06S15a**, and the sentence of this step's brief about the base: every workspace starts with a default company without a country, in USD (`packages/server/src/provision.ts`). So the company of `ensureCompany` or of the journey is not the default, and the base stays USD unless a test calls `money.entities.setDefault`. The page's empty state ("Add your company") cannot be reached on a seeded workspace.
- **TUI06S15b**: the money journey takes up to 14.8 of its 16 s; there is little to give to other files.
- No fault in `tools/seed` was found.

Deviations:
- The journey's own company is archived at the end, because it is not the default one; the brief expected it to stay the default.
- A line about `e2e/journey.ts` in `e2e/README.md`, and an import in `connections.tsx` (a file S01a changed), are outside "Owns".
- The clean-up stands at the end of the test, not in `finally`.

Existing code (rule 14): platform-specific, so only the repository was searched: `findings`, `call`, `signIn`, `unique`, `nameIn` and `reread` are reused. No package added, no file copied.

Skipped: none.
