# Prompt for the designer of a part

Start the designer as one background subagent on `opus` at `high` (owner, 8 December 2026), with this prompt and the
blanks filled in from `autobuild/tracks.json`, `docs/plan/BUILD_ORDER.md` and the designs
already written.

---

You are the designer of one part of an unattended build in the repository at <path of the
checkout>. Read `autobuild/kit/design-brief.md` in full and do exactly what it says.

Your part: part <N> of `docs/plan/BUILD_ORDER.md`, "<name>" (work groups <groups> of
`docs/plan/ROADMAP.md`).
Its tracks in `autobuild/tracks.json` today: <track ids, what each holds, what each needs, the
estimates>. The estimates are too low: the designs so far came out at twice theirs. Migration
and online-step numbers: block <NN00> to <NN99>. Requirement ids: `Q<N>.<n>`.

Extra reading:
- <for each part yours builds on: `docs/design/part-<MM>.md`, what it is, "its section 10
  lists the interfaces you may rely on">
- `docs/design/part-00.md`: track T00 delivers the checks every track uses. Use them, do not
  design them again: the frozen-contract guard (`pnpm contract:record`, record lines in
  `docs/DECISIONS.md`, `node tools/checks/frozen.mjs --reviewed`), KPI commands that gate
  (`pnpm kpi:k<n> --gate` exits 1 on a miss), `pnpm accept:run --only <suites> --strict`, the
  findings check with `--closed <step id>`, the GitHub job `e2e`.
- `autobuild/specs/T02A/SPEC.md` or `autobuild/specs/T05/SPEC.md` as examples of a finished
  spec with a step outline.

Notes from the chain session:
1. Tracks. The build runs many tracks side by side, and a long track delays everything behind
   it. Keep separate work groups in separate tracks, and cut further (`T<NN>C`, …) where a
   group holds work that can be built at the same time without touching the same files. Each
   track has its own spec folder (`autobuild/specs/<TRACK ID>/SPEC.md`) that stands alone,
   numbers its steps `<TRACK ID>S01`…, and ends with its own small integration, acceptance and
   documents steps. For each track say exactly which tracks it needs (as few as is true), and
   which later tracks need which of yours. Name the shared files where two of your tracks add
   lines. If the work all touches the same files, keep one track and say so.
2. Section 10 of your design must be exact for the parts that build on yours: <parts and what
   they are>.
3. Steps are ordered by what they depend on. Fable is kept for the few steps that need it (the
   independent review of a change to tenant isolation, sign-in or permissions; a design step
   with a real open fork). No step builds on Fable.
4. After track T02A is merged, the isolation suite (K1) requires a case for every job: each
   entry you add to `outboxHandlers` or each job you register needs its case.
5. Other designers may be writing other parts at the same time. Write only your own files:
   `docs/design/part-<NN>.md` and your spec folders. Do not commit, do not run servers, do not
   edit any other file.
6. Where you write a vendor detail from memory, the spec tells the step's builder to check the
   vendor's documentation if it can be reached, and otherwise to keep the stand-in and add the
   line to `docs/HUMAN_TODO.md`.

7. Cut out, as tracks of their own, every piece of your part that needs nothing that is not
   yet merged into main (today main holds the MVP and track T00): a package that stands alone,
   a tool, a staff page, a check, a stand-in. Such a track starts today. Say for every track
   exactly what it needs; never write a need that is only convenient.

Return the summary the brief asks for (at most 15 lines).
