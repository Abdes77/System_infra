STATUS: DONE

# TIMPVDS02 · The connector `monday`, its feature key and labels

No request to `api.monday.com`, no account, no key. The connector is `packages/server/src/connectors/types/monday.ts`, its test `packages/server/test/intake/sources/monday-connector.test.ts` (122 tests).

Verify: exit 0 in 3853 s

That run began on 25 December 2026 at 02:06 UTC.

**Attempt 2.** The gate refused attempt 1 because the orchestrator had edited later briefs while this step was open, not because of the work. In this attempt I changed no code, test or document. The seven shared files still have the hashes of `.tmp/mo-verify-TIMPVDS02.sha`, and the connector's test and the fake are unchanged since that run, so there was no new full run. I ran the step's tests, the type check, the gate's counts and the three phases again: all exit 0.

Not proven here: nothing was tried against the real monday.com, and no source uses the connector yet. One "Done when" sentence cannot be made true as written (the cleaning in call.ts, second point under Deviations).

## Done when

1. **`documents`.** 20,000 generated inputs over all `import_*` are refused with `ConnectorInputError`, or give exactly `{ query, variables }` with a constant text and declared variables. Every one of the 13 texts was sent by some of them. The texts equal the fake's, which `graphql` parses and validates (row 1).
2. **`errors`.** 27 codes and wordings, in four forms (code, older `error_code`, words only, plain text), each with no data, null, empty and good data, over all operations: the right code and nothing else (rows 2 and 30). The field limit, both budget forms (`r=0` is `rate_limited`, `budgetLeftShown` is `too_large`) and an error whose `path` ends in one cell are in it.
3. **`no board`, `limits`.** Every absence and null of row 3; an empty group is `group_gone`; empty lists of boards and users are lists. Headers in odd forms, and without `t` (the wait is `w`).
4. **`secrets`.** The token raw and percent-encoded, in names, cells, the cursor and error texts, comes out as `[secret]` in each operation, and is in no call record or audit row. Two tokens are used, since the percent-encoded form of the fake's own one equals the plain one.
5. **`refuses`, `registered` and the eight operations** pass. 14 calls that overlap and are answered in reverse order give what they give alone.
6. **Shared lists.** contract.test.ts `2 1`, connectors/registry.test.ts `1 0`, types/index.ts `1 0`; the catalogs only under `connectors.monday` (the gate's own checks, exit 0).
7. **The gate's test command** exit 0: monday-connector 122, monday-fake 101, registry 11, contract 19, none failed or skipped. The gate's `tsc` line exit 0. `typecheck` with `lint`, and `check`: exit 0, before the full run, after it and in attempt 2.

**The full run:** `verify: ok in 3853.0 s`; 2,368 files and 97,023 tests passed, 34 files and 63 tests skipped, none failed. Before it: `up 0 min, load average: 0.46, 0.10, 0.03`; `free -m` 16,087 total, 521 used, 15,565 available; 347 tenants in erp_test.

Two runs before it did not finish, and neither was red:
- the first was stopped at about 39 minutes, when the orchestrator asked for repairs of monday.ts (its message says 37). A search of its log finds no failed test.
- the second was killed after 2 minutes 20 seconds by a restart of the container.

**Planted faults.** 25 different ones, one at a time, each file restored and compared. 24 turned tests red, among them the one the brief names (an input written into the document: 87 of 118 failed). The others: a third member, ids not checked, errors beside data ignored, the older form ignored, the vendor's word as code, a missing cursor as the end, a gone group as an empty page, a null `me` believed, null `subitems` as none, something kept between `build` and `read`, `Bearer`, and those of the repairs below. The one that stayed green is under Deviations.

## Repairs after an independent reading

1. **MUST, a hostile answer could hold the shared thread.** The pattern that split the headers was quadratic on a long run of blanks, and the headers were read again for every budget error. Now a plain split, once an answer. Test: 70,000 budget errors (3.8 MB) with 15,000 blanks, about 53 ms CPU, the shortest of five, read before repairs 6 and 7; the limit in the test is 1,500 ms.
2. `group`, the id of the group, stands beside `rows` and `parents`.
3. An own `error_message`, `error`, or a `status_code` of 400 or more is an error, never a page or `not_found`.
4. An empty `links` on a board with a subitems column gives `ids: null`.
5. The shared "not found" answer is frozen.
6. `page_levels` also asks `capabilities { calculated { function } }` of the columns.
7. `import_page` and `import_children` also give `left` and `resetMs`.

## Fake changes:

Only for point 6, in `fakes/monday.ts`: the text of `page_levels` in `DOCUMENTS`, and `capabilities` on the columns of that answer. The schema in monday-fake.test.ts already had the member, so that file is unchanged, and the new text passes its validation.

## Findings

- **Before `intake.monday` is granted to anyone**, two things must be gone (both in the head of the file):
  - a token sent back in JSON `\u` escapes comes out in clear, until TIMPVG's repair of call.ts is in `main`
  - a workflow step can call every `import_*` operation, until TIMPVH's `ConnectorOperation.sources` exists
- **TIMPVW:** no header shows what is left of the day, so "stop at half" can only be held by the caller, with `account.tier` (docs/DECISIONS.md).
- **TIMPVH:** with HTTP 429 the runner sees the status only, so a spent day is `rate_limited` there. `readError` names our code as `detail`; nothing reads it yet.
- **connections.ts:** the test of a connection judges by status, so a refusal inside a 200 passes it (row 29).

## Plan changes needed:

- **TIMPVDS03a:** which columns are calculated stands in the `board.columns` of an `all_levels` page.
- **TIMPVDS03b:** use `left` and `resetMs` before a next page that is dearer.
- **TIMPVDS03c:** compare `group` with the group asked for.
- **TIMPVDS03d:** `ids: null` means that nobody knows which subitems the parent has. It must never count as none. The connector does not check that each row's id stands in `ids`.
- **TIMPVDS01b's block of code** has the older text of `page_levels`. I left it, since a step edits no brief.

I did not compare these with the text of 03a to 04 as it stands now.

## Deviations:

- **The rule for `r=0`, which the brief does not spell out.** `COMPLEXITY_BUDGET_EXHAUSTED` inside a 200 is `too_large` only when the header of that same refusal shows `complexityMinute` at least nine tenths full. With `r=0` it is `rate_limited`, never a guess. The source is the last `TIMPVDS01b` line of docs/DECISIONS.md: the vendor's page says that the rest of a limit drops to `0` once it is exceeded. So a query dearer than a full budget is waited for. That is a known limit in the head of the file, and both forms are tested.
- **"With the cleaning in call.ts taken out it is red" does not hold.** I took out both places there, and all tests stayed green. For this connector the gate (`packages/egress`) cleans what it injected; call.ts cleans only what a connector names in `cleanSecrets`, and monday names nothing. I did not touch the gate, which is frozen. Instead a lasting test reads the same kind of answer without the gate and finds the token, so the search does see one that is not cleaned.
- **An error without a code is looked up by its words** in the same closed table, so "Not Authenticated" is `signed_out`.
- **`{{` is refused in group and column ids too**, not only in the cursor.
- **`FIELD_LIMIT_EXCEEDED` beside another error:** the other one counts.
- **Members beyond the brief's table:** `group`, `left`, `resetMs` and `ids: null`, as above.
- **`sources` is not set:** the member does not exist.
- **`developer.monday.com` did not answer in this step** (not in the session's network). The codes and facts come from autobuild/VENDOR_FACTS.md; I read no page again.
- **Not mine in the working tree:** changes of autobuild/state.json, autobuild/handoff and autobuild/MERGE_NOTES.md.
- **I ran `git fetch origin main` once** before the gate's catalog check. It moved only the remote-tracking ref `origin/main`; branch and working tree were not touched.

## Skipped:

No live check belongs to this step (TIMPVDS05a has it). docs/HUMAN_TODO.md is out of scope.

## Existing code (rule 14)

The header parser is the one generic piece. No package for structured header fields is installed, and package.json is frozen here, so it is a few lines of our own. I did not search the npm registry for one. Nothing was copied.
