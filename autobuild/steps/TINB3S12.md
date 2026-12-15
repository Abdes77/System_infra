# TINB3S12 · Documents: what the AI reply and takeover are and how to run them

## Outcome

The documents describe what TINB3 built, as added sections and lines only (what other tracks
wrote is not rewritten; `autobuild/CHAIN.md` rule 4, "Shared documents"):

- `docs/ARCHITECTURE.md`: a section "AI replies and takeover in the inbox (track TINB3)": the turn
  (one AI SDK `generateText` with three tools and at most six steps through `runModelSteps` of
  `packages/server/src/adapters/model.ts`; `inboxModelTurn` and the daily limit shared with
  `ai.ask`), the prompt with customer text as data and the lead's context, the guard and its codes,
  the job `inbox.reply` (gates, 5 s debounce, 60 s lease, the commit through `queueOutbound`'s
  `within`), the pause encoding of `ai_paused_until` (`'infinity'` until released) and `ai_paused_reason`, the
  provider signal, the send-time
  withhold, opt-out, the kind `inbox.handoff`, tables `3620` and `3621`, the six procedures in one
  table (feature, grant, input → output; the rows of section 10 exist since TINB3S08, so this section
  adds prose only), and what TINB4 relies on (`inboxModelTurn` with task
  `inbox.leads`, the `extra` tools hook of `turnTools`).
- `docs/HOWTO.md`: "## Switch on AI replies for a channel" (the feature key `inbox.ai.reply` for
  the tenant, `inbox.ai.settings.set` with `enabled: true`, `inbox.channels.update` with `aiMode`
  `draft` first, then `auto`; how a member takes over and gives back; STOP and START).
- `docs/RUNBOOK.md`: "## Inbox AI: the daily limit" (`limits.aiRequests`, default 200, the counter
  key shared with `ai.ask`, the once-a-day `inbox.handoff` with reason `ai_limit`, how to raise the
  limit per tenant) and "## Inbox AI: a stuck lease or an unanswered conversation"
  (`reply_lease_until` runs out after 60 s by itself; reading `handled_through_seq` against
  `message_seq`; `inbox.conversations.release` starts a turn; the turn rows of
  `tenant.inbox_ai_turns`).
- `docs/BUILD_REPORT.md`: "## Final build, track TINB3": what was built, what main already had and
  was reused instead of ported (the `docs/DECISIONS.md` lines "TINB3 (15 December 2026)"), the KPI
  readings of TINB3S11, what is not verified (no live model call: no Anthropic key in the build), the
  reviews done on Opus with Fable owed.
- `autobuild/UI_DEFERRED.md` (this brief names it): a subsection "### Track TINB3 (AI replies and
  takeover), added by TINB3S12" under "Screens deferred until the owner's mockups", with the rows
  of "Screens for later" of `autobuild/SPEC.md` as they stand there, and any `UI_DEFERRED:` line of
  the step reports.
- `THIRD_PARTY.md`: complete; one row per ported file (compare with the files whose header or
  report says "ported": settings, contract, tool definitions, prompt, situation, hints, hours,
  money, guard, parse, reply, locks, opt-out and the ported tests), no empty cell.

## Read

- `autobuild/SPEC.md` "Screens for later", QINB.52; `docs/DECISIONS.md` lines starting `- TINB3`
- `autobuild/reports/TINB3S*.md` (their `Deviations:`, `Skipped:`, `UI_DEFERRED:` lines), `autobuild/reports/TINB3S11.md` (readings)
- `docs/ARCHITECTURE.md`, `docs/HOWTO.md`, `docs/RUNBOOK.md`, `docs/BUILD_REPORT.md`: their headings (`grep -n '^## '`) and the TINB sections as the model (`## Unified inbox (track TINB)`, `## Final build, track TINB`)
- `autobuild/UI_DEFERRED.md` lines 220–260 (TINB's subsection)

## Owns

- Added lines in `docs/ARCHITECTURE.md`, `docs/HOWTO.md`, `docs/RUNBOOK.md`, `docs/BUILD_REPORT.md`, `autobuild/UI_DEFERRED.md`, `THIRD_PARTY.md`

## Do not change

- Code, tests, tools (`packages/**`, `apps/**`, `tools/**`, `templates/**`, `e2e/**`); every frozen
  file; `docs/HUMAN_TODO.md` (nothing to add: no live check in this track).

## Interfaces

- Reuse before port (rule 15): the documents say what was reused from main; they describe no second
  copy of anything.

## Done when

- `pnpm verify` exits 0
- `grep -q '^## Switch on AI replies for a channel' docs/HOWTO.md && grep -q '^## Final build, track TINB3' docs/BUILD_REPORT.md` succeeds
- `grep -q 'inbox.reply' docs/ARCHITECTURE.md && grep -q 'inbox.ai.settings.get' autobuild/UI_DEFERRED.md && grep -q 'reply_lease_until' docs/RUNBOOK.md` succeeds
- every ported file has its row: `for f in ai/settings.ts ai/tools/definitions.ts ai/prompt/build.ts ai/hours.ts ai/guard/guard.ts ai/reply/job.ts handoff/opt-out.ts handoff/locks.ts; do grep -q "packages/server/src/inbox/$f" THIRD_PARTY.md || exit 1; done` succeeds
- `node tools/checks/report.mjs --extras`, `node tools/checks/owner-docs.mjs`, `node tools/checks/findings.mjs --report` and `pnpm check:licences` exit 0
- `git diff --numstat HEAD -- docs/ARCHITECTURE.md docs/HOWTO.md docs/RUNBOOK.md docs/BUILD_REPORT.md` shows 0 deleted lines

## Out of scope

- Any code; the track's pull request (the closing of the track session).

## For the reviewer

Check the documents against the code and the readings of TINB3S11. Fix documents only: a mismatch
in the code goes into your report under `For the chain session:`, never repaired here.
