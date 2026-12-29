STATUS: BLOCKED

# TINB2S13 · Acceptance of track TINB2 (attempt 2, 22 December 2026)

One "Done when" item does not hold: the browser suite has one real failure (189 passed, 1 failed), so
the strict `accept:run` of item 1 exits 1. This track's two connectors cause it on an admin page. The
repair is two cells in `apps/admin/src/routes/connectors.tsx`; I tested it and put the page back,
because the brief allows this step small test repairs only. Every other reading meets its target; K4
needed a second run.

## What blocks: `e2e/admin/connectors.spec.ts`

- Test: "the owner reads the connector types from the navigation". In `en` and in `ar-XB`:
  `[serious] scrollable-region-focusable: Scrollable region must have keyboard access`, on
  `<div data-slot="table-container" class="relative w-full overflow-x-auto">`.
- Cause: the rows `whatsapp_cloud` and `meta_messaging` (TINB2S03) hold long lists of hosts and
  operations. `TableCell` never wraps, so the table becomes wider than its container at 1,600 px. The
  container then scrolls and nothing in it takes the keyboard focus.
- Not flaky: it fails again alone (`pnpm test:e2e e2e/admin/connectors.spec.ts`: 1 failed). GitHub's
  `e2e` check is green on main 6befe96fa, the merge base, which has no such rows.
- Tested change: `<TableCell className="whitespace-normal">` for the hosts cell and the operations cell.
  With it the same command gives 1 passed. Only this one browser test was run with it. The operations
  line then needs formatting (`pnpm check` was not run with the change). On a narrower screen the
  table can still scroll; a focusable container in `packages/ui/src/components/ui/table.tsx` would
  settle that for every table, and is a wider change.
- What is needed: a brief that allows this change (this step or a repair step). Another attempt under
  the present brief fails the same way.

## Done when

1. **Full verify: holds.** `pnpm verify`, alone on the machine, to its end:

Verify: exit 0 (1416.2 s, 1524 files, 58086 passed, 50 skipped)

   Note, not a failure: over 1,000 s, as main's own on this machine. No limit was raised. 27 files were
   skipped by their own conditions. `node tools/verify.mjs --only typecheck`, `lint` and `check`: exit 0.
2. **Strict `accept:run` of item 1: does not hold.** The command of the brief, exit 1:

   | Suite | Result |
   | --- | --- |
   | test:e2e | **fail**, 2,024 s: 189 passed, 1 failed (above) |
   | check:selftest | pass |
   | kpi:k1 | pass |
   | kpi:k2 | pass |
   | kpi:k4 | **missed** in this run, pass on the rerun |
   | frozen:reviewed, e2e-gate:reviewed | pass |
   | egress:attacks, connectors:leak | pass |

   K4's miss: 1 failed of 5,116, `proxy: B failed: read ECONNRESET` on one update about 40 s after the
   switch. `K4_STEP=TINB2S13 pnpm accept:run --only kpi:k4 --strict` then exited 0 with 0 failed of
   5,109. The closing of T06C named the same symptom flaky. A likely cause, not proven, is an idle
   connection the API closes just as the rehearsal's proxy uses it again. Both rows are in the log.
3. **KINB tests with `INBOX_KPI=1`: hold.** All five files pass (with `--silent=false` to show the
   readings). `git diff --stat origin/main -- e2e` prints nothing.
4. **Reviews: hold.** `node tools/checks/frozen.mjs --reviewed`: exit 0, "53 frozen files match the
   manifest and are reviewed". `findings.mjs --schema`: exit 0. No finding is open at high. All 13 review
   reports of item 6 exist, are not empty and have their row in `autobuild/FABLE_OWED.md`.
   `TINB2.merge.review.md` starts `VERDICT: PASS`.
5. **Readings and lists: below.**

## Readings

