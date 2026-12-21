# Chain D

Chain D builds part 40, "switching in" (`docs/design/part-40.md`): imports from the platforms a
customer uses today, from files and from documents. The owner ordered it in a conversation on
21 December 2026 ("I want you to start working on this at full speed"; pull requests may be opened
without asking "as long as it won't interfer with the other chain working"). It runs on the same
account as chain C and beside chains A, B and C.

Chain D's tracks are the `TIMP*` tracks of design section 5. Each runs in a session of its own on
the branch `claude/final-build-<track id in lower case>`, started from the commit its first
message names. Their specs are `autobuild/specs/TIMP*/SPEC.md`. They are not in
`autobuild/tracks.json` (that file is chain A's); the list is under "Where chain D is" below.

A chain D track session follows `autobuild/CHAIN.md`, "A track session, step by step", with
differences 2 and 4 to 9 of `autobuild/CHAIN_C.md` and the lines below. Where they disagree,
this file wins, then `autobuild/CHAIN_C.md`, then `autobuild/CHAIN.md`.

## Differences

1. **The chain session** is `session_01Mqro95Ett8VU4D2ZEMwCTN`. Wherever `autobuild/CHAIN_C.md`
   says "the chain session", read this one. Send nothing to chain C's session, to the
   `chain_session` of `autobuild/tracks.json`, or to any other session.
2. **Only your own branch and only part 40's ground.** Push to no other branch. Change no file
   another chain's unmerged work changes, beyond adding one line to a shared list (the layout
   check, the dependency rules, the catalog of `pnpm-workspace.yaml`, a feature-key or job
   list): design section 13.3 names those files and whose they are. A step that would need
   more than that stops and says so in its report; the chain session decides.
3. **Check-in.** As step 1 of `autobuild/CHAIN.md` says, with "and autobuild/CHAIN_D.md" added
   after "read autobuild/CHAIN.md" in its prompt.
