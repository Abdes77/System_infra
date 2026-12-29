yes, this may merge

Nothing must change in this branch. Seven things should change, most of them before a later track gives the runner a caller or switches the key on. I ran no tests (no database, as briefed); every statement rests on reading the code at eaeda2c08b8c8ccae9ce64819a547e1293e2f0f2 against origin/main 869ea4c4.

Paths below are under `packages/server/src/` unless they start with another folder. "connector" is `connectors/types/pipedrive.ts`, "source" is `intake/sources/pipedrive.ts`, "runner" is `intake/sources/run.ts`.

## Findings

### 1. SHOULD. TIMPV1-F2 is real; the proposed repair is right, with two additions

- Where: `connectors/call.ts:121-135` and `:510`; connector `:449-465`; `packages/egress/src/request.ts:113-125, 646-658`; `intake/sources/cells.ts:11-13`.
- What is wrong: `callConnector` cleans what an operation read only of the values `def.cleanSecrets` names. The Pipedrive connector names none. The gate cleans the bytes of the body in four forms (as sent, percent-encoded, JSON-escaped, JSON-escaped with `\/`). Any other JSON escape passes the gate and `JSON.parse` then writes the token in clear.
- Case: the vendor answers `{"data":[{"id":1,"name":"\u0061bc..."}]}` where the escapes spell the token. The cell `name` holds the token. The track's own test shows it (`packages/server/test/intake/sources/harden.test.ts:547-568`).
- How bad: medium to low. Only the vendor can do it, and it holds the token already. A CRM user cannot, without knowing the token. The token leaves the sealed box and stands in rows the tenant's staff can read. It stays inside the tenant. It is in no log, call record or audit row. The same hole exists on `main` for every connector without `cleanSecrets`; this branch does not widen it, since nothing calls the runner yet.
- Is the repair right: yes for the escape case. Cleaning every string of the read output closes every JSON escape form, because the search then runs on the decoded text. Two additions:
  - Clean the derived values too: the whole `secrets` object handed to the gate (`call.ts:371`), not only the opened ones.
  - Build the search once per call. Today `clean` builds a new automaton for every text (`call.ts:134` calls `redactSecrets`, `request.ts:72-74`). Over a page of 100,000 strings that is seconds of the one thread. For the same reason the one-line stopgap (a `cleanSecrets` in the connector) should not be used.
- What it does not close: base64, pieces, and U+0000 inside the token. The last one is made by this track's own cleaning: `cleanText` removes U+0000 after `call.ts` has cleaned, and so joins the token again. The threat model names all three (`docs/THREAT_MODEL.md`, known limits 1 and 2). That is honest and enough.
- When: before TIMPVW gives the runner a caller.

### 2. SHOULD. The cursor of `pipelines` holds the customer's own text

- Where: source `:133-140` (the shape), `:878-884` (written), `:889` and `:905-909` (carried on).
- What is wrong: the cursor is `{ left: [[id, name], ...] }` with the names of the pipelines. The rule for `cursor` and `progress` (`docs/design/part-40-core.md:314-315`) allows ids, numbers, codes, vendor cursors, marks and names of tables and columns. A pipeline name is none of these.
- Case: a pipeline named "Renewal Acme Ltd 2027" stands in the cursor. If TIMPVW saves that cursor in `progress`, the rule is broken and the text is in a column "no procedure answers".
- Smallest repair: keep ids only in the cursor and get the label another way; or write into the design that this cursor is held in memory and never stored. Decide before TIMPVW stores cursors.
- Note: the label of the lead label field in the cursor of `fields` (source `:124-131, 642-647`) is a field name, so the rule allows it.

### 3. SHOULD. Lists other than rows are read without any pace, and the vendor's wait is dropped

- Where: runner `:664-688` (`askSource`); source `:212-215` returns `waitMs`, but `:582-599`, `:613-648`, `:875-911`, `:993-1014` and `:1021-1030` do not hand it on; `intake/sources/define.ts:108-113` (`Paged` has no place for it).
- What is wrong: `pace.minIntervalMs` and the vendor's "little is left" sign act only in `readSlice`. `fields`, `pipelines`, `users` and `files` are paged by the caller, one call after the other.
- Case: an account with 100,000 files is 1,000 calls of `files` back to back. The limit header says 2 left, the connector computes a wait, the source throws it away, the next call follows at once. The vendor answers 429 and the caller has no state to wait by.
- Smallest repair: give `Paged` an optional `waitMs` that the runner checks like the one of a page, and say in the runner's contract that the caller keeps `minIntervalMs` between two questions. The threat model (limit 5) names the paging but not the pace.

### 4. SHOULD. "Sources only read" is held by a name and by tests, not by the call path

