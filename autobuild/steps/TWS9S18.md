# TWS9S18 · The track on today's main

## Outcome

The merge of `main` (commit 4cc55fcb551cfec41f6e4ca790ce116c6efa80d9) is proven: everything passes on the merged tree, what the merge broke is repaired, and the acceptance step that follows measures the code that ships.

## Read

- docs/DECISIONS.md, its last section "Final build, track TWS9: merge of main" (find it with grep; not the rest of the file)
- `git show --remerge-diff --stat 4cc55fcb551cfec41f6e4ca790ce116c6efa80d9`, then the same without `--stat` for the files under packages and tools: what was resolved by hand
- tools/accept/suites.json and tools/accept/run.mjs lines 1 to 20; autobuild/CHAIN.md, "Rules that keep parallel tracks from colliding" and the lines about the timeouts of suites

## Owns

- repairs of what the merge broke, in the files where it shows, each with the test that showed it; docs/DECISIONS.md; what `accept:run` and `contract:record` write. Nothing else of another track

## What to do

1. The full `pnpm verify` first, before reading much: it says what is broken. Folders no one has tested since the merge: packages/server/test (sso, inbox, ai, workflows and others), packages/records, packages/blocks, packages/builder.
2. A failure: is it the merge's, or was it red on `main` too (`git worktree add` of origin/main in the scratch folder, own databases, removed at the end)? The merge's is repaired by its cause. One that is red on `main` is not repaired here: name it under `For the chain session:`.
3. The merge lowered eight timeouts in tools/accept/suites.json to make room for `kpi:payments` (280 s): `signin:takeover`, `signin:routes`, `signin:existing-sessions`, `signin:library-facts`, `workflow-permissions`, `logs:slow`, `egress:attacks`, `regions-messages`. Run each once more through `pnpm accept:run --only <id>`, one at a time, and `records:slow` too. Each must stay at least 1.5 times its longest known time; where it does not, take the room from another suite by the same rule. No limit above what `main` has, no cap changed.
4. `pnpm accept:run --only kpi:k1,kpi:k2,kpi:payments --strict` with nothing beside it: `main` brought new tables, procedures and jobs, and they and ours are all covered or it fails. **Order 327 of the board (corrected on 25 December):** K1 often misses its 240 s in the build containers, on `main` alone too, with no failed case (in this track: inside it in six runs, over it in others); K2 stayed inside its 100 s in this track (64.3 to 95.4 s) and missed it in others. The time is the keeper's repair, no limit is raised. A suite that misses only on time is run once directly to its end (`pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`), both readings are recorded, and the report says "missed on time, complete run passed", never "passed". The gate runs the direct commands.
5. Two tracks that never met: is a payment's table, job, route or procedure missing from anything `main` added since (moving a tenant's database, export and deletion, the public API and API keys, SSO, restore)? For each say in the report where it is listed, or why it need not be. An API key must not reach `payments.*` unless a decision of this track says so.

## Rules of this track

- The tenant comes from the host, the connected account or the job, never from an input. Tenant rows only through `getTenantDb(tenantId)`; writes only through `commitChange`. No key, token, page address or provider event in a log, an audit row, an outbox event or an answer. Every lock on a payment row is `for no key update`; no call to Stripe while a transaction is open.
- No test, check or limit is removed, loosened, skipped or raised. No call to a real provider, no browser test, no new feature.
- Migrations 4530 to 4533 may still be changed in place; then `node autobuild/steps/tws9-db.mjs`.
- Decisions: lines `- TWS9S18: ...` at the end of docs/DECISIONS.md. Remove no line of a shared document.

## Done when

- the full verify ended with exit 0 on the final code; K1, K2 and KWS20 pass inside their limits
- `node tools/checks/frozen.mjs --reviewed` and `node tools/checks/e2e-gate.mjs --reviewed` exit 0
- the gate's commands exit 0. The report has these lines, each at the very start of a line, in plain text without `#`, `-` or `**` before it: `Verify: exit 0`, `Tests changed:`, `Met for the first time:` (point 5), `For the chain session:`

## Commands

`pg_ctlcluster 16 main start`, `pnpm install`, `pnpm db:setup`, `node autobuild/steps/tws9-db.mjs`. Then the full verify in the background, with nothing edited meanwhile (15 to 30 minutes): `bash autobuild/steps/tws9-verify.sh TWS9S18`. The same command again waits on, until `VERIFY-END` shows; `--new` starts another run. After the last repair it runs once more to its end. With `VERIFY-END exit 0` the report gets the line `Verify: exit 0 in <n> s`. Before that, at the same time:

```sh
bash autobuild/steps/tws9-par.sh 'node tools/verify.mjs --only typecheck' 'node tools/verify.mjs --only lint' 'node tools/verify.mjs --only check'
```

## For the reviewer

You did not see the work, and the merge itself had no reviewer yet: **your review covers commit 4cc55fcb551cfec41f6e4ca790ce116c6efa80d9 as well as this step's diff**. Read `git show --remerge-diff 4cc55fcb551cfec41f6e4ca790ce116c6efa80d9` for packages and tools. Look at tenant isolation, sign-in, permissions, the route limiter, private paths and money first: is an entry of either side lost, doubled or in the wrong order? packages/server/src/routes/payments-pay.ts is the one product file that differs from both sides (a tenant whose database is being moved, and a lost database, answer 503): can the token now reach a log, a report or an answer; can a page at Stripe be left open twice? Then point 5 of the brief with your own eyes. You need not run the full verify.

## Out of scope

- `isActiveSiteAddress` (TWS1); moving files of TWS18; the acceptance runs of TWS9S10; documents (TWS9S10b).
