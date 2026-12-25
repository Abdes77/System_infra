# TEVL2: what every step shares

Read this file whole beside your brief. Where they differ, your brief wins.

## 1. The gate and the full verify

The gate does not run `pnpm verify` (over 1,000 s on these 4-CPU containers with every test
passing; `autobuild/CHAIN_C.md` difference 8). It runs your step's checks, then
`node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, and wants the line
`Verify: exit 0 in <n> s` in your report. (TEVL2S08: the builder's and the reviewer's full runs are the measure too; last TEVL2S08 line of `docs/DECISIONS.md`.)

While you work, run the narrowest test. **You run the full `pnpm verify` once, to its end**, when the
work and the rest of the report are done. Run nothing beside it. With `ID` your step id:

1. Start it detached:
   `pg_ctlcluster 16 main start; ID=TEVL2S01; mkdir -p .tmp && rm -f .tmp/tevl2-verify-$ID.log && setsid nohup bash -c 's=$(date +%s); pnpm verify > .tmp/tevl2-verify-'$ID'.log 2>&1; c=$?; echo "exit $c in $(( $(date +%s) - s )) s" >> .tmp/tevl2-verify-'$ID'.log' >/dev/null 2>&1 &`
2. Repeat this (each call ends within 9 minutes) until it prints `exit <code> in <n> s`:
   `ID=TEVL2S01; for i in $(seq 1 17); do tail -n 1 .tmp/tevl2-verify-$ID.log | grep -qE '^exit [0-9]+ in [0-9]+ s$' && break; sleep 30; done; tail -n 1 .tmp/tevl2-verify-$ID.log`
3. `exit 0`: add the line `Verify: exit 0 in <n> s` (the same `<n>`) to the report as its last
   change. It is written only after such a run. A red test of this track, or one your change broke:
   repair the code, run again. Only tests outside the track red: run each alone; passing alone means
   load: write a `FINDINGS:` line and run the full verify again. No green run after four, or an
   outside test that fails alone too: `STATUS: BLOCKED` with each red test and the runs.

No limit is raised, no test or check removed, loosened, skipped or retried, no timeout added
(`docs/HOWTO.md`, "Keep pnpm verify under its limit").

## 2. Slow commands side by side

Run independent slow commands in one call, each with its own log and exit code, where they share no
database or port and the machine (4 cores, 15 GB) can carry it. Every test and check still runs. Fits
together: `pnpm typecheck`, `pnpm lint` and `pnpm check`, for example
`mkdir -p .tmp; for p in typecheck lint check; do (pnpm $p > .tmp/$p.log 2>&1; echo "$p $?") & done; wait`.
Not together: two vitest runs (one test database), anything beside the full verify or
`pnpm test:e2e`, and two `node tools/verify.mjs --only …` (each empties `.tmp/verify/`).

`pg_ctlcluster 16 main start` before every database command. Stop every server you start; before you
finish, no vitest, verify or server of yours is running.

## 3. Rules of this track

- **Only the evaluation is built.** No product code changes: nothing under `packages/*/src` except
  `packages/ai-evals/src` (TEVL2S01), no migration, no feature key, no procedure. So no step of this
  track touches tenant isolation, sign-in or permissions. If you find you need such a change, stop
  and report it; do not make it.
- No change under `e2e/`, no new browser test, no new screen (`autobuild/RULES.md` rule 16).
- **Existing code first** (`autobuild/RULES.md` builder rules 14 and 15). The library is
  `@erp/ai-evals` (matrix, simulated customer, runner, checks, judge, reports, baseline): use it,
  write no second one. What the inbox already does is called, never copied: a second prompt,
  guard, opt-out matcher, qualification rule or model loop is a MUST for the reviewer. No own AI
  harness: model calls go through `inboxModelTurn` / `runModelSteps` and `askModel`. Nothing from n8n.
- **The port source** (builder rule 15) is the owner's own repository, read only, at
  `/home/user/abdes77/customer-support`, HEAD `5e75fe36b576617e6b0c1c77781239d5c18196c1` (check it with
  `git -C /home/user/abdes77/customer-support rev-parse HEAD`). If the folder is missing (a new container), make it again:
  `GIT_LFS_SKIP_SMUDGE=1 git clone --depth 1 --branch claude/autobuild https://github.com/Abdes77/customer-support /home/user/abdes77/customer-support`,
  and check HEAD is that commit. Nothing is ever written there and nothing in it is run. `SRC` in the
  briefs is `/home/user/abdes77/customer-support/packages`.
- **Port what main lacks, adapted to what main has**; write new code only where the source has
  nothing; where main already ported a piece, import it. A ported file (a test too) says in its header what it
  comes from (`Ported from the owner's repository (Abdes77/customer-support, branch
  claude/autobuild, <path> at <commit>; owner's own code)`) and what changed, and gets its
  `THIRD_PARTY.md` row in the same step (file; `https://github.com/Abdes77/customer-support branch
  claude/autobuild, <path>`; the commit; `owner's own code`; changes: see the rows of
  `packages/ai-evals`). A file with new and ported parts names both. `contact` of the source is `customer` here (`pnpm check:no-crm-code`).
- Fixtures hold invented people and businesses: phone numbers `555-01xx`, addresses
  under `example.com`, `example.net` or `example.org` (the source's names are of this kind).
- No model identifier in code or comments beyond what the adapter needs (`mock` ids of tests are
  fine; a real model's name is not).
- No key is ever printed or written. No live model call is made in this build.
- Files run by `tsx` (all but `*.test.ts` in the folder) import nothing from `vitest`.
  `pnpm typecheck` covers `src` only, so read the types you use; the tests must run them.
- `docs/DECISIONS.md` is very large: `tail -n 20` it and append at the very end, never open it whole.
  A reuse line reads `- <step id>: reuse existing <thing> instead of port: <why>`, on one line.

- One case or `beforeAll` that seeds the tenant or plays the whole set may carry a limit of its own,
  at most 60 s (as `packages/ai-evals/test/suite.test.ts` does). No other test gets one.

## 4. Reviewers

Every review runs on Opus at high, by an agent that did not see the work; form your findings from
the brief and the diff before you read the step's report. Reviewer rule 4 of `autobuild/RULES.md`
holds: run every command under "Done when", the full `pnpm verify` included (section 1, same file
names; write its `Verify:` line into your review report), and keep them passing. Run
independent ones side by side where they share no database, port or heavy load (section 2).
