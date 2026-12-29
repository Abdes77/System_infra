# TKNW2S01 review

Two problems and two notes repaired, one finding recorded. No tenant-isolation problem found.

The brief says not to read `autobuild/reports/TKNW2S01.md` before forming own findings. I opened it together with the
brief, before the diff. So this review is not fully blind: I had seen the builder's claims, but not the work or its
making. The findings below come from the code and from tests I ran; none is in the builder's report.

## Problems found and repaired

1. **Medium (correctness): the prompt forbade the prices the facts stated.** With knowledge on, "What you know" showed
   the facts (say an inspection at $149) and the guard admitted their figures, but the section "Prices" still said "The
   business lists no prices. Do not state any price, range, rate or figure for work". KK4 cannot see this: its model is
   scripted. The source's `pricing()` lets prices in facts be quoted. Repaired in `inbox/ai/prompt/business-block.ts`:
   with knowledge on, a price a fact states may be quoted exactly, no other; the list wins where the two differ. With
   knowledge off the text keeps its bytes (the render version 2 hashes still pass).
   Tests: "the price rule and the facts" (2 cases) in `test/inbox/ai/knowledge.test.ts`, red before the repair.
   The hash of line `3:` in `render.test.ts` is replaced: version 3 is this step's own and was never released.
2. **Medium (error handling, security): a failed read gave the model the raw error text.** An error thrown by the
   retriever went through the AI SDK to the model, database host and table names included. Repaired in
   `knowledge/look-up.ts`: the error is logged with `scrubError`, the model reads `status: rejected` and a neutral
   sentence, and the call still counts. Test: "a read that fails" in `test/knowledge/look-up.test.ts`, red before.
3. **Low (wrong comment):** `inbox/ai/tools/knowledge.ts` said the fingerprint covers all its texts; it covers only
   `description`. The comment now says so, and to raise `RENDER_VERSION` when the other two change.
4. **Low (records):** the `THIRD_PARTY.md` rows of `reply/generate.ts` and `prompt/fingerprint.ts` still described the
   files without knowledge; those two and the `business-block.ts` row are corrected. Two `docs/DECISIONS.md` lines
   stand before the three the brief wants last.

## Recorded, not changed

- **TKNW2-01-2** (`autobuild/FINDINGS.md`): a phone number or email address that only a fact states makes the guard hand
  the reply over with `private_data` (confirmed with a throwaway test, removed). It fails on the safe side, and the
  brief admits only amounts of facts.
- The core prompt `reply-v1` still says "You have three tools" and "only the prices the business lists". The brief
  freezes it; the business section states the fuller rule. Whether a live model follows it was not tested: there is no
  live model here.

## Checked, in order

- Tenant: only the closure's; no option and no input key reaches it; `retrieveKnowledge` reads through `getTenantDb`.
- Call limit: counted before the read, so calls started together cannot pass it; `NaN`, 0, 11 and fractions refused.
- Facts reach a model only through `factsBlock`; hostile facts stay in one block, one line each.
- `look-up.ts` names no inbox, customer or reply and serves a caller that is not the inbox.
- Knowledge off: same prompt, tools and guard; the flag comes from the runtime row the job already holds.
- Guard: only amounts of the core facts and of the facts this turn's tool returned.
- Move: no second retriever, loop, rendering of facts or prompt helper left behind; no import from the inbox.

## Commands after the repairs

- `pnpm test packages/server/test/inbox/ai packages/server/test/knowledge`: 23 files, 434 tests passed;
  `KK4 reach 24 of 24 (system text 9, tool result 15)`.
- `pnpm test packages/server/test/inbox packages/ai-evals`: 53 files, 768 tests passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0.
- The two greps of "Done when" print nothing.
- The full `pnpm verify` was not run again after the repairs; the gate note asks a reviewer for the step's tests and the
  three `--only` commands. The `Verify: exit 0 in 1318 s` line is the builder's run, from before them.

Frozen contract files changed by the step: none.