4. **Use what exists** (the owner, 21 December 2026: "make sure you are not building anything
   that already exists in our codebase, that you are not building something that is open source
   code"). Builder rule 14 holds with this addition: the plan's first step names, for each thing
   the track needs, the code of this repository or the package it uses (design sections 13.1
   and 13.2), and a builder who finds a fitting piece later uses it and says so in its report.
5. **No screen** (builder rule 16): a screen a track would need goes to
   `autobuild/UI_DEFERRED.md`.
6. **Usage.** The account's 5-hour limit is shared with chain C's tracks. A track runs one
   builder or reviewer at a time unless its plan's steps are independent, and never more than
   two.

## The chain session

- **Nobody is asked** (the owner, 21 December 2026: "never wait for me and always make sure
  you are using as many sessions as you can"). Every decision gets one line under "Decisions".
  There is no limit on the number of sessions: every track, design and research task that can
  run is started at once.
- **Start.** A track starts when everything it needs is in `main` (design section 5), or, as
  chain C does, from the head of a pull request of chain D that only waits for GitHub's
  checks; each in a session of its own: model Opus, the session's default effort (chain C's decision of
  20 December 2026 holds: cost), tags `["autobuild", "final-build", "chain-d"]`.
- **Check-in.** A scheduled task fires into the chain session every hour, at minute 17
  (`trig_01CAPWsVxz7S9ezmAHGCC3Nn`). On a check-in:
  `git fetch origin`; read each running track (its branch head, `autobuild/state.json`, its
  session). A track with no commit for three hours, or idle with a failed last turn, gets one
  message asking it to continue; a dead one is replaced by a new session on the same branch
  with the takeover line of `autobuild/CHAIN.md`. Then "Ready" and "Start".
- **Ready.** The checks of `autobuild/CHAIN_C.md`, "Ready", then the pull request into `main`,
  titled `Final build, <track id>: <name>`.
- **Merge.** A pull request of chain D merges only when GitHub's `verify` and `e2e` are green
  on its head and its branch contains the current `main`, never while
  `origin/claude/final-build-b` holds an unexpired `MERGE_LOCK`, and never between two pull
  requests chain C has lined up (its "checked side by side" rule in `autobuild/CHAIN_C.md`): a
  merge in between would send its waiting pull requests round again. The chain session merges
  (the owner, 21 December 2026: "Merge when green", `docs/DECISIONS.md`); a track session
  never does.
- **The board.** `origin/claude/coord` lists part 40 (registered by chain A). Its tool
  `autobuild/coord.mjs` and rules `autobuild/COORDINATION.md` are not in `main` on 21 December
  2026. When they are, the chain session claims chain D's tracks with the tool. The board is
  never edited by hand.

## Decisions

- 21 December 2026: the readers of files are a track of their own (TIMPR, `@erp/intake-files`),
  not part of TIMPK: `@erp/intake` must run in a browser for the mapping screen, and the readers
  need Node and heavy packages. The two share three types (design 14.1) and start together.
- 21 December 2026: profiles of vendors' exports and the binding of concepts to record types
  live in `templates/crm/intake/` (design M15), because they name the CRM template's objects and
  `CLAUDE.md` keeps those out of `packages/`.
- 21 December 2026 (designs and research beside the build): the tracks after the first four had
  no detailed design and no spec, and nothing of them could be built before TIMPK and TIMPR
  are in `main`. So that no session stands still, three designers and five research sessions
  were started at 23:00 UTC, each on a branch of its own, writing new files only: the designs
  of the intake core (`docs/design/part-40-core.md`), of reading from connected platforms
  (`part-40-sources.md`) and of documents (`part-40-documents.md`) with their specs, and the
  notes on fifteen outside systems (`docs/design/part-40-vendors/`). Each designer was told to
  cut out, as a track that starts at once, every piece that needs nothing unmerged. Their
  branches are merged into the documents branch when they report. The designs of TIMPC,
  TIMPF, TIMPD and TIMPL follow the core's design, which they build on.
- 21 December 2026 (documents pull request): every push to pull request 98 starts its checks
  again (about 35 minutes), so documents are pushed to it in few, whole commits. It is merged
  when its head is green; what is written later goes into the next documents pull request.

## Where chain D is

| Track | Name | Needs | State |
| --- | --- | --- | --- |
| TIMPK | Understanding tables (`@erp/intake`) | merged only | running since 21 December 2026, 22:18 UTC: `session_01Mqro95kbJptQ4J21buPhWv`, branch `claude/final-build-timpk`, from de325dfe |
| TIMPR | Reading files (`@erp/intake-files`) | merged only | running since 21 December 2026, 22:18 UTC: `session_01Mqro96LU1pncyS8EdtS1j8`, branch `claude/final-build-timpr`, from de325dfe |
| TIMPP | Profiles of known exports | TIMPK, TIMPR | prepared |
| TIMPA | The AI's part in mapping | TIMPK | prepared |
| TIMPS | Intake core on the server | TIMPK, TIMPR, T06C (chain B, pull request 71) | being designed |
| TIMPC, TIMPF, TIMPV1 to TIMPV4, TIMPU, TIMPD, TIMPL | design section 5 | TIMPS and more | designed |

Designs and research (sessions started 21 December 2026, 23:00 UTC, from f9f71a50):

| What | Session | Branch |
| --- | --- | --- |
| Design: intake core (TIMPS) | session_01Mqro98GJnjyf5zGdDVEXMA | `claude/part-40-design-core` |
| Design: reading from connected platforms (TIMPV*) | session_01Mqro96nNzCyBKjbMifbqYC | `claude/part-40-design-sources` |
| Design: documents and pictures (TIMPU) | session_01Mqro95ugWVEts8aTscQwn7 | `claude/part-40-design-documents` |
| Notes: HubSpot, Pipedrive, GoHighLevel | session_01Mqro97zY1VoaBAT1N7J2XB | `claude/part-40-vendors-crm-a` |
| Notes: Salesforce, Zoho CRM | session_01Mqro96dwjvkE3oEwouqy4N | `claude/part-40-vendors-crm-b` |
| Notes: Jobber, ServiceTitan, Housecall Pro | session_01Mqro96UyUpCmF4cPR8g3ie | `claude/part-40-vendors-field` |
| Notes: monday.com, Airtable, Notion | session_01Mqro99a7tEuAxivVqPrSCT | `claude/part-40-vendors-work` |
| Notes: Google, Microsoft 365, iCloud contacts | session_01Mqro94w5KRQjDXtxLvok56 | `claude/part-40-vendors-suites` |

- 21 December 2026, 22:15 UTC: pull request 98 holds the design, this file and the specs
  (documents only). The local `pnpm verify` on its merge of `main` 94e5a6a5 ended with 50,164
  tests passed and 1 failed: `packages/server/test/isolation/print.test.ts`, T10A case 8, at
  its 5 s limit (5,010 ms), a test this work does not touch and that `autobuild/CHAIN_C.md`
  records as failing now and then; alone it passes (17 of 17). `pnpm check` exits 0 on the head.
