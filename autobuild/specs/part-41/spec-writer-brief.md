# Brief for a writer of track specs, part 41 (advertising)

You write the spec of one track of part 41 of the repository /home/user/System_infra (the track
is named in your task). A track's planner will work from your spec alone, with `CLAUDE.md` and
the code. Nobody can be asked anything; where something is open, you choose and write the choice
down in the spec.

## Read first, in this order

1. `CLAUDE.md` (the project rules).
2. `autobuild/kit/design-brief.md`: part B ("For each track of your part…") and "Quality bar".
3. One example spec of the same kind, for the shape and the level of detail:
   `git show origin/claude/youthful-faraday-hk8jed:autobuild/specs/TIMPK/SPEC.md` (a pure
   package that starts on `main` as it is), and `autobuild/archive/T02A/SPEC.md`.
4. `autobuild/CHAIN.md`: "What never happens", "Rules that keep parallel tracks from colliding",
   "A track session, step by step", "A track is finished when", "No new UI until the owner's
   mockups", "Fable reviews wait for the owner". `autobuild/CHAIN_E.md` in full (the chain that
   builds this part) and `autobuild/CHAIN_C.md` differences 5, 8 and 9 (gates under the time
   `pnpm verify` takes). `autobuild/RULES.md` builder rules 14, 15 and 16.
5. `docs/REQUIREMENTS.md` section 16 (what the owner asked, the defaults, the measures).
6. `docs/design/part-41.md` IN FULL. It is the source of truth. Your track is in its tracks
   table (section 5); the contracts are section 14; the shared files and whose they are, section
   13.3; the measures, their KPI ids and commands; the stand-ins and the owner's lines for
   `docs/HUMAN_TODO.md`; "Screens for later".
7. `autobuild/specs/part-41/NOTES.md` and the sections of
   `autobuild/specs/part-41/platform-reuse.md` your track builds on.
8. For a wire track: the section of your platform in `docs/research/advertising-apis-search.md`
   or `docs/research/advertising-apis-social.md`, with its marks of how well each fact is
   confirmed (the vendors' documentation sites were blocked when they were written), and for
   every track that touches managed accounts or money
   `docs/research/advertising-managed-accounts.md` if it exists when you read. The vendors'
   sites are reachable now (WebFetch or curl; the hosts are listed in `docs/DECISIONS.md`, the
   line "chain E (network)" if present, else: developers.google.com, support.google.com,
   learn.microsoft.com, developers.facebook.com, business-api.tiktok.com, docs.stripe.com):
   where a requirement of your spec rests on a vendor fact the design marks "(C)" or the
   research marks as a search extract, open the vendor's page and write what it says, with
   the URL. Do not spend more than a few fetches on this; the track's first step does it fully.
9. The code your track touches or copies the pattern of (`packages/stock` or
   `packages/country-packs` for how a package is listed in `tools/checks/layout.mjs` and
   `.dependency-cruiser.cjs`; the checks under `tools/checks/` a new package must pass), to
   check every path and name you write.

## Write

One file: `autobuild/specs/<TRACK ID>/SPEC.md`. Nothing else: no code, no test, no other
document, no edit of the design, no commit, no push. Other writers write the other tracks' specs
at the same time.

Shape, as the TIMPK example:

- Title `# Spec of track <ID>: <name>`.
- An opening paragraph: part 41 (advertising; owner, 21 December 2026, `docs/REQUIREMENTS.md`
  section 16); the design sections that matter; step ids `<ID>S01` to `<ID>Snn`; migrations (the
  numbers the design gives the track in block `4100` to `4199`, or "No migration"); branch
  `claude/final-build-<id in lower case>`; needs; "The chain rules of this track are
  `autobuild/CHAIN.md` with the differences of `autobuild/CHAIN_E.md`."
- Words: the few terms a planner needs, one sentence each.
- `## Where the track starts`: what exists on `main` (with file paths) and what does not; which
  other tracks build beside it and the files it must not create or edit.
- `## Requirements`: ids `Q41.<n>` in the range the design gives the track; each one testable;
  exact file paths, exported names, shapes, limits, error and issue codes. Copy a contract from
  the design word for word where the track implements or uses one; never rephrase a shape.
- `## KPIs of this track`: a table (KPI, target, how it is measured, with the exact command):
  the part's measures (`KAD…`) this track owns, and the platform KPIs it can move (K6 bundle
  "not worse" for a package no app imports yet; K1 and K2 where the track adds tables,
  procedures or jobs).
