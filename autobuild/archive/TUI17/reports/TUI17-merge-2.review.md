Reviewer: an independent Claude session that did not see the work (docs/REQUIREMENTS.md section 12).

# Review of merge bfc75d78b (main f4948a84c into the inbox and meetings track)

## Verdict

The merge is sound: nothing of either side is lost, and no high or medium defect comes from it.
The rule "an old cursor starts the list again quietly" holds for the two paged lists of the inbox
(leads, messages). It does NOT hold for the generic record lists of the runtime (R1); main brought
that and wrote it down itself, and main must repair it. Three short loops of the track (R2 to R4)
do not recognise the refusal, but they hold a cursor only for the length of one read.

## 1. The merge

- Both sides changed four files: autobuild/FINDINGS.md, autobuild/kpi.json, docs/DECISIONS.md,
  docs/KPI_LOG.md. No code file was changed by both.
- For every other file, the patch HEAD^1..HEAD is byte for byte the patch fccd63fb6..f4948a84c, and
  HEAD^2..HEAD is that of fccd63fb6..HEAD^1 (equal hashes).
- The three record files: 0 deleted lines against either parent. KPI_LOG.md has one line that
  neither parent has, the K1 measurement of the merge. No conflict markers.
- kpi.json: K3 is main's (50.6 ms), K6 is the track's (65.5 ms, 323.35 kB). Each is the side that
  measured last.

## 2. The way of the refusal

`invalidCursor()` (records/src/store/cursor.ts) -> `ValidationError.issues` ->
`mapped` (server/src/store-errors.ts, used by `asMember` in procedures/inbox.ts) -> `VALIDATION`,
`data.issues[0].code = 'invalid_cursor'` -> `toDataError` keeps path and code -> `toRefusal` gives
`refusal = 'invalid_cursor'`. leads.ts does not wrap or change it. A probe ran `mapped`,
the serialised client error and `toRefusal` in one chain: `VALIDATION`, `invalid_cursor`, `noAnswer: false`.

| Holder of a cursor | Recognises it | Can the cursor be older than a release? |
|---|---|---|
| pages.ts `readOlder` (leads, unread leads, messages) | yes, :289 | yes, an open tab |
| pages.ts `mergeNewest` | keeps the old cursor; the next `readOlder` recovers | yes |
| pages.ts `readAgain` :260 | no | no, it starts from the top |
| pages.ts `readNewest` :201 (empty pages, also the read-ahead) | no | no, seconds at most |
| layer.ts `search` :106 | no | no, one search |
| access.ts conversations loop :317 | no | no, one read |
| ahead.ts, nav/prefetch.ts | they read the first page only; its cursor is then used by the lists | through the list |
| meetings/access.ts | holds no cursor (`upcoming` has none, `slots` goes by day) | - |
| server schedule/slots.ts | loop inside one request | no |
| server schedule/book.ts, inbox/reply-options.ts | read one page | no |
| leads.ts unread cursor | already had microseconds; its form is unchanged | stays valid |
| data/queries.ts record lists (`RuntimeDataProvider.tsx:660`) | NO | yes: open tab AND device copy |
| offline-app/workset.ts download | no | no, one download |

The inbox keys are not under `records`, so the device copy does not store them; `live/memory.ts`
keeps only the filter and the depth, in memory. The device copy does store the first page of a
record list with its `nextCursor` (device/persist.ts) and puts it back (device/live.ts:232).

The track is not on main yet, so no tab from before THIS release holds an inbox cursor of the old
form, unless a preview or a deployment of the branch is open.

## 3. Findings

- **R1, low to medium, main must repair, not a defect of this merge.**
  packages/runtime/src/data/RuntimeDataProvider.tsx:660 with data/queries.ts:134-176. Scenario: a
  list or board sorted by a time (`createdAt`, a date-time field) is open over the release; the
  person presses "Load more". Shown by a probe: the state becomes `error` (the block then says
  `list.loadFailed`), a second press fails again, and the next poll (30 s) heals it; the rows stay.
  A page opened from the device copy can meet the same until its first read has answered (read, not
  run). Main recorded this as "left" in FINDINGS.md:493. docs/DECISIONS.md:12125 says "the list
  starts again from its first page", which is true of the inbox only. Repair: on `invalid_cursor`
  of a further page, read the list anew.
- **R2, low, stood before the merge (track).** pages.ts:260: when a page inside `readAgain` is
  refused as well, the error is shown. Needs old and new servers answering side by side, or a new
  conversation of the lead during the re-read. Probe: `invalid_cursor` stays over the poll; the
  rows stay; "Try again" ends it (75 rows).
- **R3, low, stood before (track).** access.ts:317, conversations: a refusal on the second page
  gives `status: error` with no rows, and no poll ends it (still so after 65 s); "Try again" does
  (230 rows). Needs a lead with over 200 conversations and a release between two calls.
- **R4, low, stood before (track).** pages.ts:201: the filtered unread list whose first page is
  empty shows an error when the second is refused; the next poll ends it. For this list the main
  change plays no part, as its cursor form is unchanged. layer.ts:106: a refused `search` ends as
  `unknown` ("not known whether it was sent"), which is careful and right, and shows no list error.
- **R5, low, record text.** FINDINGS.md:493 says "nothing in `packages/runtime` starts a list again
  when its cursor is refused". On the merged tree the inbox lists do; the entry should name the
  generic lists only.
- **R6, low, test gap (track).** Only the messages list has a test for `invalid_cursor`. The leads
  list, the unread list and a list read ahead have none (they passed my probes). They share the
  code of `usePages`, so F1 below is caught through the messages list.

Nothing here has to stop the merge.

## 4. Planted faults

Each run: packages/runtime/test/inbox, test/data and test/meetings, 972 tests. All restored.

| Fault | Red |
|---|---|
| F1 `readOlder` does not recognise `invalid_cursor` | 2: merge.test "a new conversation makes the cursor invalid: all stay until the pages are read anew" (A); conversation-timeline.test "reads the whole again when a new conversation makes the cursor invalid" (B) |
| F2 the re-read leaves out the further page | A, B |
| F3 `toRefusal` ignores the issue's code | 59, with A and B |
| F4 `toDataError` drops the issues | 69, with A and B |
| F5 `mergeNewest` keeps the old cursor with no older rows left | 1: merge.test "goes on from the old end while rows of it are kept, else from the page's" |
| F6 a refused cursor collapses the list to its first page | A, B |

No planted fault stayed green. For R1 to R4 there was no recovery to break, so none was planted.

## 5. Probes (removed)

- Page refused after 50 leads: 75 leads, never an error in any render.
- The same after a read-ahead: 50 leads, never an error. Unread list: 50 leads, no error at the end.
- `readAgain`, conversations loop, `search`, empty first page, generic list: as in section 3.
- `exactTime` refuses three decimals and takes six.

## 6. Run and only read

- Run: `pnpm test packages/runtime packages/blocks`: 181 files, 3095 tests, all passed; the
  probes; the faults; the patch comparisons.
- Only read: the SQL of the record store, main's tests that need a database
  (records/test/store/list-time-paging.test.ts, server/test/inbox/time-paging.test.ts), the server
  code of the inbox and of schedule, the device copy, the offline store.
- Not run: anything with a database, `pnpm verify`, browser suites, type checks. That a real old
  cursor is refused by the store on a database rests on main's test, not on a run of mine.