| KPI | Target | Reading | Verdict |
| --- | --- | --- | --- |
| K1 | 0 leaks | 0 leaks, 2,566 cases, 0 failed; tables 98 of 98, procedures 229 of 229, jobs 51 of 51 | met |
| K2 | 100 % | 13,105 of 13,105, with `part-36.test.ts` | met |
| K3 | list p95 300 ms, total 1,000 ms | 51.3 ms; 740 ms; index ready 3 of 3 | met |
| K4 | 0 failed of at least 5,000 | run 1: 1 of 5,116; run 2: 0 of 5,109, 0 jobs lost or twice | missed, then met |
| K5 | as main | signup 6.65 s, provisioning 1.33 s | met |
| K6 | as main | navigation p95 82.2 ms, shell 319.84 kB | met |
| K7 | as main | 69 of 69 | met |
| KINB1 | 0/0/0; answer 150 ms; stored 5 s | 600 messages: 0/0/0; 20.7 ms; 4,188 ms; every job run `done` | met |
| KINB4 | 0/0/0; answer 150 ms | 48 recorded webhooks; 300 webhooks and 120 replays: 0/0/0; 29.8 ms | met |
| KINB5 | 0 | 0 free texts outside the window (19 inside) | met |
| KINB6 | 0 | 0 accepted of 44 requests | met |
| KINB13 | one lead per person | 300 of 300, three channels each; 1,200 of 1,200 messages stored | met |

- **K1:** both new tables, the `inbox.*` procedures and the jobs `inbox.media.fetch` and
  `inbox.whatsapp.templates.sync` are in the full counts. `k1.mjs` counts no routes. The Meta route is
  proven by `TINB2 attack` 1 to 5 and the widget routes by 8 to 12, 14 and 17
  (`packages/server/test/isolation/inbox.test.ts`). No K1 case failed.
- **K3:** the first run gave no reading. The suite's 600 s limit stopped it while it seeded and split a
  new `erp_perf`. The next run on the ready data took 28 s.
- **Against main:** no reading is clearly worse; the small differences are within main's own spread.
  Main's recorded values in `autobuild/kpi.json`: K3 47.7 ms and 553.3 ms, K5 6.11 s, K6 98.9 ms and
  319.71 kB. Main's K3 and K5 rows of 22 December: 57 to 65 ms, 664 to 759 ms, 7.06 to 7.97 s.
- **K4** ran with platform 3610 and tenant 3610 to 3617 held back and applied under load.
- **KINB1** is 0.8 s under its limit. It was 3,613 ms at TINB2S17, before main was merged; one ingest
  run now takes 80 ms (p50) against 69 ms.

## Must-close points

Tests are under `packages/server/test/` unless a path says otherwise.

1. Ownership proof: `inbox/email/ownership.test.ts` (mailboxes); `procedures/inbox-channels-2.test.ts` "an unproven account claims nothing" (Meta).
2. Webhook timing: `inbox/hooks-timing.test.ts`; `TINB2 attack 14`.
3. Suspended tenants: `packages/db/test/inbox-routes-2.test.ts` "answers nothing for a closed tenant" and "past the shut date"; `TINB2 attack 5`.
4. Route-release race: `inbox/reconcile.test.ts` "two overlapping runs with a new claim ... (TINB2S15a)".
5. Poll and route taken: `inbox/email/poll.test.ts` "keeps inbox_route_taken ... (TINB2S15b)".
6. `command_id` index: `packages/db/test/inbox-routes-2.test.ts` "serves the lookup of earlierOf on a filled table".
7. KINB1 without an exception: `inbox/kpi.test.ts` "every job run done".
8. KINB1's p95 rise: cause in the `TINB2S17: KINB1 p95 cause` line of `docs/DECISIONS.md`; `inbox/kpi.test.ts` prints the breakdown and holds the 5 s target.

## Requirements