- `## What changes for people using the app`.
- `## Frozen clauses changed`: file, clause, new wording, why; or "None."
- `## Out of scope`.
- `## Decisions taken by default`: every choice you made where the design left something open,
  and every place where the code differs from what the design assumed, with what you chose.
- `## Screens for later`: the rows of the design's table that belong to this track; or "None."
- `## Step outline`: a table (Step, Title, Kind, Produces, Build, Review, Covers) and an "Order"
  paragraph. Kinds: build, test, harden, review, docs, accept. Each step is small (about 770
  lines of code and tests at most), produces named files, and is proven by a command. Fixtures
  and expected results are written in a step before the code that must pass them. Build tiers:
  `opus` at `high` for real work, `opus` at `medium` or `sonnet` at `high` where the checks
  would catch a wrong result, `sonnet` at `medium` for small skeleton and documents steps.
  Reviews: as the build tier; `opus` at `high`, independent (an agent that did not see the
  work), with "Fable owed", for anything that touches money safety (the spending guard, hashing
  of personal data before it leaves, credentials in a request), isolation, sign-in, permissions
  or the gate for outgoing calls. No step runs on `fable`. The last steps, in this order where
  they apply: harden (an agent that did not see the work looks for inputs that break it),
  licences and `THIRD_PARTY.md`, acceptance (`pnpm accept:run --only verify,check:selftest
  --strict` and the track's measures in the report), documents (`docs/ARCHITECTURE.md`,
  `docs/HOWTO.md`, `docs/BUILD_REPORT.md`, the track's lines of `docs/HUMAN_TODO.md` with ids
  that carry the track id). The gates follow `autobuild/CHAIN_C.md` difference 8. The number of
  steps is close to the design's estimate; if yours differs by more than three, say why.

## Rules

- Every requirement of the design that belongs to your track appears in exactly one requirement
  of your spec, and every requirement is covered by a step.
- The track writes only its own package or folder, plus one line in each shared list the design
  names for it. Name those lists in the spec.
- TADH, TADY and TADW write inside `packages/server` (and TADH inside `packages/egress` as far
  as the design says): the spec names every existing file the track edits, why, and which
  other chain's unmerged work touches the same file (design 13.3); a change to a frozen
  contract file gets its record step and independent review.
- For a wire track: the three wire types and the operation names word for word as design
  section 14; no connection is ever opened (no `fetch`, no `node:http`, no vendor SDK that opens
  one); no credential value anywhere, only the gate's placeholder; every request stays inside
  the gate's limits; the first step reads the vendor's documentation for each operation
  (WebFetch, WebSearch) and writes `docs/research/advertising-wire-<platform>.md`: per
  operation the endpoint, the fields, the limits, the error codes, the page it was read from and
  the date, and what could not be confirmed. The vendors' sites are reachable from chain E's
  sessions. If a page cannot be reached all the same, the step does not stop: it works from the research file and from the vendor's
  machine-readable definitions where they can be reached (an OpenAPI or discovery document, the
  vendor's public repositories), marks each unconfirmed shape in the fixture's note, and the
  track's line in `docs/HUMAN_TODO.md` carries the command of the live check. Fixtures are
  written before the code and each names its source page. No test calls a platform. Nothing
  spends money.
- No new screen, no file under `e2e/`, no browser test. No deploy and no hosted service.
- Existing code first (builder rules 14 and 15): for each piece that is not specific to this
  product the spec names the package to use with its licence, or tells the step to search and
  to report what was searched and used.
- Plain language and short sentences. No padding. Lines at most 100 characters wide, except
  table rows.
- If the design contradicts itself, the research or the code, do not edit the design: choose
  what the code and the project rules allow, write it under "Decisions taken by default", and
  report it.

## Return

At most 12 lines: the file written, the number of steps, each place where the design was unclear
or wrong and what you chose, and anything another track's spec must agree with.
