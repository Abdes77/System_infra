# T15IS05c, moved onto 2dbfa7498 (24 December 2026)

`t15i-side-T15IS05c.patch` applies plainly to 2dbfa7498 and holds the seed repair too (`t15i-side-T15IS05c-seed.patch` is folded in, unchanged). `side-T15IS05c.lines` has three lines now, the third for the seed.

- `pnpm seed` on a rebuilt `erp_dev`: exit 0, 290 records, `rt_invoice` and `rt_invoice_line` 0 rows; a second run: exit 0, the same 290.
- `pnpm test packages/server/test/invoicing tools/seed`: exit 0.
- Verify: not run here. The 29 planted faults were run on the older base, not again; the engine's code is the same.

The rest of this file is the hand-back of the older base.

---

T15IS05c is built in `/tmp/claude-0/s/794011199913/scratchpad/t15i-side-06a`, on top of `294209ea1`, uncommitted. Not reviewed. No full `pnpm verify` was run: the step still owes one.

# Files

In `/tmp/claude-0/s/794011199913/scratchpad/`:
- `t15i-side-T15IS05c.patch` (two source files, three test files)
- `side-T15IS05c.lines` (two lines for `docs/DECISIONS.md`)
- `T15IS05c.brief.md`

# What changed

- `TaxContext.day`, set by `packContext` and `taxContextFor`; `judge` throws when it is not the document's tax point.
- A code rated by a provider is refused `regime_not_supported`, chosen or found.
- Tests for findings 1, 2, 4, 5, 6 and 7. None of them showed the engine wrong; the engine changed only for findings 3 and 8.
- The helper `input` of `compute.test.ts` built its context for the test's day whatever the header said. It now builds it for `taxPointOf` of the header. No expected value changed.

# Checks (through the `side` lock)

| Run | Result |
|---|---|
| `pnpm typecheck`, `pnpm lint`, `pnpm check` | exit 0 each |
| `pnpm test packages/server/test/invoicing` | 7 files, 179 passed |
| 29 faults in `tax-engine.ts`, one at a time, against `tax-engine`, `compute`, `foundation` and `tax-context` | all 29 caught, each by `tax-engine.test.ts` itself |

The 29 are the 26 of the review, the check of the day taken out, the check of `providerRated` taken out, and that check asked of the chosen code only. Script `r05c-mutate.mjs`, log `r05c-mut.log`. The diff after the run is byte for byte the one before it.

# What the later steps must do for `day`

Nothing in their code, as I read it. I did not run their tests with this patch. Line numbers are those of the patch files.

**T15IS04** (`t15i-side-T15IS04.patch`)
- 712, `sellerOf` in `load.ts`: the only place that gets a context, `taxContextFor(ctx.db, legalEntityId, taxPointOf(header, today))`. `day` comes with it.
- 743 to 755, `loadInvoiceContext`: hands on that context with the same `header` and the same `today`, so `computeInvoice` reaches the same tax point. Keep `today` read once; a second reading of the clock could fall after midnight and would now throw.
- 273, `calculate.ts`: the tax point of a posted invoice, for display. No context.
- Its changes to `compute.ts` and `compute.test.ts` still apply over this patch (`git apply --check`). Other files of that patch do not apply to this worktree's base, also without T15IS05c.

**T15IS08** (`t15i-side-T15IS08.patch`)
- 262 and 285, `load.ts`: the loaded context goes into every input that `inputOf` makes, also for rows read again.
- 327, `inputFor`: compares `taxPointOf` of the new and the first header and answers null when they differ. This is now needed, not only careful: without it the job would throw instead of loading again. It must stay before the `vatQuestion(input)` of the `return`, which asks the engine's rules too; it does, because `same &&` comes first.
- 571, `recalc.ts`: `computeInvoice(input)` with an input of `inputFor`. No change.

**T15IS06** (no patch yet; read in the worktree `t15i-side-02a`, still being built)
- `post.ts`, `post`: computes only the input of `inputFor` and answers `stale_version` on null. Right as it is: compare first, compute after. A posting that computed first would answer an internal error where `stale_version` belongs.
- That worktree still has the older engine. This patch applies to it (`git apply --check`); I changed nothing there.

**T15U**: its engine gets `ctx.day` and `doc.taxPoint` too. The check stands in the pack engine, so the provider's engine must make its own.

**Limit:** `computeInvoice` of a credit note asks no engine, so a context of a wrong day is not noticed there. It takes only the default code from the context, no rate.

# Still open, not part of this step

Findings A to D of `T15IS05a.review2.md` (services and reduced rates under a one-stop-shop registration, a VAT registration in the buyer's state, rows `G` and `O` on one invoice): the design decides them.
