# Plan notes, track TSI1

For the orchestrator, the reviewers and TSI1S14. Design: `docs/design/part-44.md`. No builder edits this file.

## How the run goes

- **Before `init`** (or at the latest before TSI1S10a is issued): `git fetch origin claude/final-build-tui08 && git merge --no-edit 442d25f13`. It is one commit, "Staff page parts and the page scan helper", that TUI08 and TUI19 merged in the same way; tried with `git merge-tree`: no conflict. The brief of S10a has a way round it if
  it was not done.
- **S01 is done**: `autobuild/steps/FACTS.md`. The shared texts `TSI1-common.md` and `TSI1-contract.md` belong to every brief.
- **Order**: S02, S03, S04, S05, S06, **S08, S07**, S09, S10, S11, S10a, S10b, S10c, S12, S13, S14. S08 stands before S07 so that the Review F of S03, S06 and S08 comes while nothing else rests on S06, and because S07 needs a real `results`. S11 stands before the pages, so that a hole is found early. S12 has the machine to itself.
- **Gates** (`autobuild/CHAIN_C.md`, difference 8): every step has `skip_verify`; its gate runs the step's own checks and `tsi1-checks.mjs static`, which runs `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check`, the last beside the first two (93 s together). `tsi1-checks.mjs verified <step>` asks for the builder's line `Verify: exit 0 in <s> s`
  from one full run, in S03 to S08, S10 to S10b and S11. Not asked in S02 (tests only), S09 (`pnpm check` is its proof), S10c (unless product code changed), S12 (tools only), S14. The full run of the acceptance is S13's; its gate does not repeat it: on this machine `pnpm verify` can pass its 1,000 s with every test green (`docs/acceptance/suites.json`, 21 December).
- **Reviews**: Review F runs twice, on Fable at high: S08 (with S03 and S06) and S10 (permission). The account's meter stood at 13 % on 23 December 2026. At 70 % or more: Opus, high, and a line in `autobuild/FABLE_OWED.md`. S03 has a review on Opus at once as well, because every later step rests on its tables. S06 has none of its own: S08's reads its files. S10b's page is read by S10c's review.
- **A build never runs on Fable.** The third attempt of an Opus step, the fourth of any step and every `retry` name `fable`, because it is the top of `models`. Start such a **build** action on `opus` at `high`, everything else as printed; no line in FABLE_OWED is needed for it.
- **A migration that a review changes**: the local databases know the old file. After the review's gate run `pnpm db:setup && pnpm db:migrate`; if the migrator refuses, the local test databases are dropped and made anew (never a hosted one).
- **At closing** (`autobuild/CHAIN.md`, step 6): this file, `steps/` with FACTS.md and the two TSI1 texts go into the archive with the rest. TWS5 changes `knowledge/extract.ts` on its branch: whoever comes second keeps both (S08 changes only the body of `runKnowledgeExtract`). `packages/db/test/tenant-tables.test.ts` counts tables: count again after a merge.
- `Deploy:` migrations 4400 to 4402 run; no variable, no start-up check; nothing behaves differently.

## Decisions of the plan

Each is a gap of the spec or of the design, settled by the default the documents give, else by the safer reading. TSI1S14 copies them to `docs/DECISIONS.md`.

- P1. The three functions go where the newest tracks put theirs (`client-role.extras.json`, `SURFACE`, the isolation inputs, THREAT_MODEL CF-8), not into the frozen list the spec names: that list holds the functions of tenancy.md section 3 only. No frozen file changes.
- P2. A content's hash is `sha256Hex(canonicalJson(content))` with the `node:crypto` helper `packages/server` has; no new dependency on `@noble/hashes`.
- P3. Nothing is recorded for a run on the process's own base (number 0), for whatever reason it runs: there is no version it could be recorded for.
- P4. `platform.automation_switches` gets a column `rev`: the spec wants every change to be compare-and-set on `rev`, and the design's table has none for the switches of all and of one tenant.
- P5. An event never names a tenant. Events are insert only, and "a deleted tenant leaves nothing in the platform tables that name one"; the staff audit row names the tenant of a switch, as it does everywhere.
- P6. "The version in use came from code" means: its origin is `code`, or its number is `automations.base`. A text that staff wrote and that a later deployment brings as its base is one row (unique hash) with the origin of the first writer; without this the pointer would stop following the code.
- P7. `automations.read` and `automations.manage` belong to the owner role alone. The design names no role; giving `support` the reading later is one migration.
- P8. `freeze` does not stop the pointer from following the code: it stops trials, and every process runs its own new base at once anyway.
- P9. A failure of a version is only what the design lists: an answer that cannot be read, more than half of the acts refused by an `output` limit, a missing fact, an unknown act. A model that does not answer, a database that is away or a run that was cut off is not recorded, else an outage would look like a bad version.
- P10. A touch is counted also when the run ends quietly: "counts the run and nothing else" is read as no failure and no reason, because a touch must never be lost.
- P11. The tenant's own mean behind a ratio: the mean of the raw number of the 200 newest units that began before the unit, of any version; under 5 units, or with a mean of 0, the unit is finished without a value.
- P12. Grades are not asked for and do not count for `due_at` in this track: their values come with TSI3, and a date in the past that nobody can work off would queue the job for ever.
- P13. The unit of `knowledge.extract` is named by the final address (hash of `pageKey(page_url)`), not by the crawl's `url_hash`: facts carry only the final address, and two addresses that lead to one page are one page.
- P14. A higher `format` is carried over after the same five minutes as a new base, not at once: until then the old build could not read the new version. A process of the new build runs its own base meanwhile.
- P15. A failed run, the results job and the retention write through `commitChange` with an audit entry of counts: there is no other way to write in a tenant. "Without an audit row of its own" holds for the row inside an automation's own change.
- P16. `stillInForce` is left to TSI3, whose spec builds it; nothing in this track waits in a queue.
- P17. The staff's playbook research (`packages/server-admin/src/playbooks/generate.ts`, TKNW2) is an exception of Q44.211, not an automation: no tenant's data, and a person publishes each draft.
- P18. The measurements of `automations-server.mjs` are no suite of `pnpm accept:run`: its time budget is full. The tracks of part 44 run them by name.

## Warnings of `ab.mjs validate`

- "the last step should be kind accept": the spec's outline puts the documents last; S14 changes only documents and runs `check` itself.
- "milestone M3 has 4 steps but no integrate step": S11 attacks the parts of M1 to M3 together through the real job, procedures and databases, S12 runs them together under kills, and S13 runs everything.