- QINB.20: `packages/db/test/inbox-tables-2.test.ts`
- QINB.21: `packages/api-contract/test/contract.test.ts` (keys); `inbox/meta/meta.test.ts` "holds the kinds, the errors, the greeting and the note of this track"
- QINB.22: `inbox/meta/meta.test.ts`
- QINB.23: `connectors/whatsapp-cloud.test.ts`, `connectors/meta-messaging.test.ts` (the admin page that lists them has the failure above)
- QINB.24: `inbox/whatsapp/adapter.test.ts`, `inbox/whatsapp/send.test.ts`
- QINB.25: `inbox/whatsapp/templates.test.ts`
- QINB.26: `inbox/send/window.test.ts`
- QINB.27: `inbox/messenger/adapter.test.ts`, `inbox/messenger/send.test.ts`
- QINB.28: `inbox/meta/hooks.test.ts`, `inbox/meta/kpi.test.ts`
- QINB.29: `inbox/media.test.ts`, `inbox/system-file.test.ts`
- QINB.30: `inbox/widget/tokens.test.ts`, `inbox/widget/service.test.ts`
- QINB.31: `inbox/widget/routes.test.ts`
- QINB.32: `procedures/inbox-channels-2.test.ts`
- QINB.33: `isolation/inbox.test.ts` (`TINB2 attack` 1 to 17), `isolation-jobs/inbox.ts`, `packages/permissions/test/matrix/part-36.test.ts`; `autobuild/reports/TINB2S12.review.md`
- QINB.34: `git diff --stat origin/main -- e2e` is empty; ported files in `THIRD_PARTY.md`. **Open:** the `autobuild/UI_DEFERRED.md` lines are TINB2S14's work.
- QINB.35: `inbox/leads-channels.test.ts`, `inbox/whatsapp/leads.test.ts`. Limit: WhatsApp and email join only where a channel proved a common key (review repair F-1 in `docs/DECISIONS.md`).
- QINB.36: `inbox/email/ownership.test.ts`, `procedures/inbox-channels-2.test.ts`, `TINB2 attack` 7 and 13
- QINB.37: `packages/db/test/inbox-routes-2.test.ts`, `inbox/hooks-timing.test.ts`
- QINB.38: `inbox/reconcile.test.ts`, `inbox/email/poll.test.ts`, `packages/db/test/inbox-routes-2.test.ts`
- QINB.39: `inbox/kpi.test.ts`

## Reuse decisions

Lines of `docs/DECISIONS.md` (`grep -n 'TINB2S.*reuse existing' docs/DECISIONS.md`), 17 in all:

- 5929 TINB2S15a: `inbox_route_*` functions, `billing_stage`, the reconcile
- 5931 TINB2S15b: test hook and channel secret box
- 5934 TINB2S16: `sendEmail`, the email poll, `inbox_route_claim`
- 5945 TINB2S02: `callConnector` and the outgoing-call gate
- 5946 TINB2S02: `normalizeContentType`, `MAX_ATTACHMENT_BYTES`
- 5951 TINB2S03: `defineConnector`, `callConnector`, the connection secret box
- 5959 TINB2S04: channel store, `stageInbound`, `resolveLead`, the `inbox.send` job
- 5960 TINB2S04: `optionsAsText`, the connector's `readBody`
- 5967 TINB2S05: channel store, `stageInbound`, `resolveLead`, the connector transport
- 5968 TINB2S05: `connectorSendFailure`, the test fake's `graphTransport`
- 5974 TINB2S06: the inbox-hooks route, `inbox_route_find`, `stageInbound`, `signals.ts`
- 5980 TINB2S07: channel capabilities, `inbox.send` gates, `queueOutbound`
- 5986 TINB2S08a: object store, `files/detect.ts`, `files.scan`, the attachment claim
- 5991 TINB2S08b: connector transport, `storeSystemAttachment`, `files.download`
- 5997 TINB2S09: `countRequest`, the channel secret box, the channel store and route claim
- 6005 TINB2S18: the signed upload flow
- 6011 TINB2S10: `inbox.channels.*`, the channel store, T08A's connections

Deviations:
- The page's defect is reported, not repaired, and is not in `docs/security/findings.json`: it is an accessibility defect, not a security one.
- K3 and K4 were each run a second time, for the reasons above. Every run is in `docs/KPI_LOG.md`.
- Two lines were added to `docs/DECISIONS.md`. No test, check or limit was changed, and no protected path was touched.
- Rule 14: nothing generic was built, so nothing was searched for.

Skipped: none of this step's checks. The live Meta check is not part of this step and was not run.
