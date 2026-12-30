TUP1S04, unfinished: stopped on the coordinator's word (usage limit near). Not DONE; `autobuild/reports/TUP1S04.md` is not written.

Finished (new: `personal-gen.ts`, `personal-never-widens.test.ts`, `personal-follows.test.ts`; added to: `personal-support.ts`, all in `packages/config/test/`):
- Generator: every case goes through the real `resolveConfig` (10,000 cases; 5,000 pairs, both sides), so there is no second, smaller generator.
- Oracle: `readBase`, `mustShow`, `ownIn`, `neededIn` of personal-support.ts, a walk of its own; only `draw` there calls the judged code. `smallest` cuts a failing case down.
- Laws `never wider 1` to `6` and `follows 1` to `5`, with the counts asserted.

Found and repaired in `packages/config/src/personal/`: nothing. No rule failed on the unchanged code; `stay.ts` and the other sources equal HEAD (checksums compared), so there is no new fixed case. What went red on the way were mistakes of my oracle and counts that were too low.

Seeds: never wider 0x4701 (18177), follows 0x4709 (18185); a case is `hashOf('<seed>:<number>')`.
Counts of the last run: never wider: own field drawn 6,288, hidden group 3,889, emptied section 2,926, too many ids 170, too many bytes 15. follows: 3,205, 1,710, 1,060; a section emptied by a role, in an order 845.

Green: both proof files in one `pnpm test`, 41 s together. After it the tally of the three layer kinds in never-widens was changed (counted only when a layout is not empty); that version has run only with faults planted, never on clean code. `tsc -p packages/config` was clean before that change, biome after it.
Not run: both `cases` commands, the `pnpm test` of the four fixed files, typecheck, lint, check, `surface`, and the three other seeds for each file.

Planted, each alone, full runs: 46 faults, 43 went red (34 of them on the version before `wrongPlace`, `heavy` and the giant pages), among them all six of the brief. Green:
- `anchored` switched off (ops.ts: `placing.groups` in place of its result). Cause not looked into; `wrongPlace` was added for it and does not find it. An open gap.
- the mark of what is drawn as the last one not settled (ops.ts, `marked`): no law speaks of it; `stay 16` holds it.
- `entryOf` without `Object.hasOwn`: generated containers are never called `constructor`; `hostile 3` is the fixed case for it.
- Not reached: own field hidden is drawn, hide the last column, issue keeps the first, fields of a form own.

Next, in this order:
1. Take out the two lines `process.stderr.write(\`ZZ ..` (personal-never-widens.test.ts:463, personal-follows.test.ts:376), left from measuring; run both files.
2. Find why `anchored` off stays green (own fields in front of a section before the last, then a field of the app moved); make the generator reach it.
3. Three other seeds for each file, by an edit taken back; lower a count only where it is the generator's luck, never the brief's 1,000 / 1,000 / 500.
4. `- TUP1S04:` lines in docs/DECISIONS.md (none yet): a thing moved to another container is new there, so a hidden mark stays behind; a block the role left with an empty list fails its schema without the layer.
5. The commands under "Done when", then the report with `Rule 14:`, `Interfaces kept:`, `Seeds:`, `Oracle:`.
