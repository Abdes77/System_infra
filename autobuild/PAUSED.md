# Track TINB2: paused on 22 December 2026 (owner's order 6 on the board)

Resume only on the owner's word. Check-in `trig_01Tc4C16toQr6oN8T4FjDCLB` is disabled; enable it on resume.
`autobuild/ab.mjs` is paused.

## Where the track is

- 18 of 20 steps done, reviewed and pushed (last: TINB2S12 review, e2e69699a). Left: TINB2S13
  (acceptance), TINB2S14 (documents), then the closing.
- TINB2S13 attempt 1 was issued and stopped before it finished: no report, not a passed step.
- `origin/main` 6befe96fa is merged in the commit "TINB2: merge main (22 December 2026)". **That
  merge is UNTESTED as a whole and reviewed by nobody**; three tests are known to fail. Everything
  about it is in `autobuild/reports/TINB2.merge.md`. Do not merge the same main again.
- No patch file is needed: nothing is uncommitted. (`autobuild/failed/TINB2S01.wip.patch` is old;
  that step is done.)

## Already measured (before the merge, on e2e69699a's code; not valid as acceptance after it)

- `pnpm verify`: exit 0, 750 s, 32,907 passed (18 December 2026, 18:58 UTC).
- K1 0 leaks and K2 12,236 of 12,236 (TINB2S11); KINB1 stored p95 3,613 ms (target 5 s); KINB4 0 lost,
  0 duplicates, 0 wrong tenant, answer p95 25 ms (target 150); KINB5 0; KINB6 0 accepted of 44; KINB13
  300 of 300.
- The browser suite and K3 to K7 were not finished. The live Meta check needs a Meta account.

## Open before this track may land

1. **Security, high:** a website visitor who types another person's email or phone joins that
   person's lead, and TINB3's AI prompt then holds that person's messages (read in the code of the
   merged branch, not reproduced). `main` alone has no widget channel, so it is not exposed there.
   Plan: `TINB2.merge.md`, point 5. Do not switch the AI on for widget channels before it is closed.
2. The three failing tests of `TINB2.merge.md` (b).
3. Points 4 (test that a Meta reply holds the lead, two edge cases) and 6 (an `unverified` channel
   can still send; the reconcile keeps its route) of `TINB2.merge.md`.
4. An independent Opus-high review of the merge and of these repairs. It must look at the widened id
   format in `tools/checks/findings.mjs` and the two adapted cases of
   `packages/server/test/inbox/ai/takeover.test.ts`.

## Next, in order

1. `git fetch origin main claude/coord`; read the board's orders and the owner's new plan.
2. `pg_ctlcluster 16 main start && pnpm install && pnpm db:setup && pnpm db:migrate`
3. One Opus-high agent does "Open" 1 to 3 as commits "TINB2 merge repair: ...", runs the commands
   `TINB2.merge.md` (e) lists as not run, and completes that report; then the review of 4.
4. `autobuild/plan.json` and the briefs of TINB2S13 and TINB2S14: steps and briefs are locked while a
   step is issued, so commit the edits first; the next gate then spends attempt 1 of TINB2S13 on
   them and issues attempt 2 on the new text. Edits: gates as `autobuild/CHAIN_C.md` difference 8
   (`skip_verify` on TINB2S14 with the three `tools/verify.mjs --only` checks); the brief of TINB2S13
   says a verify over 1,000 s with every test passing is a note, not BLOCKED (OWNER line of 18
   December 2026); limits stay.
5. `node autobuild/ab.mjs resume`, then `node autobuild/ab.mjs next`, and on as
   `autobuild/ORCHESTRATOR.md` says; then the closing of `autobuild/CHAIN.md`, "On the board": pull
   request open, "ready" with the `Deploy:` line to the chain session, no merge by this session.

## For the closing message

- `Deploy:` tenant migrations 3610 to 3614 and platform 3610; variables `META_APP_ID`,
  `META_APP_SECRET`, `META_WEBHOOK_VERIFY_TOKEN` (without them Meta's webhooks are refused; the app
  starts), `TRUSTED_PROXY_HOPS`; the storage bucket's CORS rule (`docs/HUMAN_TODO.md` 2.11).
- For the records part: record-store statements name no `tenant_id`, so each is planned over all 32
  partitions of `records_v2` (TINB2S17; inbox ingest p50 39 to 69 ms).
- For TINB4 and TINB3: `inbox.thread.human_replied` can arrive twice; an email or phone typed into the
  widget is unproven and must stay out of the AI's context.
- A member's image to a widget is refused by the adapter although the channel declares images; the
  widget's message list repeats its first 100 messages while an older one is stuck in sending.
- `packages/db/test/snapshot.test.ts` failed once and passed on the next run (18 December 2026).

## Overlap with other tracks

- TINB3 (merged): the same inbox files. TINT (held): `tenant.connector_calls` source check; 3612 now
  holds the full list, so TINT's 3752 must too. TWEM and part 40's TIMPVH wait for this track.
