# TPO11S02a: review

**The full `pnpm verify` is red, twice, in tests outside the track. `verified TPO11S02a` therefore fails.** Section "Full verify" has both runs. The code in `src` needed no change; the review changed two test files, which is why a new full run was needed. No frozen contract file and no protected path was changed.

## Found and changed

1. **Low to medium. `test/pure.test.ts` let chance and a clock into `src/notice.ts`.** The file may import `@noble/hashes/utils.js`, which also exports `randomBytes` and `asyncLoop` (it reads the clock). Section 1 of `TPO11-COMMON.md` forbids both. Both names are now refused; planted faults added.
2. **Low. More that section 1 forbids passed:** `import.meta`, `console`, `localStorage`, `sessionStorage`, `indexedDB`, and in `src/time.ts` the parts of a `Date` in the zone of the machine (`getHours`, `getTimezoneOffset` and the like). Now refused, with planted faults for `import.meta`, `console`, `localStorage`, `getHours` and `getTimezoneOffset`.
3. **Low. The rules for test files had ways round:** a time limit at the end of `describe` or a hook, `{ timeout }`, `{ 'timeout': 9000 }`, `it['skip']`, `{ 'skip': true }`, `const { skip } = it`. Now refused, seven planted faults, and one more case of what stays allowed.
4. **Low. Two limits had no test:** the 25 digits of an organisation's number and of a comment's id could be made 19 unseen, and a longer id would have been read as null. A test for each in `test/read.test.ts`.

Changed files: `packages/posts-wire-linkedin/test/pure.test.ts`, `packages/posts-wire-linkedin/test/read.test.ts`.

## Faults planted, one at a time, each file restored

First round: 31 changes in `src/{read,request,ids,json,time,constants}.ts`, 29 noticed; the two others are point 4. After the repair the same 31 and 8 more: all 39 noticed.

| File | Changed | Failed |
| --- | --- | --- |
| `src/read.ts` | empty `links`; full page; `start` plus entries; `rel`; own members; U+0000; 0 | `pageOf`, `at`, `textOf`, `wholeOf` |
| `src/request.ts` | `{{` before decoding; three dots; `&` in a query; account not checked; `rest` alone; version header below `v2`; both limits; half a character in a name; account lost in `batchGet`, `post`, `del`; a list in a path | the case of that name in `request.test.ts` |
| `src/ids.ts` | blank; short form; `activity` as a post; 19 digits (two places); an id that is no text | `commentOf`, `isPostUrn`, `an organisation` |
| `src/json.ts`, `src/time.ts`, `src/constants.ts` | negative numbers; UTF-8 not fatal; 0; last instant; version | `readJson`, `linkedInInstant`, `what is written` |
| `src/index.ts`, `packages/linkedin-restli/src/index.ts` | `Math.random()`; one function less | `pure.test.ts`, `restli.test.ts` |
| `test/pure.test.ts` | six of the new rules taken out | its own planted faults |

`node:fs` and a file of `ads-wire-linkedin` imported in `src/index.ts`: `node tools/checks/imports.mjs` refused both.

## Checked without a finding

- **Advertising's wire:** only the entry `./restli` in `package.json` is new; the diff of `src` and `test` is empty and its suite passes.
- **A value in an address without encoding:** `value` encodes, `request.ts` looks at each part again, and no other file of `src` may write `written`.
- The interfaces of the brief; the headers and address forms against "Common to every request" and every "Method and path" line of `docs/research/posting-linkedin.md`; `.dependency-cruiser.cjs`, `layout.mjs`, the lock file, the three lines of `docs/DECISIONS.md`. The builder's deviations are reasonable.
- No outside code was copied; `THIRD_PARTY.md` needs no row. `json.ts` and `time.ts` repeat lines of other packages, as the brief wants.

Not closed: `pure.test.ts` does not see state kept in a closure, a `static` member, or `new Array()` and `{ n: 0 }` at the top of a module. The exemplar has the same gap; no file of `src` does it now.

## Commands, after the last change

- `pnpm install --frozen-lockfile`, `pnpm test packages/ads-wire-linkedin`, `node tools/checks/layout.mjs`: exit 0
- `node autobuild/steps/tpo11-checks.mjs step TPO11S02a`: `tpo11 step TPO11S02a: ok` (the package has 347 passing tests)
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each `verify: ok`
- `node autobuild/steps/tpo11-checks.mjs verified TPO11S02a`: **exit 1**, because of the runs below

## Full verify

Both runs ended with exit 1 at `pnpm test`; typecheck, lint and check were ok in both, and all four test files of this package passed.

| Run, log | Result | Red tests | The file alone afterwards |
| --- | --- | --- | --- |
| 1, `.tmp/tpo11-verify-review-first.log` | 5 failed, 100,615 passed, 4,863 s | `packages/server/test/inbox/ai/kpi.test.ts` (KINB9: 8,184 ms, target 8,000) | red, in each of 4 runs |
| | | `packages/server-admin/test/export-delete/export-delete.test.ts` ("archives the record table …", over 5 s) | red, in each of 3 runs |
| | | `packages/server-admin/test/lifecycle/export-pieces.test.ts` ("writes the same file when slices die …", over 5 s) | green |
| | | `packages/server/test/adapters/tax-provider-stripe-decimals.test.ts` (one over 5 s, one "Property failed after 2 tests") | green |
| 2, `.tmp/tpo11-verify-review.log` | 4 failed, 100,616 passed, 4,466 s | `kpi.test.ts` (KINB9: "expected [] to have a length of 10") | red, same message |
| | | `export-delete.test.ts`, the same test, over 5 s | red |
| | | `packages/server/test/permissions/harden-t12d.test.ts` ("cannot strip or raise anybody …", over 5 s) | red, 5,152 ms |
| | | `packages/server/test/isolation/inbox.test.ts` (TINB2 attack 12, over 5 s) | green |

- None of these files imports anything of this step, and the review changed only two test files of `packages/posts-wire-linkedin`. All of these tests passed in the builder's run on this machine.
- Most are the 5 s limit: in the builder's run "archives the record table …" took 3,664 ms, "cannot strip or raise …" 2,788 ms. That points to a slower machine, but the cause is not proven. The test database is not the reason: it had 39 MB.
- KINB9 also failed on a count, not only on its time. That was not looked into; it belongs to the owner of the inbox.
- Needed: a full run with the log `.tmp/tpo11-verify-review.log` that ends with 0, on a machine where these files pass alone. No limit was raised, nothing was skipped.

Read: the brief, `TPO11-COMMON.md`, the builder's report, every file of the two packages, `packages/ads-wire-linkedin/src/{restli,request}.ts`, `packages/posts/src/{wire,time}.ts`, `packages/ads-signals/test/source-tokens.ts`, `tools/checks/no-crm-code.mjs`, the exemplar at `c0ec6800d` (compared) with its review, and the parts of the research page named above. No page of LinkedIn was opened: this step adds no fact.

## Added by the session that runs the build, 25 December 2026, not by the reviewer

The reviewer ended before a green run. The session went on, alone on the machine: runs 3 (stopped, red) and 4 (cut by a restart, red) and run 5 (one red of 100,692: `harden-t12d.test.ts`). Then the repairs named in `docs/DECISIONS.md` ("TPO11S02a (review)") were held: test files of the keeper's repairs 2, and chain F's repairs 15, each reviewed by others. Run 6, on commit "TPO11S02a: hold chain F's reviewed repairs 15", log `.tmp/tpo11-verify-review.log`: 100,634 passed, 0 failed, 3,245 s.

Verify: exit 0
