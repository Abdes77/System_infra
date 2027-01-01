# Review of TWS1S08a1 "Serving: pages, the one order, what is kept, headers"

Verify: exit 0 in 3796 s

(`.tmp/verify-TWS1S08a1-review.out`: `verify: ok in 3796.0 s`, `VERIFY EXIT 0`; 2496 test files passed, 34 skipped; 107,029 tests passed, 63 skipped; 25 December, 02:20 to 03:24 UTC, one run, on the merged tree with the repairs below. No code or test changed after it. Before it `erp_test` was dropped, set up and migrated, `page-data-settings.test.tsx` was green alone at the first try (12 passed), `vacuum analyze`. 0 test tenants before; 4,196 rows in `platform.tenants` after, not pruned.)

Three problems found and repaired. No frozen contract file changed. No screen is owed.

## Problems found

1. **Low to medium: a name taken away could be shown for longer than promised.** The gate keeps a name 30 s and the network keeps a page 60 s, which leaves nothing over, but the 60 s begin only when the page is ready, and a page may wait up to 3 s for a loader after the gate was asked. Shown with a false clock and a loader of 2.9 s: a domain that had already moved to another tenant still gave the old tenant's page, kept until second 92.9; slow database reads would add to that. The other "offs" have 10 s or more to spare.
   Repair: `aroundPage` (`serve.ts`) asks the gate once more before an answer the network may keep. That comes out of the gate's memory unless it ran out meanwhile. Off now: the 404. Another tenant, site or main address now: the page of that site. Two cases in `keep.test.ts`.
2. **Low: the token of a private link could reach an error report.** It was cut only when it stood alone and exactly in the address. With a letter sent as `%41` below `/%5Fs/preview/` or `/_s/%70review/`, or with a dot, a bracket or a space left on it by a mail program, an error that quotes the address or the parameter kept it. No route does that today; S08a2 brings the real one.
   Repair: `secretsOf` in `app.ts` cuts that part of the address as sent and as read, and what in it looks like a token. One case with nine addresses in `headers.test.ts`.
3. **Low, a test of S03b that is red by chance:** `packages/db/test/db-limits.test.ts`, "without a call the pools are of 10, 3, 2 and 4 connections", failed once in my run of 32 files (`"": 1` in the counts) and passed three times alone. PostgreSQL lists a connection it is still opening for a moment without a name. I watched for 85 s while opening connections: 42 sightings without a name, all 42 without a state, none with one.
   Repair: the query leaves out a row with neither name nor state. An open connection without a name still counts: with the name taken out of one URL the case is red (`"": 3`). No number in the test changed.

Planted faults, each taken out again: no second question to the gate (2 red), its answer not compared (1 red), the address only as read (red), no token looked for inside the part (red). The third was green at first when the token began with a digit, because of how my new case spelled it; I changed the case and it was then red 3 of 3 times.

`docs/DECISIONS.md` has three new lines at its end.

## The four points to prove

**One order.** Run against the app and, over a raw socket, against `@hono/node-server`:
- 8 spellings of methods (`PROPFIND`, `QUERY`, `LINK`, `FOO`, `patch`, ...) on a page, a `GET` and a `POST` route; `TRACE`, `PURGE` and `X-HTTP-Method-Override` on the server. Only `GET` and `HEAD` reach a page.
- 31 paths: encoded letters, dots and slashes, `//`, backslash, broken escapes, 100,000 characters. Each is the page or route it means, sent on inside the site, or the 404. None led to another host.
- Hosts: a port, capitals and one dot at the end mean the site; two dots, a dot in front, a list, an IP address and the bare `SITES_DOMAIN` are 404. On the server two `Host` headers give the first one's site, an absolute request address the host in it; none, an empty one, a list or one with a path are 400. `X-Forwarded-Host`, `Forwarded` and `X-Original-Host` change nothing.

