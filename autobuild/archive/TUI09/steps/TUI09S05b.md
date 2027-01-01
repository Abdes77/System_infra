# TUI09S05b · Form: an amount is never saved in a currency nobody chose

Rule 16 as it stands in autobuild/RULES.md holds: this step builds its screens.

Depends on: TUI09S05a. Steps are built one after the other in one tree (docs/DECISIONS.md, "TUI09 plan").

## Gate note

The gate does not run `pnpm verify` (it takes 1,000 s and more here; `autobuild/CHAIN_C.md`, difference 8). It runs this step's checks, `node autobuild/steps/tui09-checks.mjs static` (typecheck, lint and check side by side) and `node autobuild/steps/tui09-checks.mjs verified TUI09S05b`. So you run
the full verify once, when work and report are otherwise done (`pg_ctlcluster 16 main start` first):

0. Before EACH full verify (the reviewer's too), with no test, browser run or server of yours running, rebuild the local test database `erp_test`, and only that one; it grows with every run and slows cases into their time limits (`autobuild/FINDINGS.md`, T09F): `su postgres -c 'psql -c "drop database erp_test"' && pnpm db:setup && pnpm db:migrate`. No `with (force)`: a refusal means something still runs; find and end what you started. Nothing else runs beside the verify.
1. `node autobuild/steps/tui09-checks.mjs start TUI09S05b verify` starts it detached; `node autobuild/steps/tui09-checks.mjs wait TUI09S05b verify`, repeated until it prints `exit <code> in <n> s`. The log holds only for the code as it was from start to end: change no product file meanwhile or after.
2. `exit 0`: the report gets the line `Verify: exit 0 in <n> s`.
3. Another code: `node autobuild/steps/tui09-checks.mjs verified TUI09S05b` says whether only known reds failed (by file, title and kind of error, `KNOWN` in the script; an `Errors` line is never one). Only those: run each file alone with `pnpm test <file>`; the report gets `Verify: exit <c> in <n> s, known reds only` and
   `Alone: <file> exit 0` for each; the check runs them alone again itself. Anything else: repair and start again at 1, three full runs at most, then `STATUS: BLOCKED`.

**Reviewer:** if you changed nothing outside `autobuild/` and `docs/`, do not run the full verify; the builder's log still holds. If you changed code, run it once as `node autobuild/steps/tui09-checks.mjs start TUI09S05b review-verify` (`wait` the same) and put the `Verify:` line (and `Alone:` lines) into `TUI09S05b.review.md`. Never touch the builder's log or report.

**Side by side:** `static` and a few test files may run together (4 CPUs). The full verify, a browser run, a seed and a KPI run each alone (they share database, ports and time limits), and never `node tools/verify.mjs --only …` beside a full verify: it empties `.tmp/verify/`, where the full run writes.

**Rules that hold in every step:** every `fc.assert` is awaited or returned (with fast-check 5 a floating one cannot fail; the reviewer runs `git grep -n -E '^\s*fc\.assert\(' -- '*.test.ts' '*.test.tsx'`); every `page.`, `locator.` and `expect(locator)` statement in `e2e/` is awaited, and the reviewer looks for one that is not in every new or changed spec (board order 143); git only to read (`diff`, `show`, `log`, `status`), never `autobuild/ab.mjs`, no `playwright install`, no other agent. No limit raised, nothing skipped, retried or loosened. Report: `autobuild/reports/TUI09S05b.md`, line 1 `STATUS: DONE` or
`STATUS: BLOCKED`. Every default you take: one line for `docs/DECISIONS.md` (3 MB: never open it whole; add your lines under the heading "Final build, track TUI09", found with `grep -n`). A server procedure proven missing: `STATUS: BLOCKED` with the proof, do not build it. Stop every server and process you started.

**Every review runs, it does not only read** (chain session, 24 December 2026): the reviewer runs the step's own tests again whether or not it changed anything, tries to break the step with cases of its own (at least three, beyond the builder's), follows each new or changed function, setting, event and procedure to ALL its callers, and lists what it ran, tried and read in `TUI09S05b.review.md` under `Ran:`, `Tried:` and `Read:`. Only the one full verify is not repeated when no product file changed, because its log is tied to the content of the code.

## Outcome

A person who types an amount into an empty money field and saves gets it stored in the workspace's base currency, also when that currency is not known yet at the moment of saving. When it cannot be learned, the form says so and saves nothing.

## Read

