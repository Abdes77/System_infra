# TPO1S21 · The documents

## Outcome

The tracks that build on this one, and the owner, find in the documents what is there, how to extend it, and what has to be done by hand; the build report closes the track.

## Read

- autobuild/reports/TPO1S20.md in full; of the others the lines `For the live check:`, "Plan changes needed", deviations and open points
- the readings after: autobuild/kpi.json, the last rows of docs/KPI_LOG.md, docs/acceptance/suites.json. Copy; never write a number you did not read
- docs/ARCHITECTURE.md, "The door to the advertising platforms (track TADH)" (the form); docs/HOWTO.md, "Add a platform to the advertising door"; docs/BUILD_REPORT.md, its last section; docs/HUMAN_TODO.md items 12.TPO-1 to 12.TPO-9 and section 5

## Owns

- docs/ARCHITECTURE.md, docs/HOWTO.md, docs/BUILD_REPORT.md, docs/HUMAN_TODO.md, docs/DECISIONS.md, docs/RUNBOOK.md, autobuild/FABLE_OWED.md: added lines only

## Do not change

- Code, designs, contracts, older lines. No row in autobuild/UI_DEFERRED.md (order 79).

## What to write

1. **docs/ARCHITECTURE.md**, `## Channels for posts (track TPO1)`: `connectors/send/` and who may import it; the door of posting and the order of its checks; how a channel turns, and the lists `onConnectionDown`,
   `onChannelDown`, `channelAudience`, `onCommentsWanted`, `onAutomaticOff`; reuse, removing, revoking; switches; the ceiling and its lock; `withExpiry` and the sweep with its reason for 5 minutes; the pretended
   networks; migrations 5800 to 5807; `### What the tracks after this one must know`: per track (TPO2, TPO6, TPO7, TPO10 to TPO13, TPO15, TPO16) which list, file or function it fills.
2. **docs/HOWTO.md**: `## Add a network for posts` (connector, dialect, `networks.ts`, vendor key and rate, wire, price class, texts, pretended network), `## Keep data with a life span` (`withExpiry`,
   `registerExpiry`), `## Run posting on pretended networks`, and a short new section for each path of the advertising door that moved.
3. **docs/HUMAN_TODO.md**, new lines after the items 12.TPO: the variables per project by name (`POSTS_META_CONFIG_ID`, `OAUTH_LINKEDIN_SOCIAL_ID`, `OAUTH_LINKEDIN_SOCIAL_SECRET`, `OAUTH_GOOGLE_BUSINESS_ID`,
   `OAUTH_GOOGLE_BUSINESS_SECRET`; that `POSTS_FAKE` is never set on a host), the redirect address to register, staff's ceiling, and each line `For the live check:`.
4. **docs/RUNBOOK.md**: a channel lost for many companies at once; the switch; the ceiling reached; an entry the sweep cannot empty; what `ads_wrong_account` means for a posting key.
5. **docs/BUILD_REPORT.md**, `## Final build, track TPO1`: steps and results, readings before and after with their verdict, commands, what is not verified.
6. **docs/DECISIONS.md**: the spec's "Decisions taken by default" and each departure from spec or design no step wrote yet.
7. **autobuild/FABLE_OWED.md**: a line for each review of S01, S04b, S11 or S19 that ran on Opus instead, with its commits; none when none did.

A documents step runs no full `pnpm verify` and needs no `Verify:` line.

## For the reviewer

- You have not seen the work. Read the diff against this brief. Take five statements of the new sections and check them in the code. Is every command and path right? Compare each number with the file it comes from, and the report of TPO1S20 with the gate's results.
- If you changed something, run this step's commands and the tests of the packages you touched, and write one line into `autobuild/reports/TPO1S21.review.md`: `Verify: exit 0` after a full
  run, else `Verify: not run, <the commands you ran>`. A full `pnpm verify` only when you changed `packages/egress`, `packages/db` or `packages/config`, or when the builder's log is missing and its report leaves doubt.
- List every changed frozen file by its full path, with your verdict.

## Done when

- the sections named above are there, and only lines were added
- every variable of .env.example that the track added stands in docs/HUMAN_TODO.md
- the report has the line `For the chain session:` (copied from TPO1S20, with what changed since)
- no code changed

## Out of scope

- The archive of the run and the pull request (the track session).
