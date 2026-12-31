VERDICT: no MUST (0)

Read at ee54e8d8a (merges fb52f37eb and 28314f454). All four questions were looked at; the limits are at the end.

## Findings

1. SHOULD, low, repaired: docs/ARCHITECTURE.md (about line 14316, "Closed since") and docs/HUMAN_TODO.md 12.TIMPVA-2 said
   that a read goes on by itself after a paused refresh. `nextWait` (`intake/sources/wait.ts`) stops a read after 24 hours
   of `unavailable`; the connection recovers by itself, the stopped read does not. Both now say so. Found by reading.
2. SHOULD, low, shared, not changed, already named in join.md: docs/ARCHITECTURE.md line 13810 and the comments of
   `intake/sources/monday.ts` (about 30) and `connectors/types/monday.ts` still say that the runner sees the status only.

No code or test was changed by this review.

## 1. The change of airtable.ts: right

- `refusalOf` decides by the offset the request carried. `cursor_expired` comes from the connector for a 422 only, so no
  other status slips past it. No question answers it for a refused request without an offset; a refused offset (422 or
  400) always answers it, in objects, read and the bases of files.
- Without an offset it still comes, rightly and without a request, for a cursor that is not ours, any cursor of `fields`,
  and a page of bases whose set has changed.
- Files: a dead offset of a table starts that table again, at most twice, then leaves it out with a notice. So a file can
  be listed twice under one id (documented, unchanged). Nothing is lost without a notice in the cases probed.
- Probe (temporary, removed): the source with a made-up `ctx`, 400 and 422, both codes, each operation refused, 12
  questions and places. Passed. With the old fault planted the probe and 3 tests of `offsets` were red; restored.

## 2. The tests: none weaker

- Titles compared with dc75678de: none deleted without a successor, no skip/only/todo. airtable-connector.test.ts is
  unchanged. The form `spent` left two `it.each` lists and has stricter tests of its own (no further request, place kept,
  whole afterwards).
- G1: three pages and a question; each row once, one refresh, sign-in sound. The second try is for GET and HEAD, once.
- G3: only a dead token ends a connection at once. Not alive for ever: a refusal nobody listed ends it after 24 hours and
  10 tries; a fault of ours pauses (60 s doubling to 30 min) with an alert to staff, and ends it only when other
  connections still refresh. That end is not in the Airtable tests; `connectors/oauth-refusals.test.ts` and
  `oauth-job.test.ts` name it (seen by search, not read or run).
- N1, N2: the pair is kept, at most 100 names, no planted token in the row or the audit rows.
- Client secret (F3): each form we send is `[secret]` through a sign-in. The rest through a pasted token is pinned as a
  known gap, in the open, and rightly low: that connection never carries our secret.

## 3. The joined files: nothing lost or doubled

- Three-way by script against both parents of both merges. The two catalogs by key: no difference (4,502 keys each). The
  others by counted lines: only the merged title of contract.test.ts, `queryPairs` of kit.ts (now main's `parseUrl`),
  and the joined `graphql` entries with their comments differ.
- `intake.airtable`, `intake.airtable_token` and `intake.jobber` are described as off unless granted; `check` (feature-keys,
  contract) passes. I did not follow the plans or grants further.
- `graphql` 17.1.0 is the only version in the catalog, lock file and pins; only test files import it; its engines take
  Node 22. Jobber's and monday's tests pass with it.

## 4. The documents

The changed lines of HEAD were read against run.ts, wait.ts, refresh.ts and store.ts; finding 1 is the only wrong one. The
eight commits FINDINGS names came in with fb52f37eb.

## Ran

- vitest `intake/sources/{airtable,registry,jobber,monday}*` and `connectors/registry`: 23 files, 2,122 passed (before
  the two document edits; no code changed since).
- `verify --only typecheck`: ok, from the cache. `verify --only check`: ok, again after the document edits.

## Not looked at

- `verify --only lint`, the full `pnpm verify`, browser and live tests: not run.
- The shared repairs of main (`call.ts`, `oauth/*`) were read only where the Airtable tests rest on them; Jobber's own code
  and tests were not reviewed; conflict resolutions outside the files of question 3 (docs of main, KPI files) were not compared.
- The planted faults of join.md were not repeated, except the one of question 1.
