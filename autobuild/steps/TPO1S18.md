# TPO1S18 · Attack cases against the finished track

## Outcome

The attack cases of design section 9 that belong to this track hold when they are played against the finished whole, not only against each piece.

## Read

- docs/design/part-58.md section 9, cases 1 to 4, 16a, 18, 18b; autobuild/SPEC.md, "Independent review" (the five questions)
- packages/server/test/isolation/advertising-transport.test.ts (form, `fingerprints`), packages/server/test/isolation/oauth.test.ts; packages/server/test/posts/support.ts
- the reports of this track before this step: open points and what reviewers asked to look at again

## Owns

- packages/server/test/isolation/posts-channels.test.ts; packages/server-admin/test/posts/attack.test.ts

## Do not change

- Product code. A hole is reported (`STATUS: BLOCKED`, with the test that shows it), unless it is a repair of a few lines in this track's own files; then the report shows it line by line.

## The cases

1. Every procedure and every job payload with B's channel, connection and target id; B's box copied into A's row: `NOT_FOUND` or `wrong_account`, both companies unchanged, nothing at the gate.
2. `add` with an account the sign-in does not list; two people of two companies who may both post for one page: each has its own channel and its own token.
3. A wire that asks for another account or host, with every way of naming it that TPO9's wires know; two companies with connections of the same Meta app; an app secret of the wrong connector.
4. The callback for the three connectors: finished by another member, another company, on another host, twice at once; `customize` taken away between start and finish: tokens may be stored, but `found` and `add` refuse and no channel turns active.
5. 16a, the platform's half: from the first signal nothing more leaves for A's channel, and `onChannelDown` was called in that same change; B connects the same page meanwhile.
6. Races of the token: 10 calls of advertising and 10 of posting at once on one reused connection whose token ends in 2 minutes and whose vendor rotates: one `/token`, all answered. A person signs in while a renewal is on its
   way, in both orders, with success and refusal: the new token stays, no failure is marked, the channel is not turned. A connection is disabled during a renewal: nothing leaves.
7. Advertising beside posting: a seal of the vendor holds both; `post_switches` off for `facebook` holds posting only; a flood of posts leaves the reserve to a `safety` call.
8. 18 and 18b, the platform's half, with a kind the test registers: the feature taken away at hour 1, the company closed, the sweep standing still for a day.
9. Read-only policy with `readonly_features: []`: a caller that passes the features from before the policy sends and renews; one that passes the policy's does not; a feature staff took is missing in both.

## Verify on this machine

- First `pg_ctlcluster 16 main start`. The gate does not run `pnpm verify` (20 to 35 minutes on 4 CPUs, over its limit of 1,000 s; `autobuild/CHAIN_C.md`, difference 8).
  You run it once, in full, when your work is complete, with the machine to itself, as a background command with a timeout of 3,600,000 ms:
  `mkdir -p .tmp; pnpm verify > .tmp/verify-TPO1S18.log 2>&1; echo "exit $?" >> .tmp/verify-TPO1S18.log`. Wait with foreground commands of under ten minutes until the last line
  starts with `exit`. Only when it is `exit 0`, write the line `Verify: exit 0`, alone on its line, into `autobuild/reports/TPO1S18.md`.
- While you work, independent slow suites may run side by side when they share neither the database nor what they measure; the full run is alone. A test or script of
  yours should end in about a minute where it stays reliable.
- A failing test this step can have caused is repaired in the code. One it cannot touch, and that passes alone, is named in the report and the full run repeated. Known:
  `packages/server/test/limits/import-start.test.ts` on a fresh `erp_test` (run `pnpm test tools/seed/platform.test.ts` once before). No limit is raised, no test loosened,
  skipped, dropped or retried. Leave no process running.
- Every step may add lines to `docs/DECISIONS.md`, at the end, under `## Final build, track TPO1`: `- TPO1S18: <choice and why>`.

## For the reviewer

- You have not seen the work. Read the diff against this brief. Did the step test the code or its own stand-ins? For each case break the product code in one line and see the test fail; list the lines you broke. Then put them back.
- If you changed something, run this step's commands and the tests of the packages you touched, and write one line into `autobuild/reports/TPO1S18.review.md`: `Verify: exit 0` after a full
  run, else `Verify: not run, <the commands you ran>`. A full `pnpm verify` only when you changed `packages/egress`, `packages/db` or `packages/config`, or when the builder's log is missing and its report leaves doubt.
- List every changed frozen file by its full path, with your verdict.

## Done when

- each case has its test, named by its number
- `pnpm kpi:k1 --gate` and `pnpm kpi:k2 --gate` pass; on 4 CPUs they may miss their time: a complete direct run to the end counts, both readings are in the report, no limit is raised
- every open point of the earlier reports is a test, or is listed with the step that owns it

## Out of scope

- The search for leaks (TPO1S18b): it writes other files and can be written side by side, but the two do not run their database suites at the same time.
