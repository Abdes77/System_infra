# TINB3S10 · Independent review of the track: the AI's reach, customer text as data, takeover order, limit, drafts

## Outcome

An agent that saw none of the work reads the track's diff against `main` and repairs what it finds,
so the track's changes to tenant isolation and permissions have their independent review
(`docs/REQUIREMENTS.md` section 12) before the merge. You are that agent: you start fresh, with
this brief only. This review would have run on Fable; under the owner's rule of 9 December 2026
(`autobuild/CHAIN.md`, "Fable reviews wait for the owner") it runs on Opus at high and a Fable pass
is owed.

Examine, in this order, each with the code named:

1. The tools' reach (`packages/server/src/inbox/ai/tools/definitions.ts`, the commit in
   `packages/server/src/inbox/ai/reply/commit.ts`): the three tools read nothing, act only on the
   turn's conversation (its id from the job's event, never from the model), and an id or key the
   model adds is dropped.
2. Customer text kept as data (`packages/server/src/inbox/ai/prompt/**`): no customer, lead or
   message value reaches the system text or an instruction position; everything is quoted and
   marked; the lead context holds only the turn's lead.
3. The order "check pause, then queue" in one transaction (`reply/commit.ts`, the `within` option
   of `packages/server/src/inbox/outbound.ts`, `packages/server/src/inbox/handoff/locks.ts`, the
   withhold in `packages/server/src/inbox/send/`): a member's pause and the AI's commit and send
   serialize on the thread row; a turn that lost writes nothing; no AI part leaves after a member's
   pause committed.
4. No model call inside a transaction (`reply/generate.ts`, `packages/server/src/inbox/ai/model.ts`):
   follow every caller of `inboxModelTurn`.
5. The daily limit (`packages/server/src/ai-limit.ts`, `inbox/ai/model.ts`): counted per turn with
   the same key as `ai.ask`, refused before the model, usage written on failure too, tenant A's
   count never B's.
6. Drafts' permissions (`packages/server/src/inbox/ai/drafts.ts`, the procedures in
   `packages/server/src/procedures/inbox.ts`): read and update checked with the caller's own store
   before any system-store write; an edited draft changes only its own record.
7. The job's isolation (`reply/job.ts`, `packages/server/test/isolation-jobs/inbox.ts`): reads and
   writes only the run's tenant; the system store only for the bound types.
8. The guard (`packages/server/src/inbox/ai/guard/guard.ts`): a failed guard never sends the model's
   text; `private_data` and `prompt_leak` hold; `guard_codes` hold codes only.
9. TINB3S09's repairs (`git log --oneline --grep '^TINB3S09'` and their diffs) and the `ai_state`
   rows of `packages/permissions/test/matrix/part-36-oracle.ts`: each repair correct and tested;
   the rows equal the conversation type's own rights under each role.
10. The open points (a) to (e) of TINB3S09's brief: no stand-in model text ever reaches a real
   customer; a missing or inactive tenant is refused before the model; the guard's message limit
   agrees with the prompt; a member without the write right cannot pause the AI; the job's failure
   clean-up touches only its own turn. Each is repaired with a test, or is an open finding with a
   reason.
11. A provider echo of one of our own sends that arrives before its provider id is stored is read
   as a human reply and pauses the lead (S07 review). Check that `signals.ts` is safe for the
   channels on main. For TINB2, which adds real channels, write a line under
   `For the chain session:` in your report: TINB2 must add the text match for unverified echoes.

Before your own reading, spot-check TINB3S09's attacks: for at least attack cases 1, 3, 4 and 6 of
`packages/server/test/isolation/inbox.test.ts` and two cases of
`packages/server/test/inbox/ai/injection.test.ts`, revert the guarding line in the code, see the
case fail, and restore it (say in the report which line each case guards). A case that still passes
is a finding: make it assert what its title says.

Each defect: repair it with a test that fails without the repair. A defect you rate medium or higher
that you cannot repair here goes to `docs/security/findings.json` (`"step": "open"` with a reason;
`docs/HOWTO.md` "Close a security finding"), with one `docs/HUMAN_TODO.md` item and
`node tools/checks/findings.mjs --report --write`. Each finding you repair is recorded with `"step":
"TINB3S10"` and `closedBy` naming the test file that contains its id, and
`docs/security/findings.lock.json` gets the same step. Problems outside this track go into your
report under `For the chain session:` (not repaired here, `autobuild/CHAIN.md` rule 7). Finally
append one row to the table of `autobuild/FABLE_OWED.md`, in its format: `| TINB3 | TINB3S10 |
independent whole-track review (AI reach, customer text as data, takeover order, limit, drafts) done
on Opus at high; Fable second look owed | autobuild/archive/TINB3/FABLE_OWED.md |`.

## Read

- `autobuild/SPEC.md` QINB.42 to QINB.53; `docs/design/part-36.md` D12 to D14 and section 6
- `git diff origin/main --stat`, then the files named above
- `docs/HOWTO.md` "Close a security finding"
- Do not read `autobuild/reports/**` before you have formed your own findings.

## Owns

- Repairs in `packages/server/src/inbox/**`, `packages/server/src/procedures/inbox.ts`,
  `packages/server/src/ai-limit.ts`, `packages/server/src/adapters/model.ts` (its `runModelSteps`
  only), and only as a new additive migration `3622_…` for the database, with tests under
  `packages/server/test/**`, `packages/db/test/**`
- `docs/security/findings.json`, `docs/security/findings.lock.json`, `docs/BUILD_REPORT.md` (only through `node tools/checks/findings.mjs --report --write`), `docs/HUMAN_TODO.md` (one item per open finding)

## Do not change

- Every frozen file; `tools/kpi/**`, `tools/checks/**`; the attack and injection cases of TINB3S09
  (add cases, never loosen one); applied migrations; `e2e/**`.

## Done when

- `pnpm verify` exits 0
- `node tools/checks/findings.mjs --closed TINB3S10`, `--schema` and `--report` exit 0
- `pnpm test packages/server/test/inbox/ai packages/server/test/isolation/inbox.test.ts packages/server/test/procedures/inbox-ai.test.ts` passes (without `INBOX_KPI`)
- `pnpm kpi:k1 --gate` passes (run it in the background)
- your report lists each of the nine points with what you checked and found, the spot-checks, and `For the chain session:`

## For the reviewer (a fresh agent; scope: this step's own diff)

Review only the repairs this step made (its diff since TINB3S09's commit): each is correct, has a
test that fails without it, weakens no earlier test, and every finding entry is honest. Do not read
`autobuild/reports/TINB3S10.md` before you have formed your own findings.

## Out of scope

- New features; style changes; the acceptance run (TINB3S11); no screen and no browser test (rule 16).
