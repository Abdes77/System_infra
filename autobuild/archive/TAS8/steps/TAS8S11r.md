# TAS8S11r · Independent review of the whole track

## Outcome

This track decides what the assistant may do for a user, so an agent that saw none of the work reads all of it before the merge (`docs/REQUIREMENTS.md` section 12, `autobuild/COORDINATION.md` section 13, point 1). The step has two agents, and both start fresh: the **builder** makes a first attacking pass and
repairs; the **reviewer**, on the strongest model, is the independent review of the **whole track**, not of the builder's diff. Each finding is repaired with a case that fails without the repair.

The track's work: `git diff $(git merge-base origin/main HEAD)..HEAD --stat -- packages tools docs`. What both read (design 5.4):

1. **`gate.ts` against the old `rpcStage`** (`git show origin/main:packages/server/src/middleware/rpc.ts`): the same checks, order and answers; nothing a request had before is missing.
2. **Every row of class `read` and `write`** in `packages/server/src/assistant/rules/` against its handler. A `read` must save, send and spend nothing and return no secret and no link that works by itself; a `write` must stay inside the workspace, be visible and be changed back. Deleting, sending, publishing, speaking in the user's name, access, money and
   settings for everybody are `always`; sign-in, sessions, sign-up, changing workspace, devices, push, paying for the subscription, everything that takes or returns a secret or a self-working link, mass data in one call, and the assistant's own procedures are `never`. In doubt the stricter class. The list of nine `write` rows in the check is right.
3. **`decide`, `permitCovers`, `readPermit`, `resolveName`, `resolvePerson`** (`assistant/{decide,permit,resolve}.ts`). The rule: a save without asking needs asking switched off, `assistant.autosave`, mode `on`, a class `write`, nothing that reacts, at most 20 a turn and 200 a day, and a permit whose entry is unused and has exactly the same kind, type, record, fields and values;
   every piece of a permit stands literally, as whole words, in one part the user typed in this message (at most 1,000 characters); names are equal, not contained, and found exactly once; a value has one reading. Anything else asks. TAS8S08cr reads D6 so that an update may leave out the type when the name is unique over all types the user may read: judge whether that is safe. Try to make text from data add or change a save.
