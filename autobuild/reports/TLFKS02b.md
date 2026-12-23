STATUS: DONE

# TLFKS02b: expected cases of the money model

`packages/finder/test/money.cases.ts` holds 77 histories (447 steps) and 31 views, 108 cases. `packages/finder/test/money-cases.test.ts` checks the table itself (114 tests).

## Done when

- `node packages/finder/test/gate.mjs purity surface money-cases`: `gate ok: purity surface money-cases`, exit 0.
- **Not yet provable here:** the full command of the brief, with `internal internal.node`, exits 1 in this worktree: `packages/finder/test/internal.test.ts is missing; packages/finder/test/internal.node.test.ts is missing`. Those files belong to TLFKS01b, which is built at the same time and is not in this tree; the calling session said to do without them. Run the full command once both steps are merged.
- What the test proves: at least 60 cases, unique names; every event type in every phase (60 pairs), all 11 refusals, all 4 phases; all 16 worked examples named; every start, `after` and viewed row keeps `0 <= B <= C`, `R + C <= G <= W <= P` and the amounts its phase allows; a refused step has the amounts and phase of the step before; the room `G - R - C` rises through `grant` alone. It works no event out, so it holds no second copy of the model.
- `node tools/verify.mjs --only typecheck`: exit 0. `--only lint`: exit 0. `--only check`: exit 0 (37 checks). `tsc --noEmit -p packages/finder` on its own is clean too, and includes `money.cases.ts`.

`pnpm verify` and `pnpm test:e2e` were not run, as the track's rule says.

## How the numbers were checked

The numbers were worked out by hand from money-rules.md first. Then a throwaway model, written from the same rules in the scratch folder and not in the tree, was run over the cases: no difference in any step or view, so no number was changed because of it. It was written by the same builder, so it finds slips of arithmetic, not a rule misread twice.

21 single faults put into that model were each found by at least one case, among them: `booked` or the other rows forgotten in the second bound, a ceiling of 0 read as no ceiling, a release that keeps `granted`, a closing row closed with an unbooked charge, a fall that raises, rows taken in the order given, months without a row counted while switched off.

No contradiction between money-rules.md and design 4.3 was found.

## Existing code

No search: the cases are specific to this product (rule 14).

## Decisions:

(Also at the end of `## Final build, track TLFK` in `docs/DECISIONS.md`.)

- TLFKS02b: a refusal follows the order of money-rules.md also for an approach that is held already: a repeated `hold` in a month without paid days is `not_paid`, in a stopped row `not_running`, in a closing or closed one `closed`. The row stays as it is either way.
- TLFKS02b: two places the rules leave open have no case: a price between 0 and 1 (`price_not_set` or `bad_amount`), and in a closed row the `release` or `lose` of a charged approach or the `release` of a lost one (`no_hold` by the table, `already_charged` or `already_lost` by the text). No amount moves either way; TLFKS09 takes the table and the text of `hold` word for word: `price_not_set` and `no_hold`.

Of the first one, the cases hold the unpaid month (a charged approach held again, `first refusal: open`), the stopped row (`first refusal: stopped`) and the closed row (`first refusal: closed`).

## Deviations:

- The two files are 798 lines together, a little above the "about 770" of the track's rule.
- `money.cases.ts` also exports the types `Amounts`, `StepCase`, `ViewCase` and the lists `EVENT_TYPES`, `REFUSALS`, `PHASES`. The lists stand there because the compiler reads `*.cases.ts` and not `*.test.ts`: a new event type, refusal or phase in `types.ts` then fails the typecheck until it is listed, and the test until it has a case.

## Skipped:

None.
