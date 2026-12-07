# Plan review

Two rounds: one plan check plus three critics, then the completeness critic again. Model policy: `docs/SPEC.md` section 6, where "the strongest tier" means `fable`. The planner and the completeness critic ran on fable at high; the step-design and cost critics ran on opus at high. No separate architecture agent at xhigh was used, because sections 4 and 5 of the spec fix the stack and the layout.

## Round 1

**Model, effort and cost (opus).** 14 findings, 6 MUST.
- Script, MUST, applied in `autobuild/ab.mjs`:
  - The retry ladder's third attempt could move an opus step onto fable. Fable is now reached only on the last rung.
  - A rescue replacement inherited its parent's fable permission without counting against the caps. Each listed id is now one slot, shared with its replacements.
- Plan, MUST, applied: the four design steps and the threat model were longer and wider than "short":
  - S006 lost the id and outbox tests, and its platform-function tests moved to S102 (opus).
  - S014 lost the R8 and R23 suites, which moved to S103 (opus).
  - S028 keeps xhigh only for the resolve and upgrade rules; fixtures and the other tests moved to S104 (opus).
  - S088 writes only the threat model and findings; S087 writes its tooling and inventory.
- SHOULD, applied:
  - Split S069; S106 holds the contract, the skeleton and the gate.
  - Opus reviews on S041, S059 and S003.
  - Contracts may only gain a "Deviations" section.
  - Split acceptance (S105 runs the suites, then S092 writes the report; S110 then S100 for the final run).
  - A format test replaces the opus review of S093.
  - S039 runs on sonnet with an opus review and negative tests.
  - S001 runs on sonnet/medium.

**Step design (opus).** 15 findings, 4 MUST.
- MUST, all applied:
  - The e2e state carried over between runs; there is now a fresh `erp_e2e` database each run.
  - S092 ran even when hardening failed; the extras now depend on hardening.
  - Client-role extras were missing for `record_index`, `search_index` and Stripe event ids.
  - The M1 chain lacked dependencies on the M0 tooling.
- SHOULD, all applied: missing dependencies, KPI `--pass` checks, wider protect lists, a findings lock file, frozen tests that could pass on an empty catalog, `insertRawRecord` one step earlier, three splits, the email text source, `admin.core` and the staff route-containment test, `needs_env`, and a `CLAUDE.md` check.

**Completeness and architecture (fable).** 15 findings, 10 MUST.
- MUST, all applied:
  - R30 is tightened and reported "met with exception": the sign-in tables stay in schema `auth` with pinned verbs and an import rule, and `docs/HUMAN_TODO.md` asks the owner to confirm.
  - The core report is always written.
  - The import table was fixed.
  - The RLS policy uses `nullif(…, '')`; this was confirmed on PostgreSQL 16.
  - Seeding uses `INSERT … SELECT` under forced RLS.
  - The K3 steps moved before the fable reviews of enforcement, with suites run with every field indexed.
  - The browser harness was rebuilt.
  - The frozen files are really protected (see the script change below).
  - The usage sweep for seats and records was added (S108).
  - Hosted-database role safety (`assertSafeDbRole`) and a direct URL for migrations were added.
  - The template store and `applyUpgrade` moved to `server-admin`.
- SHOULD, all applied: a sign-in library research step (S101), a K1 self-test with planted leaks, opus reviews of S087 and S088, draft rebase rules, the BUILD_ID format, the PWA chunk test, `BlockBoundary` for missing features, the installability method, no records in the admin preview, and named importer paths.
- Script, applied: `protect` now binds the reviewer as well as the builder.

**Found while checking the revised plan.** A protect list holding one path that does not exist yet made `git add` refuse the whole list, which switched protection off for every path in it, and its restore failed the same way. The script now hashes and restores each protected path on its own. Tested in a scratch repository: an edit is detected and restored, and a file created under a missing protected path is detected and removed.

## Round 2 (completeness critic, fable)

11 findings, 2 MUST, all applied:
- (MUST) "Built" is read from `autobuild/state.json`, and null readings are stamped "not built".
- (MUST) The K3 harness always migrates, and refuses empty or short pages.
- Hardening checks run only specs that exist.
- Coverage registries live outside protected folders.
- Frozen server tests use only what exists when their implementer runs.
- S107 was added to the dependencies of its consumers, and the seed stores branding.
- `unsafeDbEnv` replaces database URLs in tests.
- Findings whose fix needs a frozen path become owner decisions.
- The environment is rebuilt after the machine is replaced.
- S027 no longer hangs on the K3 harness.
- Each extra depends only on hardening, the core report and the core steps it uses.

## Not acted on

- Cost critic: S028 at high instead of xhigh. Kept xhigh, but only on the narrowed part (the resolve and upgrade merge rules, including an open draft during an upgrade), as the critic's own fallback allowed. This is one of the two xhigh design steps section 6 permits.
- Cost critic: S025 at sonnet/medium. Kept sonnet/high: it is the K3 measurement and has no review, so a careless harness would produce a false reading.
- Warning "milestone M0 has 5 steps but no integrate step": M0 is tooling only, each step is proven by its own self-test, and S002 and S003 have opus reviews.

## Fable use after review

Matches section 6, as checked by `node autobuild/ab.mjs validate` (`fable_use`, enforced through `plan.fable_policy`):
- design steps S006, S014 and S020 at high, and S028 at xhigh with a reason;
- threat model S088 at high;
- reviews at high of S008 and S010 (row-level security and tenant context), S022 and S023 (enforcement in the record store), and S069 and S070 (staff sign-in boundary and support sign-in).
- Beyond these, fable runs only through the script's own failure handling: the last rung of the retry ladder, a third review attempt, and a rescue retry.
