# Prompt for the designer of a part

Start the designer as one background subagent on `opus` at `high` (owner, 8 December 2026), with this prompt and the
blanks filled in from the catalog (`autobuild/tracks.json`, `autobuild/tracks/part-<NN>.json`), `docs/plan/BUILD_ORDER.md` and the designs
already written.

---

You are the designer of one part of an unattended build in the repository at <path of the
checkout>. Read `autobuild/kit/design-brief.md` in full and do exactly what it says.

Your part: part <N> of `docs/plan/BUILD_ORDER.md`, "<name>" (work groups <groups> of
`docs/plan/ROADMAP.md`).
Its tracks in the catalog today: <track ids, what each holds, what each needs, the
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
- `autobuild/archive/T02A/SPEC.md` or `autobuild/archive/T05/SPEC.md` as examples of a finished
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
   with a real open fork). No step builds on Fable. Until the owner says otherwise (9 December 2026), every review step
   is planned on `opus` at `high` and listed for a later Fable pass.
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

8. Existing code (owner, 8 December 2026). Where a piece is not specific to this product,
   the spec names the npm package or the source to use if you know one, and says:
   Before writing a piece that is not specific to this product (a parser, a protocol client, a
   file format, a date or money routine, a connector to a public API, a UI widget), look for
   existing code that already does it: first an installed npm package, then a maintained package
   on the npm registry, then files on GitHub. Use it when its licence is MIT, Apache-2.0, BSD,
   ISC, Unlicense or PostgreSQL (MPL-2.0 for development tools only), it is maintained, and it
   fits the design. An installed package needs nothing more (`pnpm check:licences` covers it). A
   copied file gets a row in `THIRD_PARTY.md`: file, source URL, commit, licence, changes made;
   keep the source's copyright notice in the file. Never copy from n8n (its Sustainable Use
   License is not allowed), nor from the projects `docs/SPEC.md` section 4 names, nor from any
   AGPL, GPL, LGPL, SSPL, fair-code or business-source project; n8n's nodes may be read to learn
   which API calls a connector needs, never copied. Write in the step report what was searched
   and what was used.

9. Screens are built with their feature (owner, 23 December 2026): the design has a section
   "Screens" (route, who sees it, blocks and parts, procedures, every state, phone, keyboard,
   screen reader, texts, tests), in the design of `autobuild/designs/vanyre/` and by
   `docs/REQUIREMENTS.md` section 23; each screen is a step of the track that builds its feature.
   The shared shell is changed by track TUI01 only: list what the part needs from it.

10. Blocks first (owner, 25 December 2026, order 935 of the board; `docs/REQUIREMENTS.md` section
    4.2). The "Screens" section says for each screen what it is made of: the configured page, the
    existing blocks and their settings; a setting added to an existing block; or a new block,
    which is then general (named for what it does, never for the module, with settings, offered
    in the builder). The module's settings are settings of the registry, shown by the block that
    draws their form; its own data and operations are registered as views and operations
    (`docs/design/part-60.md`, section 10). A hand-coded page is listed with its reason. A design
    with a block that has no settings, or a settings page of its own, is sent back by its review.

Return the summary the brief asks for (at most 15 lines).
