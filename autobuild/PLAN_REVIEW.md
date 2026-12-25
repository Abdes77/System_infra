# Plan review of track T20D (public links)

One round, 24 December 2026. Three read-only critics (`opus` at `high`): completeness and architecture (C), step design (S),
model, effort and cost (K). The planning agent checked each finding in the code at `96e388662` before applying it. 34
findings: all applied, some in the form the track session settled; none was wrong. Before it, an independent threat reading of
the portal (21 items to handle, 18 to pin) had gone into the briefs.

Step ids changed: T20DS02 → T20DS02a, T20DS02b; T20DS04a → T20DS04a (limits), T20DS04b (request); T20DS04b → T20DS04c (data). The
critics' texts use the old ids.

## Completeness and architecture

| Id | Mark | Finding | What was done |
| --- | --- | --- | --- |
| C1 | MUST | A new feature key joins the test plan unless `testing.ts` excludes it, and that file was outside the step | True (`TENANT_FEATURES`). T20DS03a owns the exclusion; it, `billing/support.ts` and the list in `contract.test.ts` are named; a gate line looks for the first two |
| C2 | MUST | `covers` does not see `export` when the link role refuses it | True (`namedOf`, `allowsRaw(wanted)`). `creatorCoversLinkRole` in T20DS02b asks twice, once without the role's own `export` entry; the write of T20DS03a uses the same function; tests in both |
| C3 | MUST | Hiding fields that name members came after the frozen clause | The hiding is part of the composition in T20DS02b, before `portalPolicy`; the clause says so and names the three null ids. T20DS04c keeps the row, the query and the notice |
| C4 | MUST | The portal switched off should not revoke links | Settled: it ends no link, they are `suspended`. No `endLinks`, no change of `portalSettings.set`, no lock in creation. Gate document, T20DS03b, T20DS04b, T20DS05 and T20DS07 say so |
| C5 | SHOULD | One bucket for all link requests lets anybody hold off a tenant's links; the busy branch of `state.ts` charges the members' bucket | True. T20DS04a: per tenant and address (600), a tenant ceiling behind it (6,000), both always acting, the busy branch included. The order (look at the ceiling, address, ceiling) also bounds how many buckets a flood adds to the shared store |
| C6 | SHOULD | Single sign-on with default roles passes `clearLeftRoles` by | True (`giveRoles`). One revoking function, called from both; `sso/membership.ts` owned; three named tests; the time between the two writes of a directory removal is a residual of T20DS05 |
| C7 | SHOULD | `active` for links that answer 404 | `suspended` covers the record too; the row gets `suspendedBy` |
| C8 | SHOULD | `options` says neither what is exposed nor why a role cannot be used | `shownTypeIds` and `unusable` in `linkChoices` and `options`; `create` returns `shownTypeIds` |

## Step design

| Id | Mark | Finding | What was done |
| --- | --- | --- | --- |
| S1 | MUST | As C1 | As C1 |
| S2 | MUST | A browser suite closed by the time rule still fails `--floor` | True. New command `floor`: it excuses only a suite whose entry timed out and whose "Missed on time" line this gate wrote |
| S3 | MUST | `report.mjs --extras` is red today | True: run again, the same 8 errors. T20DS07 may bring exactly the rows it names in line |
| S4 | SHOULD | `suite` could pass a red case or read an old entry | The entry must be of this run, and red output in the kept tail fails. `kpi:k1:selftest` has its own pattern: it plants leaks, so its normal output holds "38 cases, 6 failed". The DECISIONS sentence is reworded |
| S5 | SHOULD | KP4 counted any three titles | `kp4` asks for the three exact titles as passed cases; T20DS04c keeps them in `links.test.ts` and its gate looks |
| S6 | SHOULD | The K6 baseline is not of the start | The track session measures K5, K6 and K7 on the base; see the rules below |
| S7 | SHOULD | T20DS02 and T20DS04a are each more than one step | Split as settled |
| S8 | SHOULD | T20DS04a waits for T20DS03b without need | T20DS04b waits for T20DS02b, T20DS03a and T20DS04a; T20DS05 waits for T20DS03b too. The cases of a revoked link write the row |
| S9 | SHOULD | `giveRoles` and `test/sso` missing in T20DS03b | In "Read", "Owns", `Ways out:` and the gate |
| S10 | SHOULD | The gate of T20DS05 leaves out code it may repair | Second test line: procedures, limits, scim, sso, auth (1,800 s) |
| S11 | SHOULD | A reviewer's change needs no full verify | `report` asks for the line in the review report when the review left changes of product files, tests or tools |
| S12 | SHOULD | T20DS01's claim on archive and deletion is not in its gate | `export-delete` and `lifecycle` are in its test line |
| S13 | SHOULD | The full verify stood late in T20DS06 | Directly after `--only check`; K3 and `test:e2e` last |