- Where: runner `:288, 383`; `intake/sources/define.ts:281, 296-298`; `connectors/call.ts:421-431` (no look at the method).
- What is wrong: the runner lets through every operation named `import_*`. Nothing in the call path looks at the method or the body. For Pipedrive the promise holds, because one function builds every request as a GET (connector `:312-341`). For the next vendor it holds only if that vendor's kit run and review catch it, and the kit judges only the sample inputs of the fake (`packages/server/test/intake/sources/kit.ts:300-326`).
- Case: a later connector has `import_search` that builds a POST whose body takes an input. The runner passes it. The token of Pipedrive, monday.com and others can write.
- Smallest repair: in TIMPVH, where `ConnectorOperation.sources` is added, let `callConnector` refuse for the source `import` every built request that is not a GET, unless the operation declares its constant POST.

### 5. SHOULD (a condition, not a change here). Keep `intake.pipedrive` off for every tenant until TIMPVH

- Where: `workflows/steps/callConnector.ts:130-161`; connector `:345-446`.
- What is wrong: the `import_*` operations are ordinary operations of a registered connector. A workflow step can call them, and the rows go into the run's output.
- Case: the key is switched on for one tenant. A person with the workflow right builds a step `import_page` with `list: persons` on the connection an administrator pasted for the import. Each step puts 500 persons into the run, outside any project, right of a project or row limit.
- State: known and written down (`docs/design/part-40-sources.md:259-262`, threat model "The workflow gap"). The key is off and no plan has it. The repair is TIMPVH's `sources: ['import']`. Until then the key must not be granted by a staff override.

### 6. SHOULD. An empty 204 or 304 in the middle of a list by cursor ends the read as done

- Where: connector `:265-267` (`readingRows`), `:200-207` (`byCursor`); source `:210-215`.
- What is wrong: an empty body with 204 or 304 becomes `{ rows: [] }` without a next place, and the source reads that as the end of the list.
- Case: page 3 of persons comes back as an empty 204 from something between us and the vendor. The read answers `done`, the rows after it are missing, and no code says so. Lists by `start` are safe: the missing early row gives `cursor_expired` (source `:271-273`).
- Smallest repair: let the operation mark an empty body in its output, and let the source answer `bad_answer` for it when it asked with a cursor. The threat model has it as known limit 6; it is cheap to close and it is the only silent cut I found.

### 7. SHOULD (small). The cursor of `pipelines` and the count of empty pages set limits nobody tested

- Where: source `:878-884`; runner `:718, 946-947`.
- What is wrong: all names of a page of pipelines go into one cursor of at most 65,536 characters; more is `bad_answer` for ever. And `deal_products` reads one empty page for every 100 deals; more than 6,000 empty pages in a row is `bad_answer`.
- Case: about 300,000 deals without any line end the read of `deal_products` with `bad_answer`, although nothing is wrong.
- Smallest repair: repair 2 removes the first. For the second, say the limit in the known limits, or count the deals pages apart.

## Checked and found right

A. Tenant isolation
- The runner takes no tenant id. The tenant is the `TenantDb` given to `openSource` (runner `:256-291`). The connection is read with that handle (`connectors/store.ts:103-110`; the table is protected, `packages/db/migrations/tenant/0800_integration_connections.sql:35`). An id of another tenant is "not there".
- The bound connection lives in a `WeakMap` keyed by a frozen object (runner `:239-246, 278-290`). A forged or copied one is refused. A source's input cannot replace the connection id or the call source (runner `:327-333`).
- Secrets open only with the row's own tenant and host (`connectors/call.ts:339-360`).
- The new code has no SQL, no raw connection, no environment read and no network call of its own. The only write is the call record, through `commitChange` (`connectors/call.ts:257-304`). No migration, so no join of platform and tenant schemas.
- No state in a module is keyed by tenant. The source registry holds code only.
- In production nothing imports the runner or `intake/sources/index.ts`. Only the connector is registered.

B. Permissions
- A source reaches one connection, and on it only operations that are in its own list, are named `import_*` and exist on the connection's connector (runner `:272, 288, 383`). The connector must be one the source names.
- Another host cannot be reached: hosts and ports come from the connector's definition, not from the operation (`connectors/call.ts:448-449`). Pipedrive: one fixed host, port 443.
- `import` allows nothing that `workflow` or `test` did not. The word is used only in the call record and the audit row (`connectors/call.ts:284, 299`). Every check inside `callConnector` is the same for all sources: connection missing or disabled, the connector's feature, the secret box, the platform's own hosts, the gate, the call record.
- On top, `openSource` asks for `connectors.core`, the source's feature and an active connection (runner `:271-277`).
- Not applied to `import`, and outside `callConnector` for the others too: the monthly count of calls of workflows (`workflows/steps/callConnector.ts:122-125`) and the slot of the connection test (`procedures/connections.ts:144-147`). A read has its pace per object instead. Whether import calls should count against a tenant's limit is a product question, not a hole.
- The database check already allows the word (`packages/db/migrations/tenant/3723_schedule_connector_calls_source.sql`); the API answers `source` as plain text (`packages/api-contract/src/contract/connections.ts:79`), so the list of calls does not break.
- Who may start a read: the runner checks no person, and says so (runner `:253-254`). No procedure, job or page calls it, so there is nothing a user can reach.

