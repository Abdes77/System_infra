# TADL2S01 · [free] Cases first

- **[free]** It needs no other track: JSON, a reader and a test. The names of the seven new operations are texts here.
- Requirements, in full: `node autobuild/steps/tadl2-checks.mjs req Q41.1587 Q41.1588 Q41.1589 Q41.1591 Q41.1592
  Q41.1593 Q41.1594 Q41.1596 Q41.1597 Q41.1509 Q41.1599`

## Outcome

What the LinkedIn binding must send, in which order, and what it must never send is written down as data, worked out by
hand from the spec, before any of the code exists. Every later step runs its part of it.

## Read

- autobuild/steps/TADL2-contract.md (all of it: gate, rules, folders, reviews)
- autobuild/SPEC.md with `req` (the ids above), and "The door's entries" below Q41.1586
- packages/ads-wire-linkedin/src/wire.ts (inputs of the operations), src/create.ts, src/changes.ts, src/bids.ts
- packages/ads-wire-linkedin/test/fixtures/context.json and test/operations.ts
- docs/HUMAN_TODO.md, the lines `41-TADL-1` to `TADF-2` (form of a line)

## Owns

- packages/server/test/advertising/platforms/linkedin/cases/*.json,
  packages/server/test/advertising/platforms/linkedin/cases.ts,
  packages/server/test/advertising/platforms/linkedin/cases.test.ts
- `packages/server/package.json` (one dependency line), `.dependency-cruiser.cjs` (one line), `pnpm-lock.yaml` (by `pnpm
  install`)
- docs/HUMAN_TODO.md: one line, `TADL2-4`

## Do not change

- `packages/ads-wire-linkedin/**` (TADL2S02 may be at work there), everything of contract section 3
- what contract section 3 lists; under autobuild/ only your report and FINDINGS.md

This step may run beside TADL2S02 and TADL2S03: they own different files and do not depend on each other. Shared are
only lines added at the end of docs/DECISIONS.md. The full `pnpm verify` runs of the two go one after the other.

## Interfaces and what is settled

- **The two dependency lines of A1 come here, not in TADL2S04** (settled here, so that S04 and S06a do not both write
  them): in `packages/server/package.json` under `dependencies` `"@erp/ads-wire-linkedin": "workspace:*"`; in
  `.dependency-cruiser.cjs`, in the list `'packages/server'`, `T('ads-wire-linkedin'),` at its end. Then `pnpm install`,
  first of all; `pnpm install --frozen-lockfile` passes.
- Files, each `{ "about": string, "cases": Case[] }`; `Case = { id, step, from, title, given, expect }`. `id`
  `<file>-<n>`; `from` the requirement; `step` the full id of the **first** step of `autobuild/plan.json` that can run
  it: `TADL2S06a` pure tables, `TADL2S07` half-done start, `S08` empty group and refused cuts, `S09` door, `S10` creates
  and pictures, `S11` starting, changing, stopping, `S12` accounts and Pages, `S14` pace, errors, kills, `S15` results
  and leads, `S16` live check, `S17` attacks nothing earlier can run.
  - `order.json`: every row of the table of Q41.1587, with `expect.steps: [{ key, operation, after, raises, objectIds
    }]` in order (`objectIds` as roles: `group`, `ad_group`, `page`, `image`, `form`, `rule`) and `expect.end`:
    `applied`, or `{ failed: <code> }`. All eight refusal codes have a case. Pictures of Q41.1594: a kill between start
    and put, five restarts, the unequal id, `waiting` for 10 minutes, `failed`, a known picture, 262,145 and 6,291,456
    bytes and one more, the redirect.
  - `start.json`: the first table of Q41.1589 as **every** pair of a word of the group (`DRAFT`, `PAUSED`, `ACTIVE`,
    `ARCHIVED`, `CANCELED`, `PENDING_DELETION`, `REMOVED`, `NEW_WORD`, gone) with a word of the LinkedIn campaign (the
    same, `COMPLETED` too); points 1 to 3 of Q41.1588 (none, a second one as draft, paused and active, one not ours,
    another budget, unreadable budget, another end day, an end day that is over, more pages); each line of the exception
    broken alone, and the same step at each other platform.
  - `killed.json`: the second table of Q41.1589, and "Cases, each after `open_group`" of Q41.1588.
  - `end-days.json`: Q41.1591 (every word, with and without `paused_by`, start unreadable, one object removed or added
    between two runs) and Q41.1593. `bids.json`: every row of Q41.1592 with the bid sent, and combinations no row has.
  - `errors.json`: each error class and what follows; the two codes of `plan_limit`; the six operations whose
    `permission` says nothing about the account, and ten polls with a 401; the two codes of Q41.1590, 4; an ad in
    review; 426.
  - `attacks.json`: Q41.1509 for **each** of the 23 operations and the seven extras (the account swapped in input, built
    request and answer; an object, Page, picture, form, rule, lead of tenant B, both under one manager and under one
    sign-in; an answer that lists B's objects among ours); every attack of "The door's entries"; a person's draft given
    to `deleteDraft`.
- `cases.ts` exports `type Case`, `casesFor(step): Case[]`, `casesOf(file): Case[]` (both throw when nothing is found)
  and `EXTRAS`, the seven names of Q41.1586 as a constant list. It imports nothing but `node:fs`.
- **Settled here, where the first table of Q41.1589 can be read in two ways:** "not `ACTIVE`" of a group means `DRAFT`
  or `PAUSED`. Every other word of a group, and a group that is gone, is `changed_outside`, also beside `COMPLETED`.
- `docs/HUMAN_TODO.md`, after `TADF-2`: `- **TADL2-4** (**owner, early**) …` with the text of the spec ("Lines this
  track adds"), what it is for in one sentence, and "Usual time: 20 minutes, then a day until the cost shows."
- Amounts and instants are worked out by hand; a case says how (`given.why`) where it is not plain.

## Done when

- `cases.test.ts` proves: ids unique and well formed; every member filled; `step` is a later step of the plan by the
  pattern `TADL2S\d\d[a-z]?`; every operation named is one of `wire.operations`, `manager.<name>` or `EXTRAS`; every
  action kind of Q41.1587, every pair of words, every bid row and every operation in `attacks.json` is there; `raises:
  true` stands only on the last step of a change
- TADL2S06a, S07, S08, S09, S10, S11, S12 and S14 each have at least one case (their gates ask for it)
- `pnpm test packages/server/test/advertising/platforms/linkedin` passes
- `TADL2-4` stands in docs/HUMAN_TODO.md
- the report lists per file how many cases there are and what was left out (`Left out:`)
- the gate's `scope`, `report` (`Rule 14:`, `Provides:`, `Left out:`) and the three `--only` phases pass; last, builder
  only, the full `pnpm verify` ends with exit 0 and the report has its line `Verify: exit 0 in <s> s`

## Out of scope

- Any product code; the speaker (S04).

## Review

By an agent that did not see the work, Opus, high. Write twelve ways to spend or to reach another tenant before you read
the files; add what is missing. Work out the start table from the spec yourself and compare all pairs.
