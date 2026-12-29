STATUS: DONE

# TKNW2S05 · Playbook research: one AI SDK call with web search and the strict `submit_playbook` (KK5)

Verify: exit 0 in 1511 s

## Done when

- **One full `pnpm verify` exits 0**: run once by `autobuild/steps/tknw2-gate.md`; `.tmp/TKNW2S05-verify.log` ends
  `Test Files 1507 passed | 26 skipped (1533)`, `Tests 57697 passed | 48 skipped (57745)`, `exit 0 in 1511 s`. The
  skipped counts are those of TKNW2S03; this step skips nothing. No flaky test was met. Before it,
  `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` each exited 0.
- **`pnpm test packages/server-admin/test/playbooks.test.ts packages/server/test/ai packages/server/test/inbox/ai`**:
  `Test Files 31 passed (31)`, `Tests 726 passed (726)`. That run hid the KK5 line (the runner hides `console.log` of
  passing tests), so the test now writes it to stdout, as KK4 does. After that change the step's own file was run again
  (`Tests 24 passed (24)`), and so was the full verify; both print
  `KK5 documents 3 of 3 pass; money figures outside price norms 0`.
- **`pnpm install --frozen-lockfile`**: `Already up to date`, `Done in 1.8s`.
- **`docs/DECISIONS.md`** ends with the four lines of the brief (the last: `submit_playbook strict on: ...`); three more
  TKNW2S05 lines stand before them.
- **`THIRD_PARTY.md`**: rows for `generate.ts`, `playbooks.test.ts` and the two fixture files.

The cases the brief lists are all in `packages/server-admin/test/playbooks.test.ts`: repair in the same call, a figure
that stays, an uncited page refused then dropped on the third submission, an instruction text, "not yet", search not
ready without a call, a paused step, a refusal, exactly one `runModelSteps` call (spy), the strict-subset walk. Added:
the fallback run starts fresh, forged search results in the model's own text do not count, timeout and abort keep the
tokens spent, and one run through the real provider code with a stubbed `fetch`, which shows the request body carries
`web_search_20250305` with `max_uses` 3 and `submit_playbook` with `strict: true`.

## Searched and used (rules 14 and 15)

- The AI SDK's multi-step call through `runModelSteps`, and `anthropic.tools.webSearch_20250305` of the installed
  `@ai-sdk/anthropic`. `ai` and `zod` are new in `packages/server-admin/package.json`, both already in the catalog.
- Reused: the document checks and search ledger of `@erp/knowledge/playbooks`. `sources.ts` needed no change.
- `model-calls.ts` is not ported: it writes one row per call for a business of an agency; a generation belongs to no
  tenant and its tokens go on the playbook row (TKNW2S05b).
- The strict rules were read in Anthropic's public documentation ("Structured outputs schema rules" and "Structured
  outputs on later models"). They allow a type list with `null`, which is what zod gives for `notes`. No live request
  has confirmed that the provider accepts this schema; TKNW2S05b's live check will.

## Deviations

- `stopWhen` is also true after the third refused submission; the brief names only an accepted one. No later step could
  change the outcome.
- A `submit_playbook` call that misses the tool's shape is answered by the SDK and is not one of the three submissions;
  `maxSteps` bounds it, and such a run can end `playbook_no_document`.
- `finish_research_step` counts one step per turn and only the step the model is on, so three calls at once cannot skip
  the research.
- The roofing and pest-control documents are imported from `packages/knowledge/test/playbooks/fixtures.ts` (TKNW2S03)
  instead of ported a second time. The third segment is house painting in Norway, in NOK.
- `PLAYBOOK_PROMPT_VERSION` keeps the source's value `playbook-v1`, though the text is adapted: it is the first version here.

## Notes for later steps

- `generatePlaybook` never throws and returns only a code, as the brief says, so the cause behind
  `playbook_model_failed` is lost: a request the provider refuses (400) looks the same as an outage. TKNW2S05b's runner
  retries both and cannot log which it was. Adding the error to the failed outcome would be a small change there.
- A malformed `AI_TASK_OVERRIDES` also ends as `playbook_model_failed`.

Skipped: none here; the live check is TKNW2S05b's. UI deferred: none.