## Model, effort and cost

| Id | Mark | Finding | What was done |
| --- | --- | --- | --- |
| K1 | MUST | Builds climb to fable at attempt 3 | True (the planner's report had said 4). `max_attempts` 2; T20DS01 writes the DECISIONS line |
| K2 | MUST | Three more ways to fable | Rules below |
| K3 | MUST | T20DS01 on too small a model | `opus` at `high` |
| K4 | MUST | T20DS02 changes the shared cache and runs no isolation check | The four isolation files and `packages/server/test/portal` are in the gate of T20DS02b |
| K5 | SHOULD | Gates leave out files their step may change | T20DS05 as S10; T20DS04c runs `procedures/portal-links`; T20DS01 runs `k1.test.ts` |
| K6 | SHOULD | As S11 | As S11 |
| K7 | SHOULD | The gate document contradicts the reviewer's own rules | It says that it replaces rule 4 and the prompt's verify sentence |
| K8 | SHOULD | Builders run the wide suites twice | Item 1 of "The full verify": they are proven by the full verify and the gate |
| K9 | SHOULD | The same tests twice in one gate | Removed only where another command of the same gate runs them: isolation files beside K1 (T20DS01, T20DS04b, T20DS04c, T20DS05), `test:contract` where `pnpm test` runs the same folder (`tools/contract-pending.json` is empty) |
| K10 | SHOULD | As S13 | As S13 |
| K11 | SHOULD | T20DS07's gate runs tests that do not read its documents | The three that read `docs/HUMAN_TODO.md` are added. The five others stay, because no other command of that gate runs them |
| K12 | SHOULD | T20DS05 and T20DS07 read too much | They read only named report lines, by `grep`; large files by heading |
| K13 | SHOULD | No path for the 70 % rule | Rules below |

## Warnings of `ab.mjs validate`

- T20DS04b (17), T20DS04c (13) and T20DS05 (13) have more than 9 "Done when" items: each item is a named case or a residual to
  write down, not a piece of work. Both T20DS04 steps are one stage each and already the result of splits.
- The last step is not kind `accept`: the documents write up the readings of the acceptance, as in T20A, T20C and T20E.
- Milestone M1 has no `integrate` step: T20DS04b and T20DS04c are where table, access, creation and limits meet, tested through
  the API in `links.test.ts` and K1; T20DS05 attacks the whole.

## Rules for the track session

Builders and reviewers do not read this file.

1. **Start.** Merge T20C's main first. On that base run `pnpm kpi:k5`, `pnpm kpi:k6` and `pnpm kpi:k7`, each alone, and commit
   `autobuild/kpi.json` **directly before** the plan commit: `t20d-checks.mjs` compares with the parent of the commit
   `autobuild: plan for erp-final-T20D …`.
2. **No build on fable** (K2). `max_attempts` 2 closes the ladder. Besides:
   - never run `ab.mjs retry`: it puts the build on the top model. After `STATUS: BLOCKED` or a spent step use `replan` with the step on
     `opus` at `high`, or `block`;
   - the agent that rewrites a brief ("Rescue", "Milestone refresh" in `autobuild/ORCHESTRATOR.md`) runs on `opus` at `high`, not on "the
     strongest model";
   - a third review try goes to the top model. For T20DS07, whose review is `opus`, do not start it: stop and report it. For the
     other steps the review is on fable anyway.
3. **Fable usage near 70 %** (K13; `autobuild/COORDINATION.md` section 13). The action always names the planned model, and after a
   pass the next step is issued at once, so:
   1. run `ab.mjs pause` while the current review runs, then gate it;
   2. with no step in progress, set the next step's `"review": { "model": "opus", "effort": "high" }` in `autobuild/plan.json` and add its line to
      `autobuild/FABLE_OWED.md`;
   3. run `replan`, then `resume`.
   Write `autobuild/FABLE_OWED.md` only between steps: during a step the check `files` fails on it.
4. A replanned step keeps its id plus one letter (`T20DS03aa`): `t20d-checks.mjs` then knows its paths.

## After the review (track session)

The base's own `pnpm verify` took 2,802 s on this container (2,368 files, 96,849 tests, all green, commit 96e388662), over
the 2,400 s planned for it in T20DS06. No limit was raised: the gate of T20DS06 runs typecheck, lint, check and the test
phase in GitHub's three shards, one after another. The unsharded run is part of the closing (`autobuild/CHAIN.md`, step 6 c).
