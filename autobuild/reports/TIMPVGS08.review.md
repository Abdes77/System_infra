# Review of TIMPVGS08

No wrong behaviour found in the source; its code is unchanged but for one comment. One known limit was described in a way that
would mislead the caller, and three rules could be taken out of the code with all tests green or were held by no test. Repaired below.
No frozen contract file was changed by the step or by this review. No path of the protected list was changed.

## Found and changed

1. **Medium, a trap for the job that will run the reads (TIMPVW).** The head of the file and the decisions line said: after a page in
   the middle that is `too_large`, Google may refuse the smaller size (`cursor_expired`), "and the caller starts the object again".
   Started again as usual, with `pace.pageSize`, it ends at the same page each time (tried twice: same page, 200 rows). It does
   finish when it starts with the `size` of the stopped read, which the runner gives back. Now said in the head of
   `packages/server/src/intake/sources/google_contacts.ts` and in a new line `- TIMPVGS08: (review)` of `docs/DECISIONS.md`.
   New test in `sizes`: "ends when the caller starts anew with the lowered size, not with the one of the pace".
   **Nothing enforces it: the caller does not exist yet. The brief of the job step should name it.**
2. **Low, test gap.** The cursor and the mark must keep the size of the first call. With the lowered size written there instead, all 71
   tests stayed green, since the fake refuses a smaller size and so never reached it. New test in `sizes`: "keeps the size of the first
   call in the cursor and the mark when a smaller one is taken".
3. **Low, test gap.** A mark on a page that is not the last (`next` and `sync` in one answer) could be given with all tests green. The same
   new test holds it.
4. **Low, test gap.** That the id of a deleted person's own entry goes before the number in `people/c<digits>` was not tested: one person
   added to "counts a deleted person once, ...".

With each of the rules of 2 to 4 broken, one test is now red (`1 failed | 72 passed`).

## Run by me

- `google-contacts.test.ts` and `registry.test.ts`, before my changes: `Tests 72 passed (72)`; after: `Tests 74 passed (74)`, 2 files.
- `.tmp/intake-sources/google_contacts.json` after: `rows` 1625, `missing` 0, `repeated` 0, `requests` 382, `badRequests` 0, `badBuilds` 0,
  `planted` 2, `found` 0. The one request more in the builder's figure (383) did not come up in the runs I looked at; not looked into.
- The type check of the test file (`tsc -p .tmp/google-ts-TIMPVGS08.json`): exit 0.
- The three phases on the final files: typecheck and lint two at once, exit 0; `verify: pnpm check ok in 83.5 s`.
- No full `pnpm verify` (gate note: the run of TIMPVGS09 covers it).

## Tried

- **22 changes to the source, one at a time, each against the whole test file**, all put back. 18 were red. Green were the two of
  points 2 and 3; "groups give a mark", which cannot happen (the connector gives no `sync` for groups); and one that by my mistake did not
  change the behaviour, done properly afterwards (point 4).
- A throwaway test, deleted, through the runner and the fake:
  - groups two at a time: three pages, five different ids, no mark, the page token with the same size;
  - `since` without a mark reads all 1,620; a mark of `null` is `cursor_expired`;
  - 401, 403, 404, 409, 412, 500 and 503 to a call with a sync token keep their codes;
  - a group with `|` in name and id, a number as type, 1e21 members, a time that is none; a group whose `metadata` is a list (`bad_answer`);
  - an empty `canonicalForm`, year 85, a main birthday with text only, a domain membership, an unknown group, `current` false, a note with spaces and line ends;
  - the same `next` again is `bad_answer`; `next` and `sync` together; a lowered first page of a read of changes (`cursor_expired`).

## Read

- The brief, the whole diff, `run.ts` (codes, judging, slice), `cells.ts`, `answer.ts`, the connector entry, and the fake but for some of its made-up data.
- `status` of a failed call: in `connectors/call.ts` it comes only from the vendor's answer, so a failed token refresh cannot become
  `cursor_expired` or an unnamed account.
- Longest token (16,384 signs, doubled at most by JSON) fits the 65,536 of a cursor and a mark. Ids over 500 characters are refused by the runner.
- The three deviations in the builder's report are reasonable. Nothing copied, so no row in `THIRD_PARTY.md` is needed.

## Left as it is

- A later page that is `200` with `{}` is taken as the end: Google leaves empty lists out, so it cannot be told from a real last page.
  Without a sync token such a read ends without a mark. The brief asks for `bad_answer` for an empty 204 and 304 only.
- A deleted person without sources whose resource name has no `c<digits>` is only counted (`deleted_without_id`), as the brief says.
- Nothing was checked against Google; that is Q40.252.
- `autobuild/state.json` was modified before I began and is the orchestrator's; I did not touch it. The empty file `/x` the builder reports was not touched.
