STATUS: DONE

# TINB3S12 · Documents: what the AI reply and takeover are and how to run them

Attempt 3. The document sections written in earlier attempts were kept after a check against the
code (`INBOX_MAX_STEPS = 6`, `REPLY_LEASE_SECONDS = 60`, `DEFAULT_DAILY_REQUESTS = 200`,
`MAX_RECIPIENTS`, the 15 guard codes of `packages/server/src/inbox/ai/guard`). Attempt 2 failed only
because `pnpm verify` ran past the orchestrator's 1000 s limit. This attempt changes no document:
it runs verify again with nothing else running, and it finishes in 814.9 s.

## Done when

- `pnpm verify` exits 0. The full command ran in the background with nothing else running:
  `Tests 32858 passed | 30 skipped (32888)`, `verify: pnpm test ok in 814.7 s`, `verify: ok in 814.9 s`, `EXIT=0`
  (wall time 13m35s). This matches TINB3S11's reading of 829.7 s. The 1000 s timeout in attempt 2
  was caused by machine load, not by this step: the step changes only Markdown.
- `grep -q '^## Switch on AI replies for a channel' docs/HOWTO.md && grep -q '^## Final build, track TINB3' docs/BUILD_REPORT.md` succeeds (printed `g1`).
- `grep -q 'inbox.reply' docs/ARCHITECTURE.md && grep -q 'inbox.ai.settings.get' autobuild/UI_DEFERRED.md && grep -q 'reply_lease_until' docs/RUNBOOK.md` succeeds (printed `g2`).
- Every ported file has its row: `for f in ai/settings.ts ai/tools/definitions.ts ai/prompt/build.ts ai/hours.ts ai/guard/guard.ts ai/reply/job.ts handoff/opt-out.ts handoff/locks.ts; do grep -q "packages/server/src/inbox/$f" THIRD_PARTY.md || exit 1; done` succeeds (no `MISSING` line).
  Every file under `packages/server/src/inbox`, `packages/server/test/inbox` and `packages/api-contract/src` that mentions "ported" or "customer-support" was compared against `THIRD_PARTY.md`. Only three had no row, and none of them is ported: `ai/reply/handoff.ts` says "not ported", `locales/en.json` only contains the word "unsupported", and `contract/index.ts` only contains "supported". No inbox row of `THIRD_PARTY.md` has an empty cell (`grep 'inbox/' THIRD_PARTY.md | grep -c '| *|'` gives 0).
- `node tools/checks/report.mjs --extras` → `report: ok`; `node tools/checks/owner-docs.mjs` → `owner-docs ok: CLAUDE.md, docs/HOWTO.md and docs/RUNBOOK.md are complete`; `node tools/checks/findings.mjs --report` → `findings ok: docs/BUILD_REPORT.md tells what docs/security/findings.json says`; `pnpm check:licences` → `licences ok: 770 packages`. All exit 0.
- `git diff --numstat HEAD -- docs/ARCHITECTURE.md docs/HOWTO.md docs/RUNBOOK.md docs/BUILD_REPORT.md` shows `28 0`, `27 0`, `13 0`, `16 0`, so no line was deleted.

## What was written

- `docs/ARCHITECTURE.md`: "## AI replies and takeover in the inbox (track TINB3)". It covers the turn, the prompt, the guard and its codes, the job `inbox.reply`, the pause encoding, the provider signal and the send-time withhold, opt-out, `inbox.handoff`, tables 3620 and 3621, the six procedures (prose only; section 10 already has the rows), what TINB4 relies on, and what is not verified.
- `docs/HOWTO.md`: "## Switch on AI replies for a channel".
- `docs/RUNBOOK.md`: "## Inbox AI: the daily limit" and "## Inbox AI: a stuck lease or an unanswered conversation".
- `docs/BUILD_REPORT.md`: "## Final build, track TINB3". It covers what was built, what was reused instead of ported, the readings of TINB3S11, what is not verified, and the reviews (Fable owed).
- `autobuild/UI_DEFERRED.md`: "### Track TINB3 (AI replies and takeover), added by TINB3S12". It has the two "Screens for later" rows and the `UI_DEFERRED:` line of TINB3S04.
- `THIRD_PARTY.md`: already complete from steps S02–S10. Nothing was added.

Rule 14 search: none. This step only writes documents, so there was nothing generic to look for.

Deviations: none.

Skipped: none. This step has no live check, and nothing was added to `docs/HUMAN_TODO.md`.

For the chain session: on this machine `pnpm verify` takes about 815–830 s when nothing else runs, which is close to the orchestrator's 1000 s limit. Under load it goes over, as it did in attempt 2.
