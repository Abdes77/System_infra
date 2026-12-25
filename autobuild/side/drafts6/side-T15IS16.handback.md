# T15IS16

## On merge 6 (d96691a59, 25 December 2026)

This section counts where it differs from what follows.

Applies after T15IS12, without a conflict and without a change; `side-T15IS16.lines` is unchanged. No `FABLE_OWED` row (the brief asks for none).

- The walk passes on main's 67c333883 as it stands, the repairs inside T15IS09 included: no planted country of it is one that is refused now.

| What | Result |
|---|---|
| typecheck, lint | 0 (`check`: see the whole stack in `side-T15IS17.handback.md`) |
| `integration`, `calculate`, `compute` of `packages/server/test/invoicing`, `packages/api-contract/` | 345 passed |
| `balance` | 0 |

- **Not run:** what "Left to the step itself" below names: the merge of main, K1, K2, K6, the full verify.

---

# T15IS16, side draft: integration of the track through the API

Base: c90d7d31b (drafts 06, 07, 09, 10, 13, 15, 12 on merge 5). Local commit "side T15IS16". No step report was written, no gate and no full verify was run.

## Built

- `packages/server/test/invoicing/integration.test.ts`: one walk in one test, the eight stages of the brief, everything asked through procedures and done by them or by jobs. The one read of the database is the balance check inside `postByCall`. Every member has an app and a browser of their own.
- Head comments of `packages/server/src/invoicing/{calculate,compute,rows,unstored}.ts` say what the code does now; the other files' heads were compared and are right. Two comments in `packages/api-contract/src/{contract,schemas}/invoicing.ts` promised that `calculate` answers "every issue a posting would raise": corrected (comments only).
- No code of the server was changed. No fault was found in an earlier draft, so there is no `fault-*` patch.

## Amounts by hand in the walk (rates of 15 June 2026: S25 25 %, S12 12 %, OSS_DE_STD 19 %)

- Home: 100.05 + 102.73 + 1,282.50 = 1,485.28; tax 345.64 + 12.33; total 1,843.25. After 4 pieces: 1,518.63 + 366.31 = 1,884.94.
- German firm: 66.70 goods `K`, 950.00 service `AE`, no tax. German consumer: 100.05 at 25 % = 25.01, with the one-stop shop 19 % = 19.01.
- Euro invoice: 49.36 + 23.31, tax 12.34 + 2.80, total 87.81 EUR; at 11.2485 in SEK 555.23 + 262.20 + 138.81 + 31.50 = 987.74.
- Credit notes: 22.89 (tax 3.09 + 0.80), then the rest 64.92, whose 25 % row has 9.25 left and not 9.26; base 257.49 and 730.25, together 987.74.
- OCR 20260000011: the digits of INV-2026-000001 and their Luhn digit, worked out in the test's comment.

## Tried

| What | Result |
| --- | --- |
| the file alone, twice in a row | passes, 25 s with setup, the walk about 15 s |
| `packages/server/test/invoicing` and `packages/server-admin/test/invoicing-upgrade.test.ts` | 426 passed, 1 skipped (the latency reading, as before) |
| typecheck, lint, check | exit 0 (`deploy-build` starts a program that reads `.env.test`: that file pointed at port 5438 for it, not part of the patch) |
| `t15i-checks.mjs balance` | exit 0 |
| four planted faults (no comparison with `expectedTotal`; the seller's short name; `credited_amount` overwritten and not added; the audit row of a posting without its person) | each noticed by the walk; all taken out |

## The two points of the brief

- **Formulas.** `calculate`, the job and the posting ask one function, `unstoredIssues`: `value_not_stored` and `value_not_ready` are the same in all three and no figure is made. `formula_conflict` is the posting's alone, because it arises only when the figures are written. Where a stored discount formula reads `net_amount`, `calculate` and the job therefore show figures and the posting refuses. That is a visible difference, but no figure from a missing value.
- **What is left of a credited line.** No function answers it. `creditAmounts` answers per tax row; a line of a credit note does not name the line it credits. T15U needs it (`CalcLine` with the amount reversed before); T15N's `NexusTotal` needs totals of posted documents only. See "What T15U needs" in side-T15IS09.handback.md.

## For the reviewer

- The walk is one `it` with a limit of 120 s: the stages rest on each other and a split would share state between tests. The folder's longest explicit limit was 60 s before.
- `calculate` does not say `buyer_name` `required` nor the other refusals listed in the first DECISIONS line. Design 4.6 wanted the summary to show "the issues the posting would raise". I wrote it down and did not build it: it is no fault of money, and TUI12 can show the refusal. If it is wanted, it is a small step: `issuesOf` of `post.ts` used by `calculate` too.
- `records.get` of another workspace's record answers 200 with null, as for no record; the invoicing procedures answer `NOT_FOUND`.
- A plain change of a text that leaves the total the same is still not noticed by `expectedTotal` (open since T15IS06).

## Findings carried on

- For TUI12, T15N, T15U: always send the total shown as `expectedTotal`; on `stale_version` load the draft again; never repeat a posting by itself. A poster whose row rule hides lines has to send the stored `total` of the invoice, not the one of `calculate`.
- `docs/design/part-15.md` does not name `expectedTotal`; nobody of this track may edit it.
- TOSS-F1 and F2 stay with their owners; the place of a service is T15IS16b.

## Left to the step itself

- The merge of main and its DECISIONS line, with the rest of `packages/server` tests after it.
- `pnpm kpi:k1 --gate` (and its line `K1 seconds:`), `pnpm kpi:k2 --gate`, the K6 reading T15IMAIN, the full verify.
- The step report with `Repairs: none` (unless a review changes a draft below) and `## Plan changes needed`. My content for it: T15IS17: decide on `calculate` and the missing buyer's name; T15IS20: the documents name `expectedTotal` and the refusals only a posting gives. The later drafts need no change.
- If a review of a lower draft changes a refusal code or an audit action, the walk names them literally and is to be adapted.
