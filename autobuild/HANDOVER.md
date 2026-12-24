# TWS18: hand-over, 24 December 2026, 07:40 UTC

Chain A's account pauses until 29 December. The check-in of the old session is off. Whoever takes the track over: the board says who holds it; one session on this branch only.

**To go on:** a checkout of `claude/final-build-tws18` with full history (`git fetch --unshallow origin`; `frozen.mjs --reviewed` fails in a shallow clone), `pnpm install`, `pg_ctlcluster 16 main start`, `pnpm db:setup`, `pnpm db:migrate`, `node autobuild/ab.mjs takeover`, `node autobuild/ab.mjs resume`, `node autobuild/ab.mjs next`. Procedures: autobuild/PLAN_REVIEW.md, "Replan for order 41" and what stands after it. Delete this file at closing.

**Where it stands:** the binding spec is the repaired one (order 41; merged with TWS7 up to ff1486ad). Done and reviewed, all pushed: the first build (S01 to S07b, with a Fable review of the old door) and of the rebuild S08 (runner), S09 (`platform.door_marks`, 4578, `door-clean`), S10 (`countDoor`; TWS9 has the commit 6c3259f71), S11b (one ticket, one endpoint, once), S12 (WebAssembly of the pictures), S13 (KWS9 (d) and (e), first method).

**Left:** S13c (next), S13b (move of ticket.ts to @erp/site, with the open finding of S11b's review), S14 (Fable review of the rebuilt door; read the usage first, procedure 1), S14b (repairs), S15 (documents), S16 (acceptance), then closing as CHAIN.md step 6. TWS18 lands only after TWS7.

**The open question, KWS9 (e)**, sign-in under a flood of the door, at most 1.05 times the time without: the first method passed or missed by chance (its five readings: 0.95 to 1.12 for "code entered"), so its pass in autobuild/kpi.json (0.887 / 0.951) **counts for nothing**. The better method of S13a, unreviewed, is saved in autobuild/failed/TWS18S13a.patch with its report; the raw sign-in times are autobuild/reports/TWS18S13a.signins.json.gz. Its one counted run: code asked for 1.025 (0.996 to 1.051), code entered 1.060 (1.032 to 1.091; 13.3 ms over 12.6 ms): "not measured", and by its figure over the target. S13c settles it. A run takes 50 to 70 minutes alone on the machine.

**For the closing message:** `max_attempts` is 2, not CHAIN.md's 4, because a third attempt goes to Fable (COORDINATION.md section 13); TWS8's rule of 30 an hour marks 15 of 20 people without script even without robots (chain D knows, order 50); pictures need an instance of 1 GB; `/api/health` with `doorState()` and `GET /_s/ticket` behind a limiter are TWS1's; TWS1 and TWS8 must let the header `x-door` reach the browser and must not send `no-referrer` on pages with a form.
