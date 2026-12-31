# Brief for the designer of one part

You are the designer of one part of an unattended build in this repository (a pnpm monorepo:
Node 22, TypeScript, PostgreSQL 16; the MVP of an ERP platform is built and merged). The rest
of the platform is built in parallel tracks (`autobuild/CHAIN.md`; the catalog is `autobuild/tracks.json` and `autobuild/tracks/part-<NN>.json`).
Your output is what the tracks of your part are planned and built from. Nobody can be asked
anything: decide every open design point yourself and write the decision down with its reason.

The prompt that sent you here names your part, its tracks, and any extra reading.

## Read first

In full unless a section is named:

1. `CLAUDE.md`.
2. `autobuild/CHAIN.md`: "What the owner decided", "What never happens", "Rules that keep
   parallel tracks from colliding", "A track is finished when".
3. `docs/REQUIREMENTS.md` (it wins over every other document).
4. `docs/plan/BUILD_ORDER.md`: the row of your part, "What interrupts people using the app",
   and the last section, on frozen contracts and migrations.
5. `docs/plan/ROADMAP.md`: the sections of your work groups, and the rules near its end.
6. Every decision record under `docs/plan/decisions/` that those sections cite.
7. The sections of `docs/plan/ARCHITECTURE.md` and `docs/plan/DATA_MODEL.md` about your groups.
8. `autobuild/audit/code-facts-and-contracts.md`: search it for your groups (what was
   true in the code on 7 December 2026, and which frozen clauses your groups change); check it
   against the code.
9. The parts of `docs/ARCHITECTURE.md` (the built platform), `docs/contracts/*.md` and
   `docs/HOWTO.md` that your design touches.
10. The code you will change. Read it before you write about it.
11. The designs under `docs/design/` of the parts yours depends on, if they exist. Other
    designers may be writing theirs at the same time; never edit another part's files.

## Write exactly these files

No code, no tests, no other document.

**A. `docs/design/part-<NN>.md`**, the design, in plain language and short sentences; a
technical term is explained where it first appears.

1. What this part delivers, in one paragraph, and what stays out.
2. Design decisions: each fork, the choice, the reason, the option rejected. Where a decision
   record already decides, cite it and do not decide again. Where today's code differs from
   what the record assumed, say how the design adapts.
3. Data: new tables, columns and indexes (every tenant table starts its primary key with
   `tenant_id` and is protected with `tenant_fn.protect`); the migration files with their
   numbers in your part's block (`CHAIN.md`, rule 1), additive only; the online steps for
   existing data (each can be stopped and resumed); what happens to existing tenants' data and
   configuration, with nothing lost.
4. Server and API: procedures (names, inputs, outputs), feature keys (new keys start off),
   jobs, events. Client: blocks, hooks, pages. Staff-only code stays in the four staff packages.
   Blocks first (`docs/REQUIREMENTS.md` section 4.2): for every screen say what it is made of,
   in this order: existing blocks with their settings on a configured page; one more setting on
   an existing block; a new general block with its settings; a hand-coded page with its reason.
   A module's settings are declared in the settings registry; its own data and operations reach
   the blocks as registered views and operations (`docs/design/part-60.md`, section 10).
5. Isolation, sign-in and permissions: what changes, the attack cases to add to the isolation
   suite (K1) and the permission matrix (K2), and what the independent reviewer must examine.
6. Frozen contract clauses changed: file, clause, the new wording, why.
7. What people using the app notice, and how it is kept small.
8. Stand-ins for accounts that do not exist, and the lines to add to `docs/HUMAN_TODO.md`.
9. Tests and measurements: the suites, the KPIs affected, the acceptance commands that prove
   the part.
10. Interfaces other parts rely on (stable names and shapes), and what you assumed about parts
    not built yet.
11. Corrections: anything in the roadmap, the build order or `autobuild/tracks.json` (the
    `needs` of your tracks, the split into tracks, the sizes) that your reading shows is wrong.

**B. For each track of your part, `autobuild/specs/<TRACK ID>/SPEC.md`**: the spec the track's
planner works from. It stands on its own. Shape: as `autobuild/archive/T00/SPEC.md`, with these
sections: "Where the track starts"; "Requirements" (ids `Q<part>.<n>`, each one testable);
"KPIs of this track" (a table: KPI, target, the command that measures it); "What changes for
people using the app"; "Frozen clauses changed"; "Out of scope"; "Decisions taken by default";
and "Step outline": the intended steps in order (title, kind, what it produces, suggested
model tier and effort, reviewed or not, the requirements it covers). Steps are small and each
is proven by a command. Steps are ordered by what they depend on. Fable is kept for the few
steps that need it (a design step with a real open fork; an independent review of a change
to isolation, sign-in or permissions). No step builds on Fable.

## Quality bar

A planner who reads only your files, `CLAUDE.md` and the code must be able to write step briefs
without deciding anything again. Be concrete: exact table and column names, exact procedure
names, exact file paths. Do not pad, and do not restate the roadmap.

## Return

A summary of at most 15 lines: the files written; the main decisions; corrections to the
`needs`, the split or the sizes of your tracks; anything you could not settle, and what you
chose.
