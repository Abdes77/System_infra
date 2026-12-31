# Plan review of track T13D

Planner, 19 December 2026; review round 1 by three critics on the same day. Critic A (architecture
and completeness) ran on opus at high in place of fable (chain B: no Fable); critics B (step
design) and C (model and cost) on opus. Each finding was checked against the code before it was
applied.

## Validate

`node autobuild/ab.mjs validate`: valid, 12 steps (sonnet/high 5, opus/high 4, sonnet/medium 3),
0 errors, 1 warning:
- "the last step should be kind accept": T13DS11 (docs) runs after the acceptance T13DS10 on
  purpose (chain B rule 11: acceptance run, then the documents, added lines only); no code, its own
  check (`t13d-docs.mjs`) and `node tools/verify.mjs --only check` prove it.

## Owner rules for this run (written into every code brief)

- No Fable: every review the spec gave to Fable runs on opus at high by an agent that did not see
  the work. plan.json names no fable.
- Verify (C1, owner 18 December 2026): `pnpm verify` runs at about 967 of its 1,000 s
  (`docs/acceptance/suites.json`). Never pause or hold because verify ran past a time limit or a
  test outside the track failed: run it once more at once, write a note in the report and in
  `docs/DECISIONS.md`, go on; a step whose attempts run out only for that reason is closed with the
  note; never raise a limit.
- No new screen and no browser test; no own AI harness; migrations 1320 to 1329
  (`autobuild/checks/t13d-owner.mjs`).

## Round 1 findings and what was done

Critic A (architecture, completeness):
- A1 MUST, applied. Verified: `packages/api-contract/test/contract.test.ts` lists the FEATURES keys
  and its title exactly, and learns procedures and their feature from the table of
  `docs/ARCHITECTURE.md` §10 (several rows per group allowed). T13DS01 owns the key list and title
  (`t13d-s01.mjs` checks it); T13DS03a adds the row `ai` (feature `ai.history`) with `converse`,
  T13DS03b adds `conversationList`, `conversationRemove`, T13DS04 `conversationGet`. Never weaken the test.
- A2 MUST, applied. Verified in `packages/config/src/resolve.ts` (§5.8): `recordTypes` holds a type
  when any of read, create, update or delete is allowed. T13DS02 requires
  `ctx.policy.types[typeId]?.read.allow === true` (or a store probe) and uses `recordTypes` only for
  field visibility; a create-only test in `parts.test.ts` and in T13D case 4.
- A3 MUST, applied in T13DS03a (where the history is built): the new answer's grounds are the union
  with every history message's grounds (200, overflow); test "T13D case 3 (through history)",
  checked by grep in T13DS03a and by `t13d-eval.mjs`.
- A4 MUST, applied: `support_session`, `preview` (and `feature_off`) refuse all four procedures
  (T13DS03a, T13DS03b, T13DS04); a preview `Get` never closes (`closed_at` stays null); case 7
  extended to all four; T13DS08 gives no history members with `me.support` or a preview client.
- A5 MUST, applied in T13DS09: `via: 'ask' | 'converse'` in the case schema; the two injection
  cases and the hidden-field case use `converse`; refused display calls must show a display-check
  error, never `unknown_tool`; `t13d-eval.mjs` requires at least 3 new non-quality `converse` cases.
- A6 SHOULD, applied (T13DS03a): a retried first question answers the stored reply and its
  `conversationId` without a model call; only another user's message id is `NOT_FOUND`.
- A7 SHOULD, applied (T13DS03a; T13DS04 adds the digest to it): `select … for update` in
  `validate(tx)`, re-check, `seq` from `message_count`; tests for no `idle in transaction` backend
  while the mocked model runs and for two concurrent calls.
- A8 SHOULD, applied (T13DS02): `model` on every `AskOutcome`.
- A9 SHOULD, applied: `t13d-owner.mjs` scans every file of `packages/server/src/ai/` and
  `procedures/ai.ts`, and fails on any `.tsx` added under `packages/blocks/src`,
  `packages/runtime/src`, `apps/*/src`.
- A10 SHOULD, applied: `t13d-kpi-compare.mjs` compares values (K3 and K5 at most 1.5 x the start,
  K6 shell at most +2 kB and navigation p95 at most 1.5 x, K7 not lower) and K1's coverage counts
  (+2 tables, +4 procedures, +1 job, all covered). Timings get 1.5 x because they are noisy.
- A11 SHOULD, applied (T13DS03b): reuse `encodeCursor`/`decodeCursor` of
  `packages/server/src/email/log.ts` (verified: microsecond time and id), exported or generalised.
- A12 SHOULD, applied (T13DS01): both tables `keep` in `TENANT_TABLES`, so a tenant restore does not
  bring back conversations a user deleted (like `portal_users`); DECISIONS line.

