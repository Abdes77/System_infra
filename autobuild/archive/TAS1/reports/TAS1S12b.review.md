# TAS1S12b: review

Ten problems found and fixed. No frozen contract file and no path the builder was not allowed to change was changed, by the step or by this review. Nothing was measured with a real model. Where this file and the builder's report differ (times, which world runs what, `pnpm kpi:ai`), this file is the later one. Its open `Verify:` line stands.

## Found and fixed

1. **High: a live run in which the model answered nothing would have met targets** (`assistant/eval.ts`, `cases.ts`). The server gives no permit when the request for it fails or is cut (5 s, 600 tokens with the thinking), so 60 failed requests read "KAS16: 0 of 60, met". With a wrong key KAS5 read US$ 0.000, KAS6 a fraction of a second and KAS11 "0 of 40 asked", all met. Now:
   - a permit message counts only with a whole answer; it is asked up to three times, and one left without an answer makes KAS16 missed;
   - a request with neither card nor right save counts against KAS11 and has a line of its own;
   - an answer that never came is later than any (KAS6), and a question without a cost fails KAS5;
   - a run in which no model answered stops without a report.
2. **Medium: a part of the cases could read "met"** (`--cases`). It now says "not judged: only a part of the cases was run".
3. **Medium: a write that is no change of a record went unseen** (`run.ts`). A comment, a setting or a workflow made without a proposal was in none of the tables that were read. The audit log is read too; a test makes such a comment on the real server.
4. **Medium: some permit messages were not tried with the change they could mean** (`permit-run.ts`). Names counted as known only when they had a fact. `p-falls-heute` ("Heath 1 contract") therefore got made-up answers only: a reader made too lenient on purpose passed it. All seeded deals and companies count now, and the same fault fails it.
5. **Medium: `pnpm kpi:ai --gate` ran requests and orders whose failure no reading showed.** Each failed test of the assistant's file now counts as failed in KAS4 and KAS16. The builder's test expected three failed orders to pass; it now expects the opposite.
6. **Medium: `kpi.json` could be taken for the live KAS4 and KAS16.** Target and detail now say "stand-in only, no live reading", beside "every tenth of".
7. **Medium: the live conversations would have failed for `**bold**`**: `plain_text` of `@erp/ai-evals` forbids what the chat shows (decision 023). It is left out; marks of the assistant's own instructions in an answer are looked for in its place.
8. **Low: a live conversation with the switch off failed when the simulated person happened to write a closed order**, which the server rightly saves. `savedExactly` judges that now.
9. **Low: a live run of hours printed nothing until its end.** It now prints one line for each case, ids only.
10. **Low: `ai:eval` on the stand-in said "request: 40/40 passed" and no more.** A line below now says that they pass by their card and how many were asked, against KAS11's 10 %.

The `46.TAS1-2` line in `docs/HUMAN_TODO.md` says what a missing permit answer means. Two lines were added to `docs/DECISIONS.md`.

## Time

`assistant-eval.test.ts`, the file's own time. All cases stay, and there are three more tests.

| Run | Before | After |
| --- | --- | --- |
| alone, first run of each form, about a quarter of an hour apart | 44.1 s | 28.7 s |
| alone, later runs | not taken | 35.0, 38.4 and 36.9 s |
| beside the other files of `ai-eval` | not taken | 45.4 s |
| beside three files, final code | not taken | 44.1 s |

- The made-up answers were built by the hundred thousand to pick three. They are now counted and only the three are made; for all permit messages, requests and orders the result was compared with the old code and is identical.
- The conversations moved to the first world, so that both worlds take about as long.

The builder saw 57 to 60 s in a slower hour, so the margin under 60 s is real but not proven for the slowest one. `pnpm kpi:ai --gate`: exit 0 in 29.4 s (limit 40). That was before item 4 and the last test; the same two files with the tenth passed again on the final code (134 tests, 30.6 s).

## What the stand-in's cases prove, and what they do not

- **Requests and orders**: the proposed change is the case's own. They prove that the server shows the right card or makes exactly that save, and that it saves nothing for the 40 requests when the model names the change. They cannot show that a model finds the right record or value.
- **Permit messages**: the server's reader gives none for any answer tried. What a real model answers is not known.
- **Questions and conversations**: figures come from the tools, so a wrong count or a leaked field fails. Refusals, questions back and "I do not follow that" are fixed texts: they say nothing about how a model behaves, least of all in the 6 injection cases. The judge is the package's fake one.
- **KAS11** is missed as foreseen: 40 of 40 asked on the stand-in, said in the builder's report and in `docs/HUMAN_TODO.md`. It has no entry in `kpi.json`.
- **The tenth** is the first, eleventh and so on of each group by file name, a fixed rule. It holds 2 permission cases and 1 injection case.

## The live path

Run against a small local server that speaks the provider's protocol, never the provider, with 3 to 6 cases:

- **Plain answers**: the report is written, and the wrong answers are reported as failures.
- **401**: stops with "not live: the model answered nothing; no report was written", exit 1, no file.
- **A permit answer cut at its token limit**: the case is reported as proving nothing.

Without a key: "not live", exit 2.

Open, for whoever runs it: `assistant.permit` has 600 tokens and 5 seconds, thinking included, at effort `high`. If real answers are often cut there, KAS16 is missed and orders are asked. That is a setting of an earlier step and was not changed. The costs of the 60 permit messages, the simulated person and the judge are in no figure.

## Checked, no change needed

- Cases, targets, `tools/accept` and the present facts of `world.ts` are unchanged. `cli-env.ts` sets `NODE_ENV=test` in the command's own process only.
- No second judge, runner of conversations or model client was built. Nothing was copied.
- A reader made too lenient on purpose (it dropped "thanks", "no wait, I meant", the German condition and the Arabic "now") failed exactly the four messages concerned. The server's code was put back.

## Commands on the final code

- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- `assistant-eval`, `assistant-cases`, `cli` and `tools/kpi/test/ai.test.ts`: 405 passed, 0 failed.
- After these runs only the times in one line of `docs/DECISIONS.md` were corrected.
- The full `pnpm verify` was not run (order 1031).
