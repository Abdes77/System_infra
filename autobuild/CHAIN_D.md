# Chain D

**From 22 December 2026, by the owner's order (`docs/DECISIONS.md`): `autobuild/COORDINATION.md`
is in force.** It wins over this file wherever the two disagree about what the chains share: who
builds a track, how a pull request reaches `main`, the owner's orders, when the owner is asked,
the bar for what is built. The chain session does what its section "Joining" says at its next
check-in, and what its section 8 says at every check-in after that.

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
  `git fetch origin`; first the four commands of section 8 of
  `autobuild/COORDINATION.md` (when this chain is not on the board yet: `git merge origin/main`
  and its section "Joining" before them); then
  read each running track (its branch head, `autobuild/state.json`, its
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
  `autobuild/coord.mjs` and rules `autobuild/COORDINATION.md` are in `main` since 22 December 2026,
  proposed and not switched on. When the owner tells chain D to join, the chain session claims chain
  D's tracks with the tool. The board is never edited by hand.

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
- 21 December 2026 (vendor terms): the API terms of ServiceTitan, Salesforce, Zoho, Pipedrive,
  Jobber, Airtable, Notion and monday.com reportedly limit use by a competing product or want a
  partner programme. Their connections are built and tested against fakes only, their feature keys
  stay off, no live check is run and no developer app is asked for until the owner has answered
  12.TIMP-1 of `docs/HUMAN_TODO.md`. After TIMPV1 the order is Google and Outlook contacts first,
  Salesforce and Zoho last; ServiceTitan is not started without the owner's written yes. Imports from
  files never depend on this.
- 21 December 2026 (reviews of designs): each design is read by an independent reviewer session
  before the tracks after the first are planned from it.
- 21 December 2026 (second documents pull request): finished designs, reviews and notes are collected
  on `claude/part-40-docs-2`, from which the second documents pull request is opened.
- 21 December 2026 (TIMPS1 ahead of its needs): TIMPS1 started before TIMPK and TIMPR are merged. It
  builds the steps that need neither package first and merges their heads when they are far enough.
- 21 December 2026 (two tracks wait for a verdict): TIMPCO (an import sets a record's owner: a change
  of the record store and of frozen clauses) and TIMPFB (fetching files) start only on the verdict of
  the independent review of their design.
- 21 December 2026 (one documents pull request): there is one, number 98. Its `verify` is red because
  `main` is red since pull request 71 (`packages/server/test/limits/import-start.test.ts`); the repair
  is chain B's pull request 103. When 103 is in `main`, the chain session merges `main` and
  `claude/part-40-docs-2` into pull request 98's branch and merges it when it is green. This replaces
  the line on a second documents pull request above. (22 December: 103 is merged; 98 is merged as it
  stands at 11a0808b, and what is pushed to `claude/part-40-docs-2` after that goes into a second
  documents pull request.)
- 21 December 2026 (TIMPCO and TIMPFB started): the review of their design says "start with changes" for
  both, and the changes are in the specs. TIMPCO's function hands over only a record the caller made
  and still owns, with the rights of `update`.
- 21 December 2026 (numbers of measurements): KIMP31 to KIMP36 are the documents', KIMP40 to KIMP43 the
  settings design's, KIMP50 to KIMP56 the changes design's (design section 11). The specs of tracks
  that were already being built keep their old numbers in the file, and the tracks use the new ones:
  TIMPCB's KIMP30 is KIMP40, TIMPU1's KIMP11 and KIMP12 are KIMP31 and KIMP32. (TIMPD1's spec was
  changed on 22 December: its KIMP30 and KIMP31 are KIMP50 and KIMP51.)
- 21 December 2026 (documents, after two reviews that disagreed): the core's word stands. The places of
  values are a column of `4002`, a reading by the model is a run of kind `extract`, and `ai.sends` is
  the master of `documents.sends`.
- 21 December 2026 (one turn of the AI a call): a hosted function ends after 30 s, so a model turn of
  the mapping has at most 20 s and the caller asks again for the tables that are left (TIMPA, Q40.64).
- 21 December 2026 (the reading process): TIMPU1 changes no security check; the reading process waits
  for the owner (question D12 of `docs/OPEN_QUESTIONS.md`). TIMPU1 builds everything else and keeps
  `packages/intake-docs/src/process/host.ts` and the two check lines as a last step that waits; until
  the answer, documents and pictures do not go live.
- 22 December 2026 (the review of the changes design): TIMPD does not need T09F. TIMPL1 starts only
  when TIMPK is in `main`. In a scheduled run a first match of a
  row with a record here always waits for a person.
- 22 December 2026 (TIMPDW lands after T09F): chain B started T09F at 01:04 UTC on 22 December (branch
  `claude/final-build-t09f`). Its steps S06 to S08 change the same two import files as TIMPDW, and its
  table of schedules holds a `connection_id` that TIMPDW's catalog test (Q40.603b) refuses until it is
  registered. So TIMPDW is built now, and its pull request is opened only when T09F is in `main`, after
  TIMPDW has merged `main`, kept T09F's code unchanged and registered T09F's use itself. TIMPD2 and
  TIMPD, which need TIMPDW, so come after T09F too, although they use nothing of it.

## Where chain D is

| Track | Name | Needs in `main` | Steps | State |
| --- | --- | --- | ---: | --- |
| TIMPK | Understanding tables (`@erp/intake`) | merged only | 11 | running since 21 December 2026, 22:18 UTC: `session_01Mqro95kbJptQ4J21buPhWv`, branch `claude/final-build-timpk`, from de325dfe |
| TIMPR | Reading files (`@erp/intake-files`) | merged only | 9 | running since 21 December 2026, 22:18 UTC: `session_01Mqro96LU1pncyS8EdtS1j8`, branch `claude/final-build-timpr`, from de325dfe |
| TIMPV1 | The source interface, its test kit, Pipedrive | merged only | 9 | running since 21 December 2026, 23:12 UTC: `session_01Mqro95myf4sutiVSZQ11ai`, branch `claude/final-build-timpv1` |
| TIMPU1 | Documents to text and tables (`@erp/intake-docs`) | merged only | 13 | running since 21 December 2026, 23:14 UTC: `session_01Mqro98HxWB2L7QsWZNLqQB`, branch `claude/final-build-timpu1` |
| TIMPP | Profiles of known exports | TIMPK, TIMPR | 10 | prepared |
| TIMPA | The AI's part in mapping | TIMPK | 9 | prepared |
| TIMPS1 | Intake core 1: projects, staging, the plan, the import mark | TIMPK, TIMPR (started before they are merged, see "Decisions") | 12 | running since 21 December 2026, 23:29 UTC: `session_01Mqro97y8AxoRG6GdPWfC89`, branch `claude/final-build-timps1` |
| TIMPS2 | Intake core 2: undo | TIMPS1 | 7 | prepared; design reviewed |
| TIMPS | Intake core 3: preview, load, report | TIMPS1; TIMPS2 before its step S11 | 13 | prepared; design reviewed |
| TIMPCB | From a wished set-up to draft operations | merged only | 6 | running since 21 December 2026, 23:27 UTC: `session_01Mqro96dedLaF48wnGLTUrT`, branch `claude/final-build-timpcb` |
| TIMPCO | Handing a record to another owner | merged only | 6 | running since 21 December 2026, 23:36 UTC: `session_01Mqro96pEcNuxqzDFYQ7V5z`, branch `claude/final-build-timpco` |
| TIMPC | Preferences: the set-up of a project | TIMPS1, TIMPCB | 9 | prepared; design reviewed |
| TIMPCP | People, owners, person fields | TIMPS, TIMPCO | 11 | prepared; design reviewed |
| TIMPCW | Workspace settings | TIMPC, T14E, TF14 | 5 | prepared; design reviewed |
| TIMPFB | Keeping a file | merged only | 8 | running since 21 December 2026, 23:36 UTC: `session_01Mqro98gRrivHsx61FBEdZR`, branch `claude/final-build-timpfb` |
| TIMPF | Files from an export bundle | TIMPS, TIMPFB | 11 | prepared; design reviewed |
| TIMPFV | Files of connected platforms | TIMPF, TIMPVW | 6 | prepared; design reviewed |
| TIMPVG | Google Sheets and Google Contacts | TIMPV1 | 6 | prepared |
| TIMPVM | Outlook contacts | TIMPV1 | 5 | prepared |
| TIMPVA | Airtable | TIMPV1 | 5 | prepared; key off until the terms are answered |
| TIMPVJ | Jobber | TIMPV1 | 5 | prepared; key off until the terms are answered |
| TIMPVN | Notion | TIMPV1 | 5 | prepared; key off until the terms are answered |
| TIMPVD | monday.com | TIMPV1 | 5 | prepared; key off until the terms are answered |
| TIMPVH | Hosts and clients that belong to a customer | TIMPV1, TINB2 | 8 | prepared |
| TIMPVW | Connected platforms in the import | TIMPV1, TIMPS1, TIMPP; TIMPS before its step S06 | 8 | prepared |
| TIMPVO | Sign-in for Pipedrive, Notion and monday.com | TIMPVH, TIMPVN, TIMPVD; the owner's answer on the terms | 6 | prepared |
| TIMPVS | Salesforce | TIMPVH, TIMPP; the owner's answer on the terms | 6 | prepared |
| TIMPVZ | Zoho CRM | TIMPVH, TIMPP; the owner's answer on the terms | 6 | prepared |
| TIMPVT | ServiceTitan | TIMPVH; a written yes | 5 | prepared; not started without the yes |
| TIMPU2 | Reading text with the AI (`intake.extract`) | TIMPU1, TIMPK | 9 | prepared; design reviewed |
| TIMPU3 | Reading pictures with the AI | TIMPU2, T13D, T13E, T13F | 7 | prepared; design reviewed |
| TIMPU | Documents on the server | TIMPU2, TIMPS1, T13F; TIMPS before its step S06 (picture pages: TIMPU3) | 10 | prepared; design reviewed |
| TIMPDW | The import writer keeps a version; who uses a connection | to build: merged only; its pull request: T09F | 5 | running since 22 December 2026, 02:24 UTC: `session_01Mqro97ViAArSpaZ2HRMQeo`, branch `claude/final-build-timpdw`, from 0f4c7f31 |
| TIMPD1 | Deciding matches and fields | merged only | 6 | running since 21 December 2026, 23:30 UTC: `session_01Mqro96aJiCZMpH8AwKCg1q`, branch `claude/final-build-timpd1` |
| TIMPD2 | Importing into a workspace that has records | TIMPDW, TIMPD1, TIMPS, TIMPK | 10 | prepared; design reviewed |
| TIMPD | Fetching changes, the cut-over | TIMPD2, TIMPVW, TIMPS2 | 13 | prepared; design reviewed |
| TIMPL1 | The shelf of learned profiles | TIMPK | 7 | prepared; design reviewed |
| TIMPL | Offering and using learned profiles | TIMPL1, TIMPS, TIMPP | 7 | prepared; design reviewed |

"Prepared" means that the spec is written. T06C, which TIMPS uses, is in `main` (25c73fd5). The order
of starting is in design section 5.

Designs and research (the first eight sessions started 21 December 2026, 23:00 UTC, from f9f71a50;
they have finished, as have all five designs' reviews below; every branch is merged on
`claude/part-40-docs-2`, and the sessions are archived):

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
| Review: intake core | session_01Mqro98rT7hQZBNKfR8voao | `claude/part-40-review-core`, finished, merged on `claude/part-40-docs-2` |
| Review: connected platforms | session_01Mqro95pyEpp3jAxXyg7qNE | `claude/part-40-review-sources`, finished, merged on `claude/part-40-docs-2`; section 1 of `docs/design/part-40-sources-review.md` is for TIMPV1 |
| Review: documents | session_01Mqro95GNfysQdnRYo6TogA | `claude/part-40-review-documents`, finished, merged on `claude/part-40-docs-2`; section 2 of `docs/design/part-40-documents-review.md` is for TIMPU1 |
| Design: preferences, people, files (TIMPC, TIMPF) | session_01Mqro962byh5E1xK3U8zpiB | `claude/part-40-design-settings`, finished, merged on `claude/part-40-docs-2` |
| Review: preferences, people, files | session_01Mqro97vo3DnUFnTJ4rb4UH | `claude/part-40-review-settings`, finished, merged on `claude/part-40-docs-2`; section 3 of `docs/design/part-40-settings-review.md` is for TIMPCB |
| Design: matching, changes, cut-over, learned profiles (TIMPD, TIMPL) | session_01Mqro95JpWe8NBsY4v51x1H | `claude/part-40-design-changes`, finished, merged on `claude/part-40-docs-2` |
| Review: matching, changes, cut-over, learned profiles | session_01Mqro97A4iXaF8bNQa1TQhx | `claude/part-40-review-changes`, finished, merged on `claude/part-40-docs-2`; section 3 of `docs/design/part-40-changes-review.md` is for TIMPD1 |

- 21 December 2026, 22:15 UTC: pull request 98 holds the design, this file and the specs
  (documents only). The local `pnpm verify` on its merge of `main` 94e5a6a5 ended with 50,164
  tests passed and 1 failed: `packages/server/test/isolation/print.test.ts`, T10A case 8, at
  its 5 s limit (5,010 ms), a test this work does not touch and that `autobuild/CHAIN_C.md`
  records as failing now and then; alone it passes (17 of 17). `pnpm check` exits 0 on the head.
- 22 December 2026, 00:19 UTC: chain B's pull request 103 is merged, so the import tests on `main` are
  repaired. The branch of pull request 98 holds `claude/part-40-docs-2` at 344daf1f and `main` d696835a.
- 21 December 2026, 23:45 UTC: most sessions stopped on the account's five-hour limit; they were asked to
  continue at 02:30 UTC on 22 December.
- `autobuild/COORDINATION.md` is in `main`, proposed and not switched on. It starts when the owner tells
  each chain to join; chain D has not been told.