**What is kept.** The key of a page: tenant, site, version, page, language, mode, main address, parts switched on; with a loader also a hash of the features and the approval. I followed what `renderPage` and a loader get and found nothing missing: the kind of the name follows from the main address, and script, parts and the port of `SITES_DOMAIN` are the same for the process. The code of `packages/site/src` outside `client/` reads no clock, no chance and no environment.
- Run: a domain moved 40 times between two tenants with the same site and version ids, paused and resumed in between, with 30 visitors asking all the time: 6,086 answers (3,343 of one, 2,648 of the other, 95 times 404), none with a word of both.
- A yes withdrawn from a picked version is asked for at every request (existing case). A stop or a withdrawal is seen within the gate's 10 s and the network's 60 s.

**Memory.** 52,000 rounds of a made-up path, query, `If-None-Match`, cookie and sender address, each tenth with a made-up host: 63.8, 64.2 and 60.7 MB after 12,000, 32,000 and 52,000, garbage collected each time. Read: only found hosts are kept, the limiter holds 10,000 keys, pages and documents share 64 MB, and what is being made at once is limited to keys of real pages.

**Headers and errors.** The policy is that of Q45.108 word for word, compared with the spec and in `headers.test.ts`. `Referrer-Policy` differs below `/_s/preview/` only, which is recorded. Answers to errors hold the status and a request id. A report (Sentry, when set) holds name, words and stack, so also the words of a database error, as in the other APIs; it goes to nobody else. The one log line of the app holds two database ids.

## What was run and what was read

- Run: all tests of `packages/server/test/sites`, `isolation/sites`, `isolation/whole`, `network/harden`, `packages/db/test/json-encoding` and `db-limits`: 498 of 499 passed, the one is problem 3. `typecheck`, `lint` and `check` alone: exit 0. My own experiments ran on `erp_test` in two test files that are removed again.
- Read: the whole diff of the step, `host.ts`, `pick.ts`, `loaders.ts`, `visitor.ts`, `preview.ts`, the renderer, the shared middleware it uses. Callers: `aroundPage` has `createSiteApp` and one case of `keep.test.ts`, `aroundSite` has `createSiteApp`. The step touched no protected path; nor did I. It copied no file.

## The merge of main 2e056ed73

Read by myself first, then compared with `TWS1-merge-2.md`. Its statements that I checked hold. No repair was needed.

- **By hand:** 23 files were in conflict. Of the files only one side changed, none differs from that side. For 26 of the 36 files both sides changed (code, tests, settings, contract) I compared our change before and after the merge. It is the same except in `platform-api.ts` (the pool, below), the order of lines in `contract.ts` and `schema/platform.ts`, the titles and comments that list feature keys, and the hash of `tenancy.md`. Counting lines over all 36 files, main lost only the ones the report names.
- **`platform-api.ts`:** the pool has main's `types: JSON_TYPES` and our size from `setDbLimits`, 4 without it as on main. Main's ten `ads_*` functions go through `rows`, so the process's limit holds for them too; the door's functions keep their `limitMs`.
- **`tenant-db.ts`:** `JSON_TYPES` stands last, in the place of our copy of the same types. Pool sizes, places, connect time, statement limit and the proof of a sealed pool are unchanged.
- **Tried** in a process with 3, 2 and 400 ms: a JSON text arrives as an object for `$1::jsonb`, `$1::text::jsonb` and `$1::json` on the tenant pool; a sleeping statement there ended after 406 ms; 30 platform calls at once were all answered.
- **`cron.ts`:** main's jobs and ours; the rates fetch is still last.
- **Isolation tests:** `readFingerprint` is main's plus `platform.site_domains`; `whole.ts` with `NOT_COMPARED` is main's file unchanged.
- **Lists and counts:** feature keys, extras of the client role, pins and frozen hashes hold both sides; the full verify is green on them.
- **Weaker than on any side:** I found no guard, limit or tenant setting that is.

## For the chain session:

- **TWS6:** for a version a picker chose, a loader gets that `versionId` together with the `approvalId` and `sha256` of the live one. Harmless today, since no loader reads them.
- **S08b:** two `Host` headers and none were tried here on `@hono/node-server` (above); what the hosting network does with them was not.
- **`.tmp/facts.md`:** `node tools/db/prune-test-tenants.mjs --all` stops with "TypeScript parameter property is not supported in strip-only mode". HANDOVER.md has the form with `pnpm exec tsx`, which I did not run.
- Nothing to report against TWS7 or TWS18.