- packages/blocks/src/blocks/form/{Component.tsx,copy.ts,model.ts}; packages/blocks/src/fields/{FieldInput.tsx,format.ts}
- packages/blocks/src/hooks.ts: `MoneyState`, `useMoney`, `NO_MONEY`; packages/runtime/src/data/RuntimeDataProvider.tsx `useMoneyImpl`; packages/api-contract/src/contract/money.ts, the head (`money.context` is `core`)
- packages/blocks/test/form/{helpers.tsx,copy.test.tsx,store-answers.test.tsx}; packages/blocks/test/fields/fields.test.tsx (money)
- only to read, never to copy: `git show origin/claude/final-build-tui06:packages/blocks/src/fields/MoneyControl.tsx` (track TUI06's input, comes later)

## Owns

- packages/blocks/src/blocks/form/money.ts (or .tsx, new), form/Component.tsx (the call, the state of Save, the message; no more)
- packages/blocks/test/form/money.test.tsx (new); packages/runtime/test/money/form.test.tsx (new, the real runtime with a slow and a failing `money.context`)
- packages/i18n/locales/en.json (`records.form.*`), ar-XB.json generated; docs/BLOCKS.md; docs/DECISIONS.md: `- TUI09S05b:` lines

## Do not change

- What the `protect` list of this step holds, and everything not under "Owns": the frozen contract tests, `docs/contracts`, `docs/design`, `docs/plan`, `docs/REQUIREMENTS.md`, `tools/checks`, `tools/accept`, the
  configurations of the test runners, existing browser specs, `.claude/`, `autobuild/` except your report.
- `packages/blocks/src/fields/**`: TUI06 rebuilds the money input there.
- `blocks/form/Component.tsx` beyond what "Owns" says, and `blocks/detail/Component.tsx`, unless "Owns" names them (TUI09S01 to S04 only: TUI05 and TUI06 build on them).
- The shared shell, the navigation and the tokens (`apps/`, `packages/ui`, `packages/runtime/src/nav`, `src/render`): track TUI01 alone changes them.
- No CRM word outside `templates/crm`; no right worked out on the screen; blocks read data only through the hooks of `@erp/blocks`; texts from the catalog; `start`/`end`; colours from tokens.

## Interfaces

- **The fault as it stands in this branch and in main (read in the code, prove it first):** the money input never asks `money.context`. A new amount (the field was empty, or was emptied and typed again) is always reported in `DEFAULT_CURRENCY`, USD, before and after the answer. The board order describes TUI06's input, which reads the text again when the answer comes but reports USD until then.
- **The repair stands in the form**, so that it holds with both inputs. A value the person typed while its currency was only the guess is remembered as guessed. When the context answers it is read again in `baseCurrency` by its major units, never by copying minor units: 12.50 USD (1250) becomes 12.500 in a currency with three decimals (12500), 12 in one without. An
  amount with more decimals than the base currency has is refused as an input error, never rounded, and stays visible or is asked again. After the answer an empty field starts in the base currency (`currency` of `FieldInput`).
- Not guesses, so never changed: the currency of a stored value, of a value from `copyFrom` or `defaults`, and of a value whose currency the person chose. Emptying a field with a stored currency and typing again keeps that stored currency.
- **Saving:** with a guessed amount and the context loading, a press on Save sends nothing, the button shows a waiting text and is off, and the save goes on by itself when the answer comes (once, with everything checked again: required, refused, conflict). The person may go on typing; Cancel ends the wait. Nothing is dropped silently.
- With a guessed amount and a failed context, Save is refused with a sentence of the catalog in an alert, nothing is sent, the entered values stay, and a later answer makes Save work. A context read before stays in use when a later read of it fails.
- A form without a guessed amount never waits and is never refused for this. A form without an editable money field does not ask `money.context` at all (`useMoney` always asks).
- A runtime without `useMoney` (`NO_MONEY`: ready, no context): as today, no wait; existing tests stay unchanged. Say in the report which clients that is.
- An input that says "not ready": give the form one place where a reason to wait is collected, so that another input can add one later; do not build a second use for it.

## Done when

- red first (say how you saw each): (1) typed and saved before the answer: no request, then exactly one with the base currency; (2) failed context: no request, the sentence, values kept; (3) typed after the answer in a workspace with EUR: EUR; (4) the same three in mode `edit` on an empty money field
- also: currencies with 0 and 3 decimals; too many decimals; two money fields; stored, copied and default currencies untouched; Cancel while waiting; a second press while waiting sends once; the form unmounted while waiting sends nothing; base USD
- a test with a small stand-in input that behaves as TUI06's (reports USD, then the same text in the base currency when the answer comes, with a currency choice) proves that the two fit: one request, right amount, a chosen currency kept
- `pnpm test packages/blocks/test/form packages/blocks/test/form-defaults.test.tsx packages/blocks/test/fields packages/runtime/test/money packages/blocks/test/standard.test.ts` passes, no existing test changed; `pnpm test:e2e e2e/blocks-form.spec.ts e2e/crm.spec.ts` passes unchanged
- the report has `Callers:` (every place that renders `FieldInput` or saves a money value without the form: list, board, detail, quick-add, CSV, filters, builder; for each: covered, saves no money, or a gap), `With TUI06:` and `Save place: packages/blocks/src/blocks/form/Component.tsx:<line>`
- the gate note's full verify is done and its lines stand in the report

**Reviewer:** run the tests yourself and plant at least four faults (send while waiting; copy minor units; drop the failed-context refusal; change a stored currency); each must turn a test red. Undo them, and list them under `Planted:`.

## Out of scope

- The input itself, a choice of currency, converted values (TUI06); the USD default of a list filter without a currency (name it under `Callers:`).
