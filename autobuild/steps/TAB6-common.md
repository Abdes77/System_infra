# TAB6: what every step shares

Track TAB6 lets a mail of the platform be sent in two wordings and puts the better one into use without a deployment. Your brief and this page are all you read, besides the files they name. Below, "the spec" is `autobuild/SPEC.md`; what you need of it is quoted here.

## Rules (CLAUDE.md, the spec)

- Tenant data only through `getTenantDb(tenantId)`; writes only through `commitChange`; no SQL that names a platform table and a tenant table together. Ids from `newId()`; times in UTC; money in minor units with a currency code; conditions are JSON; no `eval`, no dynamic import from data.
- Staff-only code only in `packages/blocks-staff`, `packages/api-contract-admin`, `packages/server-admin`, `apps/admin`. Built-in text comes from a catalog. Logical directions (`start/end`), colours from the design tokens.
- Migrations: 4350 to 4359 only, additive, never edited after they were applied anywhere but on this machine.
- **Rule 14**: before you write a piece that is not specific to this product, look for an installed or maintained package (MIT, MIT-0, Apache-2.0, BSD, ISC, Unlicense, PostgreSQL). Copy nothing from the projects `CLAUDE.md` lists. Say in the report, line `Rule 14:`, what you looked for and took.
- Fix the code, never weaken a test, a check or a limit. No skip, no retry, no longer timeout.
- The clock is an argument of every function that decides by time.
- Nothing here may stop a hosted app from starting. No page of the app asks the test engine.
- Never change `autobuild/{ab,coord}.mjs`, `RULES.md`, `ORCHESTRATOR.md`, `PLANNING.md`, `kit/`, `autobuild/plan.json`, or any file of `autobuild/steps/`: the gate undoes it and fails the attempt.
- Commit nothing (only TAB6S10 commits its merges).
- A decision a later reader needs goes as one line into `docs/DECISIONS.md` under `## Final build, track TAB6` (added lines only), and into your report, line `Settled details:`.

## Commands

