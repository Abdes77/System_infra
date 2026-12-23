# TINB4: what every step shares

Read this file whole beside your brief. Where they differ, your brief wins.

## 1. The gate and the full verify

The gate does not run `pnpm verify`: with every test passing it takes 1,000 to 1,900 s on these
4-CPU containers, against a gate limit of 1,000 s (`autobuild/COORDINATION.md` section 7,
`autobuild/CHAIN_C.md` difference 8). The gate runs instead:

1. your step's new test files (all must pass, none skipped or `todo`), then the time budget: they
   take at most 20 s together in the full verify you ran (`.tmp/tinb4-verify-<step id>.json`; when
   that file is gone, in the gate's own run);
2. the existing test files your change could break, and your brief's other checks;
3. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`;
4. a check that your report holds the line `Verify: exit 0 in <n> s`.

**You run the full `pnpm verify` once, to its end**, when the work and the rest of the report are
done. It contains typecheck, lint and check. Run nothing beside it (no test, build, server or second
run): tests fail under load. With `ID` your step id:

1. Start it detached (the command returns at once):
   `pg_ctlcluster 16 main start; ID=TINB4S01; mkdir -p .tmp && rm -f .tmp/tinb4-verify-$ID.* && setsid nohup bash -c 's=$(date +%s); pnpm verify > .tmp/tinb4-verify-'$ID'.log 2>&1; c=$?; [ $c -eq 0 ] && cp .tmp/verify/vitest.json .tmp/tinb4-verify-'$ID'.json; echo "exit $c in $(( $(date +%s) - s )) s" >> .tmp/tinb4-verify-'$ID'.log' >/dev/null 2>&1 &`
   The copy is needed: every later `node tools/verify.mjs`, also with `--only`, empties `.tmp/verify/`.
2. Repeat this (each call ends within 9 minutes, under the 10-minute tool limit) until it prints
   `exit <code> in <n> s`:
   `ID=TINB4S01; for i in $(seq 1 17); do tail -n 1 .tmp/tinb4-verify-$ID.log | grep -qE '^exit [0-9]+ in [0-9]+ s$' && break; sleep 30; done; tail -n 1 .tmp/tinb4-verify-$ID.log`
3. What it printed decides:
   - `exit 0`: add the line `Verify: exit 0 in <n> s` (the same `<n>`) to the report as its last
     change. It is written only after such a run, without exception.
   - A test of this track, or one your change broke, typecheck, lint or check is red: repair the code
     and run again. Never loosen a test.
   - Only tests outside the track are red: run each alone (`pnpm test <file>`). Passing alone means
     load: write a `FINDINGS:` line (section 2) and run the full verify again.
   - The run ended only on an overall time limit (a tool, the container, a `timeout` around it) with
     every test that ran passing: run it again. Report it as it happened ("stopped at the limit
     after <n> s, no test failed"), never as `exit 0`.
   - No green run after four, or an outside test that fails alone too: `STATUS: BLOCKED` with each
     red test, the runs, and its lone run.

No limit is raised, no test removed, loosened, skipped or retried, no timeout added
(`docs/HOWTO.md`, "Keep pnpm verify under its limit"). Before you finish, no vitest, verify or server
process you started still runs. Commands of your brief marked "background" are started the same way.

## 2. Ids that carry the track

- **`FINDINGS:` lines** of a report (a problem or flaky test outside the track, a timing near a
  limit): `F-TINB4-<step number>-<n>` first, as in `F-TINB4-S04-1: packages/…/x.test.ts, "<test>",
  red in 1 of 2 full runs, passes alone`. The orchestrator copies them into `autobuild/FINDINGS.md`;
  you do not write that file.
- **Security findings** (`docs/security/findings.json` and its lock; only TINB4S09 and TINB4S10 may
  add one): the check `tools/checks/findings.mjs` accepts only `F-` and digits, so a letter id is
  refused there. The track uses numbers of its own migration block, `F-3630` to `F-3639`, first
  `F-3630`; no other track can pick them. The finding's `title` starts with the readable id,
  `F-TINB4-1: …`. The first one adds a line to `docs/DECISIONS.md`: `- TINB4: finding ids F-3630 to
  F-3639 are this track's (its migration block), because findings.mjs accepts digits only.`
- **An item of `docs/HUMAN_TODO.md`**: `9.TINB4-<n> (from <step id>, track TINB4) **…**`. Only the
  item an open security finding cites has digits after the dot, because the check reads `item <n.n>`:
  `9.<the finding's number>`, as in `9.3630 (from TINB4S09, track TINB4) **…**`.
- KPI ids are `KINB10`, `KINB11` and `KINB14`; no new ones.

## 3. Rules that are on main since 22 December 2026 (or easily missed)

- SQL in product code never names `tenant.outbox` or `tenant.audit_log`: use `commitChange`,
  `enqueueJob` and, for a read, `OUTBOX_SOURCE` / `AUDIT_LOG_SOURCE` of `@erp/db` (check
  `log-tables`; tests may name them).
- An AI turn runs on the tenant's route: `routeOf(features)` of `packages/server/src/ai/route.ts`,
  passed as `route` (a tenant with `ai.route_eu` is served in the EU or not at all).
- TINB2 (WhatsApp, Messenger, Instagram, chat widget) is not on main; lead finding (part 39, pull
  request 50) and matching rows by a field (T09F, part 40) are not either: port or import nothing
  from them.
- `docs/DECISIONS.md` is very large: `tail -n 20` and append at the very end, never open it whole.
  Every reuse line has the form `- TINB4 (<date>), <step id>: reuse existing <thing> instead of port …`.
- The source `cs-src` in the scratchpad can be gone after a container change; then `git clone
  --depth 1 --branch claude/autobuild https://github.com/Abdes77/customer-support` into a scratch
  folder and check out `5e75fe36b576617e6b0c1c77781239d5c18196c1`, or read single files with `gh api`.

## 4. Reviewers

Run the step's new and existing test files, its other checks and the three `--only` phases. When you
changed product code or a test, also run the full verify as in section 1 (same file names) and write
its `Verify:` line into your review report; when you changed nothing but documents, not. For
"Rules for reviewers" 4 of `autobuild/RULES.md` ("keep the verify command passing") this is enough.

## TINB2 lands first: what it decided about typed keys (added 23 December 2026)

TINB2 (branch `claude/final-build-tinb2`, read at dd9ee3d8; `git show origin/claude/final-build-tinb2:<path>`)
is not on main yet and merges before this track. Its `docs/DECISIONS.md` lines 6032 to 6049 and its
`packages/server/src/inbox/lead-scope.ts` settle what a key typed by a website visitor may do. They
are security rules. Hold them here too; do not copy its code, and do not merge its branch.

1. **The join stays.** A new widget visitor joins the lead whose key they typed, for the members to
   see (design 13 L2, L6). A reviewer does not undo that.
2. **Nothing a visitor only typed acts without a member.** If the lead has an identity of a channel
   that proves its keys (any but `widget`), the messages of a widget visitor on it are not that
   person's. They do not reach the model with that person's messages, they give no facts, keys,
   score or status to the lead's record, and that person's messages are never used to answer the
   visitor. A lead whose only identities are one widget visitor is that visitor's.
   - S06: the extraction's input leaves out those widget conversations. This narrows "the lead's
     whole history" of QINB.67, with a line in `docs/DECISIONS.md`. Put the filter in one small
     function of its own, so that at the closing merge it becomes a call of `lead-scope.ts`. Test
     both directions with a `widget` identity seeded in the tables.
   - S07a, S07b: a message of such a visitor neither starts nor changes that lead's assessment, and
     no conversation key is recorded from it. One test case each where the step has the code.
   - S09: one attack case: a visitor types V's address and writes other details; V's record, facts,
     keys and score are unchanged, and nothing of V reaches the visitor.
3. **A merge a member confirms must be able to widen the AI's scope.** TINB2's scope follows equal
   proven keys only, so after such a merge the AI keeps the two sides apart. That is safe, but not
   what the member said. S04 therefore records durably, for each identity a confirmed merge moves,
   that a member confirmed it and which lead it came from (additive; the next free number is 3632).
   A widget visitor who sat on one side beside a proven person is not confirmed by that merge. The
   closing merge reads this record in `lead-scope.ts`.
4. **One list, at the closing merge.** `VERIFIED_KEY_KINDS` (S03) and TINB2's `UNPROVEN_KEY_CHANNELS`
   say nearly the same; one is then built from the other. TINB2 also lets a proven identity find its
   lead through proven keys only: that rule wins over this branch's `leadsOfKeys`.
   From the review of TINB4S03: keep TINB2's `channel_kind` in place of this branch's "removed
   channel" case, and its order for a visitor (a proven lead before a typed one).
