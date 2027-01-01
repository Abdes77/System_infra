# TPREP1S17 · Independent review of the track

## Outcome

An agent that built nothing of this track has attacked it as a whole, and every finding is repaired with a test that failed before.

## Read

- `autobuild/steps/TPREP1-common.md`; `autobuild/SPEC.md` "Independent review", "Rules that hold for every step"; `docs/design/part-50.md` 4, 6.2, 7, 13
- the diff of the track without documents: `git diff $(node autobuild/steps/tprep1-checks.mjs base) HEAD --stat -- packages apps tools e2e`, then file by file, server first. The reports of the builders **only after** your own list of attacks is written

## Owns

- the files of this track (repairs only), tests beside them, `packages/server/test/checklists/attacks.test.ts` (new)
- lines at the end of `docs/DECISIONS.md` under `## Final build, track TPREP1`: each finding, how serious, what changed; what is accepted and why

## Do not change

- What the track does for its users; frozen contracts beyond clauses 1.8 and 6.8 of `docs/contracts/records.md`; tests to make them pass.

## Interfaces

- Attack at least: another company's ids in every procedure, job and event; a record one may not read, by checklist id, photo id, output id, history, `hiddenSubjects`, error texts, counts, the assistant's grounds and card; a filler who lost read; a holder's `mayFill` without read; a file of someone else, of the assistant, of a record, taken by a photo or by a record's save at the same moment; every change after the lock, by the procedures and by plain SQL as `erp_client` and as `erp_admin`, `version` raised by hand included; the mark of `erase.ts` left on by a failed transaction or a pooled connection; two at once in every pair of changing procedures; a repeated command with other content; a checklist erased and brought back by a restore, a second restore, an undo of a restore, a job that was already queued; a person's address in any row, log or audit entry; a report made for one person fetched by another, one made before a right was lost, one asked for without `export`, one whose maker finishes after the erasure, a record's title on any of them; a template key of another module; 300 items, 300 photos, 256 kB, deep or hostile documents; a script in a label, a note and a file name, on the screen and in the PDF.
- Read the locks: write the order in which each procedure and job takes them and hold it against the common page; any circle is a finding.
- A finding outside this track's files goes to the report as `Finding for the keeper:`, not into the code.

## Done when

- the report lists every attack with its outcome (`held`, or the finding's number) and the test or statement that shows it; at least the attacks above; a line of every reviewer that says `NEVER_REACTS` was judged
- each finding is repaired with a test that fails without the repair, or accepted in `docs/DECISIONS.md` with its reason; none that is serious is accepted
- `pnpm test packages/server/test/checklists packages/server/test/files packages/server/test/privacy packages/server/test/jobs packages/server-admin/test/restore packages/db/test/checklists-tables.test.ts packages/server/test/isolation/procedures.test.ts packages/server/test/isolation/jobs.test.ts packages/permissions/test/matrix/part-50.test.ts` passes
- `node tools/kpi/preparation.mjs --only KPREP1 --gate` exits 0 after the last repair
- `node tools/checks/frozen.mjs`, `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; the report has `Verify: exit 0`

## Out of scope

- New features, taste, the acceptance.

## For the reviewer of this step

The builder of this step is the independent review of the track. You do not read the track's diff again: you judge **this step's own diff** (the repairs, their tests, the findings accepted in `docs/DECISIONS.md`) and whether the table of attacks is complete and its proofs are what they say.

**Owed on Fable**: the independent look at the whole track. Your line says that it covers the commits of TPREP1S04, S05, S07, S09 and S10 as well (`git log --oneline --grep '^TPREP1S'`), so that the later session on Fable reads the track once.

## Corrections after the second merge of main (76bcacd23a)

Read in the code on 31 December 2026. Where a line here differs from what stands above, this section wins.

- Add to the attacks: the portal. A customer, and somebody with a public link, opens a page with `?checklist=<id>`: nothing is drawn, no request leaves, no code of a member is loaded; no `checklists.*` procedure answers a portal session or an `x-portal-link`.
- A repair that touches a panel, the block or the settings page keeps `node tools/checks/blocks-first.mjs` at exit 0. Add it to Done when.