- `pg_ctlcluster 16 main start` before any database command. `pnpm db:migrate`, `pnpm db:migrate --target test`, `pnpm db:migrate --target split` after a migration.
- One file: `pnpm test <path>`. 
- **The three phases**: `node autobuild/steps/tab6-checks.mjs phases` runs typecheck, lint and check side by side (124 s on 24 December 2026 without a cache, 81 s with one; they do not disturb each other). Every gate runs it.
- **One full `pnpm verify`**, when your brief asks for the line `Verify:`: last, when every file but the report is final, with nothing beside it. It takes 1,000 to 1,700 s alone; 2,679 s were measured on 25 December 2026 with other work on the machine. So it runs in the background and you edit nothing meanwhile: `node autobuild/steps/tab6-checks.mjs verify start <step>`, then `node autobuild/steps/tab6-checks.mjs verify wait <step>` (tool timeout 600000 ms) again and again until it prints `VERIFY-END exit <code> in <n> s`. The report then holds `Verify: exit 0 in <n> s` with that number. The gate does not run it again: it compares the line with the record of the run and with the code, and refuses code that changed afterwards. Going over 1,000 s is no failure here; no limit is raised and no test left out.
- A failing test that is not yours: run that file alone. Passes alone: write it under `Flaky:` and run the full verify again. Fails alone too: `STATUS: BLOCKED` with the output.
- A reviewer who changed a file runs the step's own commands and the phases again, not the full verify: the next step's covers it.
- Stop every server you start.
- **Tests that share the texts.** `erp_test` is one database for all test files, which run side by side. The kind `text` has in it two fixed subjects (one open test each), one list of the staff and one row in use per group, and once the job asks (TAB6S04b) every test that sends a billing mail reads them. So:
  - **Roll back where you can.** Rows that only the test itself has to see are written and read in one transaction that is rolled back (as `erp_admin`: it may insert into both tables and call `texts_in_use()`; `platformApiIn(tx)` where it exists, else a stand-in `PlatformApi` over `tx`). Such a file needs nothing else.
  - **Commit only when another process or connection must see the rows.** Such a file is named in `ALONE_FILES` of vitest.config.ts with this reason, and one line in docs/DECISIONS.md records it (docs/HOWTO.md asks for that). It then runs after all others, one file at a time, so every second of it is added to the full run: only the cases that commit go into it, and the report says its seconds. The entry moves a file; no test is removed, shortened or loosened.
  - It first clears what an earlier run left (open tests of `text`, words in use, the list; as the tables' owner, `erp_admin` may not delete), each case begins clean, and `afterAll` leaves it clean, also after a failure. An ended test disturbs nobody.
  - These files: `texts-race.test.ts` (S05a), `text-life.test.ts` (S05b), `reference.test.ts` and `wrong-homes.test.ts` (S01b), `job.test.ts` (S04b).

## The shapes of this track (one place; a step that needs another one writes it under `Settled details:` and `Plan changes needed:` in its report, and the track session corrects this page before the next step)

```ts
// packages/server/src/emails/text.ts (TAB6S04a; the type alone already in TAB6S03a)
/** Words laid over the catalog: key -> language -> text. */
export type Words = Readonly<Record<string, Readonly<Record<string, string>>>>;

// The content of a version of the kind `text`: a test's `versions[].content`.
export interface TextContent {
  group: string;
  texts: Words;        // {} = the built-in words
  builtIn?: string;    // check sum of the group's built-in words at the time (sha256, 64 hex characters);
                       // version `a` must have it, a version a model wrote has none
}

// What `textApply` gives and takes as `before` and `after` (built in TAB6S11): `at` is `updated_at`
// of the pointer row, so that `undo` takes back only the change it is given; without it: `invalid`.
interface Pointer { versionId: string | null; at: string }
```

- **Groups**: `mail.trial_ending` = the six keys `billingMail.trial_ending.{subject,preview,heading,intro,deadline,action}`; `mail.payment_failed` = the same six of `billingMail.payment_failed`. The spec: "A key outside a group can never be tested. **Never in a group:** codes to sign in, security notices, notices of staff access, closing notices, terms, and the sentence that says why somebody gets the mail" (that is `billingMail.note`). `billingMail.{button,linkHint,noLink,closedNoLink}` are in no group either.
- **The group stands in the content** because the engine asks a **kind's** `facts(read, { ref, content }, act, input)` without the subject. (`Proposer.facts` is another function and does get the subject, before and after TAB4: it changes nothing here.)
- **`ref`** of a version: `'builtin'` when `texts` is `{}`, else the sha256 (64 hex characters) of `canonicalJson({ group, texts })` (`@erp/workflow`). So anybody can work it out from the content, and a `ref` that does not fit is a fault. It is a check sum, not an id; the row's id in `platform.text_versions` comes from `newId()`.
- **`builtIn`** is there because a key a version does not name follows the catalog: when a deployment changes a built-in word of the group, `current` answers another content than version `a` of the test has, so a start and an apply answer `changed_since` (`isInUse` compares ref and content), and a winner is never put into use over words that changed. A running test is **not** ended by the change itself; only the watcher's own apply ends it (TAB6S05b). `textVersion(group, texts)` is the only maker of `{ ref, content }` in our own code. Only `a` is compared, so a challenger without `builtIn` is no fault.
- **A key a version does not name is sent in the built-in words**, not in those in use: a version made from a stored wording repeats every word that shall stay. Every key it names has English.
- **When something goes wrong the words in use are sent if they can still be read, else the built-in words; never a version under test.** (The spec says "the built-in words"; the guard answers with the words in use as long as the kind's `current` can read them, and those are what staff put there.) "A mail is never late or lost because of a test."

## Where the engine differs from the spec (compared on 24 December 2026 with TAB3's branch, eb3fc7780)

1. Every act in `['use', ...kind.acts]` must be named by a limit, or both gates answer `no_guard`; a limit names one act and its code is unique, at most 76 characters, without `:` and not beginning with `engine.`.
2. The words in use are read by the kind's `current` at every ask without a test, not "with `openTests` (10 seconds)". Harmless: a notice asks once per run.
3. A kind of the platform gives `subjects`, so that saving a limit that what is in use breaks is refused (`in_use_breaks`).
4. A staff limit of type `list` compares exactly, so "whole words, any case" is made in the fact: it holds the text's words and phrases, and those entries of the staff's saved list that occur by the rule of TAB6S01a. Saving a list judges what is in use with the list saved before; an odd spelling is then found at the next start and apply.
5. `text_versions` and `texts_in_use` name no tenant: `TENANT_TABLES`, `RESTORE_OUTSIDE`, the deletion of a tenant and the fingerprint of `packages/server/test/isolation/whole.ts` do not apply to them. But a test of texts makes a company's id the `unit` of rows in `platform.experiment_units`; TAB6S05b takes the id out of them when a tenant is deleted, and leaves the row: a company that left counts as one that paid nothing, and dropping it would make the wording that keeps more companies look worse.
6. The test's own row keeps the words of its versions for good, so a version is stored in `text_versions` when it is put into use; `prepare` (Q43.608) works out the `ref` and writes nothing.
7. The forecast of a revenue goal counts people who signed up, not companies that got a mail: of a test of texts it is a rough figure. TAB6 works out its own baselines (TAB6S05b); the forecast stays the engine's.
8. **A company as the unit** (Q43.602) has a limit that TAB2 wrote at `measureRevenue` (15774e4fd): "a unit that is a company counts 0 from the day the company is deleted, also what it paid before". For texts it hardly bites: the goal is read 30 days after the mail (`longestTrialDays` 0), and a closed company is deleted by itself only 30 days after it closed. What is left: a company that staff delete by hand inside those days.
9. **`Proposer` is changed by track TAB4** (its step TAB4S03a, planned on origin/claude/final-build-tab4 at b5c3c5529, not built on 25 December 2026). TAB6 follows the interface that is in the tree when a step runs, and **never changes it itself**. What differs, and what each form means for texts, stands in TAB6S06. Whichever track lands second fits packages/server/src/experiments/kinds/text-propose.ts to the interface in its merge; the typecheck finds it. Two rules of TAB4 hold in both forms: a version keeps, to the letter, the content that was checked; and TAB4 asks a kind's `facts` for the act `use` with the stand-in `ref` `proposal:<id>` before there is a true one, so a limit answers from the content alone then. For every other `ref` TAB4 wants the facts to compare the content with the thing behind the `ref`: here the `ref` is the content's own check sum, so the fault `text_ref` is that comparison and nothing is added. TAB4 also plans an optional member `past` (TAB6S05b, S06).
