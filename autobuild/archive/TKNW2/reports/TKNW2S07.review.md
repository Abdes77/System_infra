# TKNW2S07 · Review

No MUST finding and no change of behaviour. One test assertion and two comments changed.

**Order of reading, for whoever relies on this as the independent review:** the brief says to read the builder's
report only after forming own findings. I printed it together with the brief in my first call, so I had read it
before the diff. The checks below come from the code, not from that report. TKNW2S08 reviews the whole track again.

## Found and changed

1. **Minor, test gap.** `storeErrorOf` (`packages/server/src/knowledge/playbooks.ts`) maps the database errors
   `22P05` and `22P02` to `playbook_not_storable`, but only `22P05` (a NUL) was tested. Half a surrogate pair gives
   `22P02` (seen in psql). The code was right; the case is now in `packages/server/test/knowledge/playbooks.test.ts`,
   "refuses a section that cannot be replaced ...".
2. **Minor, comments no longer true after this step.** `packages/server/src/inbox/ai/prompt/playbook-block.ts` said
   "No playbook is stored yet"; `packages/server/src/inbox/ai/settings.ts` said `trade` names a built-in playbook
   only. Both corrected, comments only. The two files are not under "Owns" and not under "Do not change".

## Checked, nothing to change

- **Procedures:** `get` is `read`, `override` and `reset` are `change`; all three have feature
  `knowledge.playbooks`, scope `tenant`, grant `customize`. Feature off is 404, grant missing 403, both tested.
- **Tenant:** taken from the request only; an extra tenant, segment or version in the input counts for nothing
  (tested). Every query filters by `tx.tenantId`; A's overrides never reach B's snapshot (tested).
- **Writes:** both go through `commitChange`; audit rows and events carry section and versions, no text. A reset of
  nothing rolls back and leaves neither.
- **Content:** checked by `parsePlaybookSection` before the write and by `applyOverrides` at each read. A 2 MiB
  list (the request limit) is refused with one issue in about 1 ms, so a refusal cannot grow into a huge answer.
- **Published only:** through `platform_api.knowledge_playbook_published`; draft, retired, JSON `null` and
  rule-breaking documents are tested.
- **Inbox:** the flag comes from the uncached runtime row of the route, the read happens with no transaction open,
  and `buildTurnPrompt` and `guardReply` get the same snapshot. Off or null gives the placeholder. The price norm case
  fails if either of the two misses the snapshot.
- **Boundaries and reuse:** the store imports only `@erp/db` and `@erp/knowledge/playbooks`; no segment is stored
  beside `playbook.trade`; no duplicate of existing code found. The `THIRD_PARTY.md` row is there, and the port
  matches the source file.
- **Feature key:** in no plan, seed or migration; the filter `knowledge.` already keeps it out of the test plans.
- **Deviations of the builder:** the `docs/ARCHITECTURE.md` row and the check inside the store are sound.
- No frozen contract file changed, no migration, no screen, no test weakened.

## Left as it is

- TKNW2-07-1 (no limit on the size of the whole effective playbook) is recorded in `autobuild/FINDINGS.md`. I agree
  that it is not a blocker: it costs the workspace's own AI budget only.

## Commands after the changes

- The six test targets of the brief: 21 files, 1234 tests passed. After it Biome re-wrapped the new assertion;
  `playbooks.test.ts` was run again: 7 passed.
- `node tools/verify.mjs --only typecheck` and `--only lint`: exit 0 on the final files (lint first failed on the
  format of my new assertion, which was then formatted). `--only check`: exit 0, run before that formatting.
- Not run: the full `pnpm verify` (the brief's gate note asks a reviewer for the commands above only) and
  `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` (the gate runs them).
