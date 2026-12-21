# Review: T06B fourth and fifth merges of main (647fd599, 4b50215b)

Independent review of the merge resolutions in 647fd599 (merge of main 6f9518fd: T13C, T11A, T21A) and
4b50215b (merge of main 3e8f9662: T10D), from T06B's 32d50cef. Verdict: PASS. No changes needed.

## 1. `docs/contracts/tenancy.md` record lines

- Hashes (`git show <commit>:docs/contracts/tenancy.md | sha256sum`): 32d50cef = 4f2709a7…, 6f9518fd and
  3e8f9662 = 7f98873b…, 647fd599 and 4b50215b = a4ce9ff7…. The change line for 4f2709a7… and the merge line
  a4ce9ff7… (merge of 4f2709a7…, 7f98873b…) name the right hashes.
- Why the line was replaced: main's 7f98873b… line is a merge of 4316446a… and 1ccc94d9…, and T06B's third merge line
  (4f2709a7… = merge of 491d2add…, 1ccc94d9…) also named 1ccc94d9…. A hash can be a merge parent only once, so
  replacing T06B's line with a change line follows the earlier merges and docs/HOWTO.md.
- The clause is accurate. The `-U0` diff of 1ffe8dbb's main parent (a4b11da4, tenancy 1ccc94d9…) to 1ffe8dbb
  (4f2709a7…) holds the 11 new §3 rows the clause names (`billing_state`, `billing_stage`, `tenant_set_plan`,
  `plans_public`, `billing_advance`, `billing_notices_claim`, `billing_notice_sent`, `trial_offer_resolve`,
  `signup_set_offer`, `signup_mark_trial`, `billing_subscription_attach`). It also holds the changed rows
  `provision_tenant` and `funnel_track`, and nothing else. No clause number moves.
- The review field `autobuild/reports/T06BS09b.review.md` resolves to
  `autobuild/archive/T06B/reports/T06BS09b.review.md`, because `frozen.mjs` searches `autobuild/archive/*/reports/`.
- Nothing is lost from either side. The `-U0` changed-line diffs a4b11da4→1ffe8dbb, 6f9518fd→647fd599 and
  3e8f9662→4b50215b have the same checksum, so T06B's change over main is identical in all three merges. Main's
  T11A changes (§1.x, §5) are all kept. `git diff 3e8f9662 4b50215b -- docs/contracts/tenancy.md` shows only
  T06B's rows. 6f9518fd and 3e8f9662 have the same tenancy text.
- `node tools/checks/frozen.mjs --reviewed` exit 0: 52 frozen files match the manifest and are reviewed. The plain
  run also exits 0. Main's moved `c87a38a0…` change line appears once.

## 2. `docs/THREAT_MODEL.md`

- Line 189 is main's T10D row "CRM quotes and interactions" and line 190 is T06B's "Billing and trials" row. Against
  3e8f9662 the merge adds only T06B's rows: Billing and trials, plus CF-4 (T06BS09b), CF-7 (T06BS06, T06BS07a) and
  CF-8 (T06BS02a, T06BS02b). Against 32d50cef it removes nothing.
- The merge also differs from main in the proof cell of the T19A sandbox row. That change comes from T06B's second
  merge, where main's row failed `--schema` (DECISIONS line 4535); the three files it names exist.
- `node tools/checks/findings.mjs --schema` exit 0.

## 3. `packages/db/test/client-role.extras.json`

- Both merges were compared entry by entry against the union of their two parents: nothing extra, nothing missing,
  no duplicates.

## 4. `tools/accept/suites.json`

- Compared suite by suite against both parents. Every merged entry equals one side, except `S099:kpi:k2`: T06B had
  120 s, main 220 s (main's base value), merged 105 s. No other limit was raised, and main's raised values come only
  from main (`S097/S099:kpi:k1` 270).
- Totals: core 11,855 of 12,600 and all 16,200 of 16,200. `tools/accept/test/accept.test.ts` passes (36 tests).
- 105 s is reasonable. It runs the same `pnpm kpi:k2` command as the core `kpi:k2` suite, whose limit is 100 s, and
  the recorded runs took 50.7 s and 54.8 s.

## Observation (outside the four items, not changed)

- `node tools/accept/run.mjs --check` fails with "no entry for suite kpi:billing" and "no entry for suite kpi:ai".
  Main 3e8f9662 already fails it for `kpi:ai`. The merge took main's `docs/acceptance/suites.json`, as its DECISIONS
  line says ("chain B's instructions"), which drops T06B's `kpi:billing` result entry. That file is a generated
  result file, and the entry was not re-run on the merged code, so it was not hand-restored here. The chain session
  should re-run `pnpm accept:run --only kpi:billing,kpi:ai` before acceptance.

## Commands run

- `pnpm check`: exit 0.
- `node tools/checks/frozen.mjs --reviewed`: exit 0.
- `node tools/checks/findings.mjs --schema`: exit 0.
- `pnpm exec vitest run tools/accept/test/accept.test.ts`: 36 passed.

No frozen contract file was changed by this review. The merges' frozen-file change is `docs/contracts/tenancy.md`
only.
