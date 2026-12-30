STATUS: DONE

# TADYS17: the documents of the advertising money

Lines added to five documents, none removed. Code, tests, tools and `autobuild/UI_DEFERRED.md` are unchanged.

| Document | What was added |
| --- | --- |
| `docs/ARCHITECTURE.md` | `## Advertising funds (track TADY)` at the end, with lead finding's share as a part of its own |
| `docs/HOWTO.md` | `## Work on advertising funds` |
| `docs/BUILD_REPORT.md` | `## Final build, track TADY`, the last section |
| `docs/HUMAN_TODO.md` | TADY-1 to TADY-6 after 41-CAP-1, and the line on money put in by staff |
| `docs/DECISIONS.md` | 21 `- TADYS17:` lines: 19 defaults of the spec and two choices of this step |

## Done when

| Item | Command | Result |
| --- | --- | --- |
| report check | `node tools/checks/report.mjs --extras` | exit 0, `report: ok` |
| owner documents | `node tools/checks/owner-docs.mjs` | exit 0, `owner-docs ok` |
| findings | `node tools/checks/findings.mjs --report` | exit 0, `findings ok` |
| no line removed | the first check of TADYS17 in `autobuild/plan.json` (`git diff --numstat` from the TADYS16 commit) | exit 0; numstat: ARCHITECTURE 179 0, BUILD_REPORT 98 0, DECISIONS 21 0, HOWTO 44 0, HUMAN_TODO 7 0 |
| sections and words | its `grep` checks of ARCHITECTURE and HOWTO, of TADY-1 to 6 with the twelve events and `test:live ads-funds`, and of BUILD_REPORT with `UI_DEFERRED.md` unchanged | exit 0 each |
| code unchanged | its `git status --porcelain` check of the code folders | exit 0 |
| names | every backticked name of the added lines without a space, searched with `git grep` in `packages`, `apps`, `tools`, `e2e` | the ones not found as text are file paths (they exist), key patterns such as `dispute:<dp>:<n>`, notation such as `ads(b)`, and commit or report names |
| `node tools/verify.mjs --only check` | not run | by the order of this step's prompt (a full `pnpm verify` runs beside it); the gate runs it |

Verify: not run by this step, for the same reason; the step changes documents only.

## For the reviewer

- The twelve events in TADY-2 are those of Q41.513. `events.ts` reads two more since the merge (`charge.refunded`, `invoice.marked_uncollectible`); TADY-2 says so.
- The causes of `advertising.funds.lowered` are written as the code has them, with `adjusted`.
- The KPI readings in BUILD_REPORT are those of TADYS16, from before the merge of main, and are marked as such. The test figures after the merge are copied from `MERGE29.md`, `MERGE29.review.md`, `MERGE29R.md` and `MERGE29R.review.md`; none was run again here.
- TADY-3 calls the lawyer's part the owner's (`docs/OPEN_QUESTIONS.md`: he is a lawyer and only his decision on a suggestion is waited for) and gives the built behaviour as the suggested sentence.

Deviations:

- `node tools/verify.mjs --only check` was not run, see above.
- The deletion, the closed workspace and the alarms are linked to the paragraphs the merge wrote, not said again.
- One gap of the TADYS15 review is not listed under `Not verified:`: the missing sentence in the text of `advertising_refund_open`. The text was rewritten at the merge and now says that the deletion goes on by itself.

Seen and left, outside this step's documents: `docs/RUNBOOK.md`, "Revenue from Stripe" and before, still says that the billing webhook endpoint "must have these eight events selected; the server does nothing with any other". For advertising invoices that no longer holds (TADY-2 has the list).

Skipped: none. This step has no live check.

Rule 14: no search; the step writes documents about this product.