C. Secrets and personal data
- Log lines hold the source key, a fixed place and the class of the error from the prototype (runner `:142-150`). The source and the connector log nothing.
- Errors: `ConnectorInputError` names the input, not its value. Codes are a closed set (runner `:188-203`).
- The call record holds method, host and path without query; the audit row holds source, status and code (`connectors/call.ts:275-299`). Cursor, time and ids are in the query and are not recorded.
- `ReadState` holds cursor, mark, counts and times (`intake/sources/define.ts:248-275`). The source's cursors hold part names, the vendor's cursor, a start, ids and field keys. The one exception is finding 2.
- Notices are codes, keys and counts (runner `:464-480`; source `:545-548, 872, 1029`).
- The account answer gives the company's id and name only (connector `:237-241`).

D. Pipedrive
- Only GET, one host: one function builds every request from constants; values go through `URLSearchParams`; an unknown input is refused (connector `:120-124, 312-341`).
- Pagination ends: a cursor equal to the one used is `bad_answer` (source `:214`; runner `:458-462`); a start that does not move is `bad_answer` (source `:280`; connector `:219`); a list that does not say whether it goes on is `bad_answer` (connector `:204-206, 213-214`); beyond that the limits of rows, bytes and empty pages (runner `:944-947`).
- 429, and 403 after a page: the slice returns at once with a wait in the state, 30 s rising to an hour, stop after a day, a week of waits in all (runner `:828-855, 913-919`; `intake/sources/wait.ts`). No second call inside the slice. A 403 on a first page stops.
- Huge answer: 4 MiB at the gate, then fewer rows down to 1 (runner `:920-922`). More rows than a page may hold is refused before they are looked at (source `:231-234`). 64 million characters a page (source `:726`). Nesting over 64 levels, bytes that are not UTF-8 and text that is not JSON are `bad_answer` without an exception (`intake/sources/answer.ts`).
- Redirect: none is followed (no `maxRedirects`, default 0, `packages/egress/src/request.ts:593, 621`). A 3xx is then read like any answer: no JSON gives `bad_answer`.

E. The kit and the tests
- The cross-tenant tests attack: the database handle of a second seeded tenant with the id of a real connection of the first (`packages/server/test/intake/sources/run.test.ts:156-167`, `harden.test.ts:198-209`). The same input opens with the own handle in the test before (`run.test.ts:148-154`), and the features are passed in, so only the missing row can refuse. The second tenant has no rows of its own; the runner stores none, so there is nothing to look for.
- The kit proves that each case can fail: every case has a broken source that must be caught with a named message (`cases.ts`, `breakers.ts`, `kit.test.ts`).
- The secrets case has its own control: the gate's mark must appear in a page, or the case fails (`kit.ts:1801-1802`).
- The random test of inputs asserts that both building and refusing happened more than 2,000 times (`harden.test.ts:371-374`).
- I found no test that cannot fail, no skipped test, and no assertion behind a condition that can stay false.

F. The hardening step and the admin page
- Commit af18fa096 only tightens: a name filter at the opening, a limit for ids, a check of the saved state, a week of waits, a time check in `askSource`, the row and field floods in the source. Its changes to the kit only add (two cases, two broken sources, one fault). The review commit after it adds the count of empty pages in all.
- `apps/admin/src/routes/connectors.tsx`: wrapping, a name and a tab stop for the table, containment of the width. No scan rule, test or timeout was changed; nothing under `e2e/` or `tools/` is in the diff.
- `packages/api-contract/test/contract.test.ts` is not a frozen file (frozen files are under `test/contract/`). The change adds the one key and is recorded in `docs/DECISIONS.md`.
- `no-crm-code` passes by the letter the design names (plural vendor words); the check was not touched.

## Could not check

- No test was run. I did not start the database and did not run `pnpm verify`. The results the track reports are not confirmed by me.
- The real vendor. Every fact about Pipedrive rests on documentation; the file says so. The live test was not run and must not be before the terms are answered (`docs/HUMAN_TODO.md`).
- Whether the made-up Pipedrive of the tests answers like the real one. I read `fakes/pipedrive.ts`, `pipedrive.test.ts`, `kit.ts` and the long tests only in parts.
- Everything that belongs to the caller, which does not exist yet. TIMPVW must prove:
  - the person's right, at the start and in each slice;
  - that the state is saved with the result of `again` and `stopped` too, not only in `onPage`, or the waits are lost and the vendor is asked at every slice;
  - that a saved state is keyed by tenant, project and connection and held against the vendor account. `ReadState` holds neither id, and the runner checks only its shape (runner `:767-805`). A state of another connection would ask this vendor with a foreign cursor: no foreign rows come back, since the token decides, but the read would be wrong;
  - a bound for `cursor_expired` (read anew) and for an `onPage` that always fails.
- The cost of the cleaning in finding 1 (the "20 microseconds a text") is the track's figure; I did not measure it.


---

Kept by the chain session of chain D (23 December 2026). The review ran on the stronger model, on commit eaeda2c0, by an agent the chain session started, which had not seen the work. The seven SHOULD findings are for the tracks that follow (TIMPVW, TIMPVH and the sources); `intake.pipedrive` stays off for every tenant until TIMPVH.