Critic B (step design):
- B1 MUST, applied. Verified: `isolation/procedures.test.ts` swaps from `w.b.ids[to]` and asserts the
  swapped id is in the input. T13DS03a adds `aiConversationId`, `aiMessageId` to
  `isolation-inputs/types.ts` and seeds them in `isolation/world.ts` by the owner asking through the
  real `ai.converse` (so the stored digest is the owner's true one and the valid call succeeds);
  T13DS03b adds `aiSpareConversationId`; greps in the checks.
- B2 SHOULD, applied: T13DS01 owns `packages/db/test/tenant/base-tables.test.ts` (verified
  `ADMIN_READ_ONLY`) and runs `packages/api-contract/test`.
- B3 SHOULD, applied: T13DS04 owns `notifications/render.ts` (export only).
- B4 SHOULD, applied: grep checks for the case titles (S03a, S03b, S04, S07); new files checked by
  exact path (`ls`) where a filter would pass without them.
- B5 SHOULD, applied (T13DS07): no millisecond assertion; linear growth (16k at most 4 x 8k, 2 s ceiling).
- B6 SHOULD, applied: T13DS03 split into T13DS03a (opus high) and T13DS03b (sonnet high, opus high
  review); T13DS04 depends on T13DS03b, T13DS06 on T13DS03a. Milestones regrouped so none has four
  build steps without an integrate or accept step.
- B7 SHOULD, applied with C1 to C3: verify time in every code brief; T13DS06 seeds with `seedTenant`
  and direct rows, no `crmWorkspace`; every code report records verify's wall time and
  `node tools/test/count.mjs --slowest 10 .tmp/verify/vitest.json` (verified the option exists).
- B8 SHOULD, applied: T13DS10 runs the review-applied check first (also first in its checks) and
  reports BLOCKED naming the step, no retry.
- B9 SHOULD, applied: builder rule 14 named in S02, S03a, S03b, S04, S06, S08, S09.
- B10 SHOULD, applied: `t13d-eval.mjs` reads only `.ts`/`.tsx` files that are files.

Critic C (model and cost):
- C1 MUST, applied (see owner rules above).
- C2 MUST, applied. Verified that `vitest.config.ts` leaves out `*.slow.test.*` unless
  `ERP_SLOW_TESTS=1` and that `node tools/verify.mjs` writes `.tmp/verify/vitest.json`. The 501-row
  expiry case is `expire.slow.test.ts`, run as a T13DS06 check. New check `t13d-testtime.mjs <budget>`
  sums the file time of test files the track added (10 s per code step, cumulative 10 to 90 s);
  summed file time over-counts wall time on parallel lanes, so it is the stricter measure.
- C3 SHOULD, applied: briefs say verify takes about 16 minutes and to iterate with
  `node tools/verify.mjs --only typecheck|lint|check` (verified phases) and the step's own tests.
- C4 SHOULD, applied: T13DS05 `skip_verify`, `test:contract` dropped, `node tools/verify.mjs --only check` added.
- C5 SHOULD, applied: T13DS11 `skip_verify`, `--only check`, review sonnet at medium.
- C6 SHOULD, applied in part: the isolation test paths are dropped from S03a, S03b, S04, S06
  (`kpi:k1 --gate` runs them). Found while applying it: `pnpm test packages/server/test/ai` also
  matches `packages/server/test/ai-eval` (vitest filters are substrings), so every check now says
  `packages/server/test/ai/`; the eval set runs only in `kpi:ai --gate`. S02 keeps
  `packages/server/test/ai/` because the protected `ai.ask` tests must still run there.
- C7 SHOULD, applied: `t13d-suites.mjs` requires each lowered timeout to be at least 30 s and at
  least 1.5 x the suite's recorded seconds in `docs/acceptance/suites.json`.
- C8: same as B8, applied.
- C9 SHOULD, applied: T13DS01 on sonnet at high (opus high review stays).
- C10 SHOULD, applied: T13DS08 review opus at medium, `why` rewritten.

Nothing was skipped.

## What main has that changed the plan (start commit ae64ae2a)

- `effect` in `ProcedureMeta` (`read | change | spend`): `ai.converse` is `spend` like `ai.ask`.
- `defineSchedule` (part 2) is merged: the job is a `defineSchedule` entry, feature `core`.
- No `QUOTA_SITES`, no `FAIR_USE`, no person-column registry: nothing added; DECISIONS lines.
- permissions.md §5.3 and §5.4 exist: the design's §5.4 is **§5.5** (autobuild/SPEC.md aligned).
- `TENANT_TABLES` exists: both tables `keep` (A12).
- Reused: the text block's Markdown parser (`markup.ts`), the `getMany` slices of `feed/filter.ts`
  and `notifications/render.ts` (`checkGrounds`), `previewAsked` and `supportStaffId` of the device
  code, `canonicalJson` of `@erp/workflow` (digest), the email log cursor (A11).
- Acceptance list at 16,140 of 16,200 s for all suites: T13DS10 makes room by the written rule.
