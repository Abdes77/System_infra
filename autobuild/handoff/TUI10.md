# TUI10: hand-over at the pause of chain A (24 December 2026, about 07:55 UTC)

Branch `claude/final-build-tui10`, all work pushed. The reason is the pause of chain A until Tuesday 29 December
16:00 UTC (board orders 66 and 257); nothing is broken.

## Where it stands

- **Done and reviewed: TUI10S01 to TUI10S05** (5 of 20). The three reviews on Fable that the spec asks for (S02, S03, S04)
  are done.
- **TUI10S06 is built, its gate passed, commit 74935e770. It is NOT reviewed.** The review was never started, so the note
  "This action was already issued" that `ab.mjs next` prints is about an agent that does not exist: start it.
- Next after it: TUI10S07. Main (cc4631227 or later) is not merged; merge it between steps only.

## To go on

1. A new container: `pnpm install`, `pg_ctlcluster 16 main start`, `pnpm db:setup`, `pnpm db:migrate`.
2. The same session: `node autobuild/ab.mjs resume`, then `start`, and its check-in on again. Another session of chain A:
   `node autobuild/ab.mjs takeover`. Another chain: only when the board says so, on a copy of the branch.
3. Read `autobuild/SPEC.md`, "For the track session only": which agents may run on Fable, and what to do instead.

## Traps

- **Never edit `autobuild/SPEC.md`, `plan.json` or a brief while a step is issued.** The gate restores the file and counts a
  failed attempt (it cost S03 one). A passing gate issues the next step at once; only S17 (integrate) opens a window for `replan`.
- Full verify takes 32 to 38 minutes here. Reds so far were all in files the steps do not touch, and green alone and in the
  next full run: `db/test/registry/sealed-path.test.ts` (run crossed midnight UTC), `tools/db/prune-test-tenants.test.ts`,
  `db/test/migrate/invalid-index.test.ts`, `api-contract-admin/test/contract.test.ts` (time limits). If the prune test is slow:
  `pnpm exec tsx tools/db/prune-test-tenants.mjs --all` (local databases only).
- `pnpm test:e2e` is near its 2,400 s limit; the full run closes only with chain A's split of the suite in main.

## Put into the brief of TUI10S18 when S17 has closed (what is still open by then)

1. S02 review: a `legal` template with a hidden field answers the code `print_hidden_field`, which says that such a field
   exists. Decide it with a line in `docs/DECISIONS.md`; a change goes in `Rights changed:`.
2. S02 review: the comment on `PreviewDoc.strictProblems` in `packages/blocks/src/hooks.ts` (check whether S05 completed it).
3. S03 review: a tied setting of the wrong shape (`sort: "pay_sum"`) keeps the key of a hidden measure.
4. S03 review: `print.fields` shortens a `via` path when only one of its steps is hidden, instead of dropping the element.
5. S04: a list on the page shows an id where a reference has no name; the file prints "Not available". For S12 and S15 too.
6. S05: a `report.params` naming variables the page does not declare: the export is refused. For S13 and S15 too.
7. **S06, a defect a customer sees:** the PDF prints header and footer without the side margins (0 pt, the body at 42.75 pt).
   Probably `marginDocument` in `packages/print/src/html/build.ts`; the cause is not proven.
8. S06: a record text of several hundred thousand characters keeps the preview busy for about four seconds.

The reports of the steps hold the details, S06's also what S07, S08 and S10 must know (`@erp/blocks/document`).

## Other tracks

- TUI09 (chain D) was told of `print.button` in order 175. S06 has since moved its press logic to a shared `usePrintJob`.
- TUI01 answered the wish of order 134 in order 151; read it before S08 (My files).
- For the chain session, outside this track: the blocks `list` and `form` show "cannot be shown" when every column is hidden.
- An empty file `/x` stands at the root of this container, made by a mistyped command; it is outside the repository.
