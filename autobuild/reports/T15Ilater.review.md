VERDICT: APPROVED

Independent review of 16c583b873 (A: the invoicing runtime in a chunk of its own, the isolation test's probe word, texts) and 783a066ea3 (B: merge 19, main 07ecfa14fa). No finding blocks. Findings 1 to 3 belong in the work before the first invoice screen (TUI12).

## Findings

1. **LOW: a screen cannot tell a chunk that did not load from a request without an answer.** `packages/runtime/src/data/live/later.ts:18`, `packages/blocks/src/hooks.ts:825`. When the chunk fails, a change rejects with code `UNKNOWN`, `noAnswer: false`, and nothing is sent. A payment whose answer was lost also rejects with `UNKNOWN` (`invoicing.ts`, `toDataError`). The type `InvoicingRuntime` promises only a `BlockDataError`, so `noAnswer` is not in it and a screen would have to say "it may have been recorded" in both cases. The safe side: nobody is told that money moved when it did not, and a repeat sends one command. No screen uses these calls yet. Name `noAnswer` in the type, or give the failed load a code of its own, before one does.
2. **LOW: the block contract does not say that the four reads suspend.** `packages/blocks/src/hooks.ts:826-853`. `RecordFilesAccess` says it ("Suspends while its code is loaded; a failed load throws a `BlockChunkError`"), `InvoicingRuntime` does not.
3. **LOW: no test of the repository covers invoicing while its chunk loads or fails.** `packages/runtime/test/invoicing/invoicing.test.tsx` runs with the module there at once; `test/live/later.test.tsx` covers `later` with a made-up layer, and with a `mine` that does the refusing. Here `mine` is `() => true` and the refusal comes from `askFor` in the chunk, which is the part that matters for money. I ran the cases outside the repository (below) and they hold; they should be kept as tests.
4. **LOW: the readings K1 and K2 after bundle 22 have no row in `docs/KPI_LOG.md`.** Only K6 has one (last line). "Run to its end: 0 failed of 5,077 cases" (`docs/BUILD_REPORT.md:89`) is supported only by `autobuild/kpi.json`.
5. **NOTE: the first load was not recorded again after merge 19.** 349.1 kB of 350 was read before it; 0.9 kB is left for everything that follows.

## A. The runtime

- **Another user's name:** safe. `cache` is made in the render and held by the closure, not when the chunk arrives. After the load `askFor(cache)` asks whose turn it is before the send and after the answer; `withRetry` asks again before each send. `() => true` only leaves the refusal to them, as in `timeline.ts`. Tried: payment and void pressed while loading, another user signs in, the chunk arrives: both `UNAUTHENTICATED`, none sent.
- **Sent twice:** no. Two presses while loading go on one after the other; the first puts itself in `running` before the second looks. Tried: one send. A void has no such guard and had none before.
- **Command ids and pending map:** they live in the object `make` builds, kept once per memo (`made`). The memo has the same six dependencies as before, so they are lost exactly when they were lost before. A failed load makes no id, so nothing is left behind.
- **Failed load:** a change rejects unsent; the load is tried again after 5 s. Tried: the next payment after that is sent once.
- **Identities:** the member and its eight functions are made in the memo; the same object over renders (tried, and the existing test).
- **Boundaries:** every block is drawn by `BlockBoundary`, which has both a Suspense and an error boundary and shows a failed chunk as a part that could not be loaded. No block, page or app of this commit calls `useInvoicing()`, so nothing is drawn outside one.
- **Portal:** it names no invoicing itself and shares the provider. The chunk loads only at the first use, so the portal asks for nothing new.
- **Really a chunk of its own:** yes. `packages/runtime/src/data/index.ts:33` still re-exports a constant from `invoicing.ts`, but nothing uses it and the package has no side effects; the build in `apps/client/dist` has `invoicing-*.js` (1.1 kB gzip) apart from the first load.

## A. The isolation test

The claim is true. `templates/crm/objects/invoice.json:675` is the option "Paid" of `payment_state`, which has no `financial` tag. The only other "Paid" of the template is the label "Paid amount" (line 608) of a hidden field; the same test demands that the word `amount` is nowhere in the answer, and it passes, so that label is not there. The test is as strong as before: the probe is the title of the same section, the admin's answer must contain it, and the limited member's and the viewer's must not, in both rounds. "Paysum" occurs nowhere else, so the probe is more exact than the old one.

## A. The texts

- `docs/DECISIONS.md`: the two contract lines are those the review of merge 18 approved; `frozen` and `frozen --reviewed` are green.
- `docs/BUILD_REPORT.md`: the row taken out was the doubled one; its twin stands at line 93. `report.mjs` is green, so finding 2 of that review is repaired.
- `docs/OPEN_QUESTIONS.md` (104, with C15I-2), `docs/RUNBOOK.md` (regions) and the head of `tools/seed/index.mjs`: right.

## B. The merge

- Counted line by line, base against both parents and the result, for all 15 files both sides changed: nothing lost, nothing doubled. The one difference is the K1 line of `autobuild/kpi.json`, where the track's newer reading stands. Every file only one side changed equals that side.
- The conflicts (`kpi.json`, `ARCHITECTURE.md`, `BUILD_REPORT.md`, `DECISIONS.md`, `KPI_LOG.md`) are main's section followed by the track's, both whole.
- **1290 beside 4175:** independent. 1290 adds `enrol_until` to `staff."user"`; 4175 sets the check on `platform.retained_archives` anew. Neither touches what the other does, and either order ends in the same schema, also where 4175 ran first. The three days of 1290 count from when it runs, as intended.

## Run

- Green: `node tools/checks/run.mjs` (all checks and its selftest, on the merge), `packages/runtime/test/invoicing/invoicing.test.tsx` (33), `packages/server/test/isolation/config-resolved-pages.test.ts` (18), `report.mjs`, `frozen.mjs`, `frozen.mjs --reviewed`.
- Two cases of my own, outside the repository, with the real provider and the chunk held back or failing.

## Not checked

- No `pnpm verify`, type check, lint, browser suite or K1 to K7; the readings in the texts were not repeated.
- The two migration orders were read, not run on fresh databases.
- The inner work of main's side (the keeper repairs, TEVL2) was read only where it meets the track.
- A press that waits while the same user changes to another company.
