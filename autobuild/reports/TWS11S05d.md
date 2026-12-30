STATUS: DONE

# TWS11S05d · A file made internal makes all its facts internal

Verify: exit 0 in 2359 s

Two full runs count, each on a rebuilt database (`fresh-db.sh`) with nothing beside it:

1. 24 December 2026, 08:45 to 09:25 UTC: `exit 1 in 2420 s`, 1 failed, 78,830 passed, 50 skipped. The failure was this step's: `extract-origin.test.ts`, "becomes internal when its source is internal now (other words)", version 3 where 2 was expected (see Deviations).
2. After the last change, 10:55 to 11:35 UTC: `exit 0 in 2359 s`, 78,831 passed, 50 skipped (tests the suite itself skips), 1,927 files.

One more run was started before these and stopped by me after about 7 minutes, to rewrap a comment in `extract.ts`; it has no result.

## What was built

- `packages/server/src/knowledge/narrow.ts`: `narrowFileFacts(tx, actor, fileId)` works inside another change's transaction (for TWS16); `narrowForPage(ctx, page)` is the job's first step, a change of its own, called in the handler in `jobs.ts` before the gate; `auditNarrowed` writes the audit row that `restore.ts` reads.
- `extract.ts`:
  - a file event without `audience` is `internal`;
  - every page write of an internal file (a mark or the store) narrows first, in the same transaction;
  - a public run of a file stores or marks only while the page row is as it last saw it (`xmin`, or the row its own last-attempt mark left);
  - an internal event also takes a page left by a last attempt's mark (`knowledge_extract_failed`), since that run may still be at the model for the public version;
  - the store's update writes the audit row when it makes another fact internal.
- `tools/checks/knowledge-door-allow.json`: the row for `narrow.ts`. Three lines for the outcomes and one for the test in `docs/DECISIONS.md`; finding TWS11-S05a-2 rewritten, still a must.
- `restore.ts`, `packages/db`, `extract-gate.ts`, `items.ts`, `may-leave.ts` and `model.ts` are unchanged. Outcome 5 needed no change there: `writeAuditEntry` and `writeEvent` of `@erp/db` exist.

## Done when

**`pnpm test packages/server/test/knowledge packages/server/test/isolation`**: exit 0, 74 files, 3,591 tests, run after the last change. `--only typecheck`, `--only lint` and `--only check` each ended 0 after it.

The cases are in `packages/server/test/knowledge/narrow.test.ts` (38 tests):

| Asked for | Case |
|---|---|
| facts of three earlier versions, at `off`, `public`, default, `all`, `restricted`, daily limit, failing model | "makes the facts of three earlier versions internal …" (7) |
| superseded page, also page or source gone | "makes them internal when the page …" (3) |
| a reading that is `kept` | "makes a fact internal that the new reading keeps …" (2) |
| edited and archived facts | "makes edited and archived facts internal and leaves the words of a person" |
| another file, source, tenant | "touches no fact of another file, another source or another tenant" |
| twice the same event | "changes and writes nothing the second time" |
| internal to public | "leaves them internal: found again, in other words, revived, on another page" |
| event without `audience` | "an event of a file that names no audience" (2) |
| the race, both orders, model held | "a public run at the model while the file becomes internal" (8) |
| the last attempt still stores | "the last attempt" (5; two of them show that a website and a public page still take an empty hash) |
| restore to a point before | "a tenant restore to a point before …" (2) |
| inside another change; 1,000 facts in one transaction (limit 5 s); through the real queue | three further cases |

The restore cases put `audience` and `version` back by SQL and run the real `keepStricterAfterRestore`. They do not run a whole restore of the engine.

**Seen red without its code.** Sixteen changes were put into the code one at a time and `narrow.test.ts` run for each; every one turned at least one case red, and all were taken out. After that only a comment in `extract.ts` was rewrapped.

- Outcome 1: no narrowing before the run, 9 red (e.g. "… with a model that fails", "… when the page is gone"); no narrowing with a page write, 2; archived left out, 2; edited left out, 1; not limited to the file, 5.
- Outcome 2: default `public`, 2 red ("is internal; …", "makes the facts of the file internal and asks no model at the default").
- Outcome 3: audience overwritten, 1 red.
- Outcome 4: page row not compared, 5 red (e.g. "stores nothing after an internal run that marks the page (the default)"); compared only when the hash is empty, 2; compared for every origin, 4; marked page not taken, 2; last mark accepts any row, 1; own mark not recognised, 1 ("stores the facts of a public file").
- Outcome 5: no audit in the narrowing, 12 red (with "keeps the facts of the file internal"); none in the store, 1 ("keeps a fact internal that an update from an internal file took over"); audit row without `audience`, 10.

Reused: `writeAuditEntry`, `writeEvent`, `commitChange`, `lockActiveItems`, `keepStricterAfterRestore`. No search for outside code: nothing in this step is generic.

Deviations:

- One frozen case was changed, with the coordinator's permission for exactly this: in `extract-origin.test.ts`, "becomes internal when its source is internal now", each row names its exact version, 2 for the same words and 3 for other words (it was 2 for both). The narrowing is a change of its own before the model is asked (version 2); storing other words is a second change (version 3). Not raising the version there would let a stale edit pass. Nothing else in the case changed. Recorded in `docs/DECISIONS.md`.
- In the same file, "takes the id of a file in lower case …" got one more expectation: its event names no audience and is `internal`. No case there expected the old default outright.
- Beyond the brief: page writes of an internal file narrow again, and a public run of a file is also refused when the hash is the same but the row was written. Without these, two events with the same `contentHash` could leave public facts.

For the reviewer, what stays open and stands in the finding for TWS16:

- A `public` event that begins after the internal run stored the page under the same `contentHash` still makes new public facts: it looks like a legitimate change to public. TWS16 closes it with a hash that depends on the audience.
- For a tenant without `knowledge.crawl` the job is recorded done without running, so the event alone does not narrow; TWS16's own change must.
- A restore can bring back facts deleted before the file became internal (no audit row names their audience), and old page hashes.
- An audit row carries the start time of its transaction. A restore point between that start and its commit is not covered; this holds for every audience change that `restore.ts` reads, not only this one. It is not in the finding.

Skipped: none.

Screens owed: none