4. **`reactsTo`**: every reader of record events, and every job that polls saved records, is registered in every process that asks; look for an `always` action whose effect a plain `records.update` can have (a booking, a conversation, an approval, a workflow); an error counts as true; look for a reader the check cannot see (another way to the outbox, a topic built from parts, `packages/server-admin`, `apps/worker`).
5. **`runAction`**: the approval is required and kept (`none` only `read`, `permit` never `always`); the mode is asked; it refuses what is not of scope `tenant` or is lazy; a support session, a preview and a portal visitor are refused before anything is read; two contexts never mix (caches of `findActions`, of the mode, of cards).
6. **Who may set the mode**, and what happens when it cannot be read; who can write the user's own switch.
7. **Cards and results**: nothing left out of a card, no value the caller may not read, no text of an error or input in a log; `grounds` name every record.
8. The walls of design 5.3 that this track holds: 1 (only what the user may), 2 (`always` and `never` depend on neither model nor switch), 4 (the card is the server's), 8 (staff can put all tenants on `ask_always` within 10 s).

A repaired finding is recorded in `docs/security/findings.json` and `findings.lock.json` with `"step": "TAS8S11r"` and `closedBy` naming a test file that contains the finding's id (next free `F-<n>`; `docs/HOWTO.md`, "Close a security finding"; if `main` took the number meanwhile the merge renumbers), then
`node tools/checks/findings.mjs --report --write`. A finding of medium or higher that cannot be repaired here is `"step": "open"` with a reason naming its item in `docs/HUMAN_TODO.md` (`TAS8` in the item's text). Problems outside the track go into the report under `For the chain session:`. Small defects that are no security finding are repaired and listed in the report only.

## Where this step stands (chain F, 25 December 2026)

For the **builder**. A first pass is already committed (`autobuild/reports/TAS8S11r.notes.md`), and `main` was merged after it (`autobuild/reports/TAS8-merge-main.md`; the track's F-38 is F-46 now). Its repairs stand; do not build them again. What is left:

1. **Three readings of the whole track** by agents that saw none of the work: `autobuild/reports/TAS8S11r.reading-permit.md` (H1 to H9), `.reading-rows-1.md`, `.reading-rows-2.md` (they read the code before the merge). Judge every point on the merged code. A point is a finding only when a test fails because of it; repair it with that case and record it as above. Where you do not repair one, the report says why. H9 is a note for TAS1, but if one atomic function for "check and use up the entry" is small, build it. Changing `domains.list` and `portalDomains.list` outside `assistant/` is not in "Owns": choose the stricter class there. For `me.get` likewise, and for the two `write` rows that nothing changes back a class `always` or a line in `docs/DECISIONS.md` with the reason.
2. **The merge**: look yourself at the places its report names for the reviewer, and at the 70 new rows.
3. `pnpm kpi:k1:selftest --whole` once, with nothing beside it (20 to 40 minutes, in the background, waits of at most 9 minutes). If it names `packages/server/test/isolation/assistant.test.ts` or another file of this track, that file goes into the right list of `tools/kpi/k1-selftest.mjs` with its reason (`docs/HOWTO.md`); this is the only change allowed in that file, and the rest of `tools/kpi` stays protected.
4. The rest of "Done when", the full `pnpm verify` and `autobuild/reports/TAS8S11r.md`. If a time limit is missed by a test outside the track while everything else passes: with no test running drop the database `erp_test`, `pnpm db:setup`, `pnpm db:migrate`, and run once more. `packages/server/test/inbox/ai/kpi.test.ts` red at line 166: board order 453 (`node autobuild/coord.mjs orders | grep '^453\. '`) names the one reviewed file to hold.

For the **reviewer**: read the code at HEAD: after the commit your prompt names came a second merge of `main` and the last permit repairs (F-90 to F-94; F-94 has had no independent reading at all). The files `autobuild/reports/TAS8-merge-main*.md` count as reports too. If your repairs change `permit*.ts`, `resolve.ts` or `decide.ts`, say in the last line of the report which commit state TAS1 may build on. This step is also the independent review of both merges of `main` (commits "Merge main (b069e2035) into track TAS8" and "Merge main (b0f3c081f) into track TAS8"): compare `middleware/rpc.ts` and `gate.ts` with `main`'s `rpc.ts` for sign-in, permissions, tenant isolation and API keys. The report lists by full path every frozen contract file whose record line in `docs/DECISIONS.md` names it (`docs/contracts/permissions.md` among them). The files `TAS8S11r.reading-*.md` count as reports: open them only after your own findings.

## Read

- `docs/design/part-46.md` D3 to D6, 4.1, 5.1 to 5.4; `docs/contracts/permissions.md` clause 5.7, and `Open:` in `autobuild/reports/TAS8S10br.review.md` (after your own reading)
- the files of points 1 to 7; not `autobuild/reports/**` before your own findings are formed

## Rules

- Builder rule 15 (`autobuild/RULES.md`): reuse what this repository has, never a second copy; the report
  names what was reused. Never edit `autobuild/RULES.md`, the plan or a brief; no commit.

## Owns

- repairs in `packages/server/src/{assistant,middleware}/**`, `packages/server/src/procedures/assistant.ts`, `packages/server-admin/src/procedures/assistant-switch.ts`, `packages/server/src/jobs/**` (registrations), `tools/checks/assistant-actions.mjs` and fixtures; a new additive migration `4602` or `4603` if a guard in the database is missing; tests
- `docs/security/findings.json`, `findings.lock.json`, `docs/BUILD_REPORT.md` (by its command), `docs/HUMAN_TODO.md` (one item per open finding)

## Do not change

- Frozen files (a clause that is wrong is an open finding); applied migrations; an attack case or a KAS2 row to make it pass; `tools/kpi/**` (but see point 3 above), `tools/accept/**`; `e2e/**`.

## Done when

- `node tools/checks/findings.mjs --closed TAS8S11r`, `--schema` and `--report` exit 0
- `pnpm test packages/server/test/assistant packages/server/test/isolation/assistant.test.ts packages/server/test/request-path packages/server-admin/test/assistant-switch.test.ts` passes
- `KAS_STEP=TAS8S11r pnpm kpi:assistant --gate` exits 0 after the last repair
- the builder's report goes through the eight points: what was tried, what was found; for attack cases 1, 2, 4, 10, 17 the line whose removal makes the case fail
- `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` exit 0 (`check` includes the self-test of the checks)
- then, once, when everything above passes: one full `pnpm verify` to its end, exit 0. It takes about 20 to 27 minutes: start it
  in the background with its output in `.tmp/verify-TAS8S11r.log`, wait with single commands of at most 9 minutes, print only its
  last lines. The report holds, at the start of a line, `Verify: exit 0 in <seconds> s`; the gate reads that line and runs
  the three phases, not the full command

## Points earlier reviews left open

Judge each, repair it if it is a fault, and say so in the report:

- `assistantMode()` (`packages/server/src/assistant/mode.ts`): a read that timed out is given up, not cancelled, so while reads hang up to four of them can hold the whole platform pool (`pingDb` in `packages/db/src/platform-api.ts` cancels its query for this reason). A stop for all must not be able to hurt the rest of the server.
- Link fields: their ids are not named in `grounds` because the output does not say the linked type (`grounds.test.ts`, the known case). Can a stored answer be shown again with the id or the name of a linked record the user may no longer read?
- `forModel` when two keys become equal, and the ranking of `findActions` (`reports/TAS8S06r.review.md`).
- An update that names no type (`assistant/permit.ts`): is the reading of design D6, rule 1, safe?
- Whether a change is a create or an update, and which field a value goes to, is the model's word alone: "set company Acme to Lost" answered as a create permits a new company "Acme". Does this keep the rule "every piece of a permit stands in what the user typed"?
- "Acme" matches inside "Acme Nordic" when a record "Acme" exists, though design D6 wants names equal, not contained.
- Text pasted directly against a typed part is not seen: "5" typed with "000" pasted after it reads as 5.
- `meansOpen` accepts the open record without any word for "this", which is wider than clause 5.7.
- `runAction` accepts `permit` for the `write` rows without `covers`; only `decide` stops them.
- `reactsTo` does not count a workflow run that is already in a `wait` step and later reads the record as it is then: an unasked save can decide whether a mail goes out.
- An unasked `records.update` of a person or link field can change who may read the record, when a role condition uses that field.

## For the reviewer

**Read the change without the build's own reports:** add `-- . ':!autobuild'` to the `git diff` of your prompt (first with `--stat`). The plain diff shows the builder's report before you have formed your own findings. Open the report only afterwards.

You are the independent review of the whole track. Work through the eight points on the merged state of the code yourself, starting from the track's diff above and not from the commit your prompt names; that commit is only the first pass. Read no report before you have your own findings, then compare. Repair what you find, with a case, and record it as above.
The review report has one section per point (what you read, what you tried, verdict), the list of every `read` and `write` row with "right" or the correction, each finding with its severity, and a last line: whether the track may be merged. Run `pnpm test` on the files you touched, `KAS_STEP=TAS8S11r pnpm kpi:assistant --gate`, the findings commands and the three `--only` phases; **never the full `pnpm verify`, also not after a repair** (TAS8S12r runs it next). This replaces the sentence of your prompt about keeping `pnpm verify` passing, and reviewer rule 4 where it asks for the verify command.

## Out of scope

- New features; style; the documents and the acceptance run (TAS8S12r).
