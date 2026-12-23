# Review of TWS18S11b

No code was changed. One problem was found, repaired and tested, then taken out again because this step's gate cannot hold a code change (see below). It is open.

## Found

### 1. SHOULD, open: a `repeat` takes the kept ticket away from other words

`packages/server/src/sites/door/browser/ticket.ts`, `send`, the branch `confirm` with `repeat: true`: `held = {...}` is unconditional. At a `usedBy: 'door'` endpoint:

1. the answer to "one" is lost; "one" is pressed again and is on its way;
2. "two" is pressed and gets a ticket of its own, which is now the kept one;
3. the `repeat` for "one" overwrites it; the answer to "two" is lost or a 5xx;
4. "two" pressed again finds the ticket of "one", fetches a fresh one, and is noted twice.

New in this step (before it, that place was only written with a ticket for the same words). It needs two lost answers and changed words in between, and no endpoint uses the script yet.

The repair and its test, which was red without it (`[one, two, two]`) and green with it (browser.test.ts 27 of 27, lint and typecheck ok):

```diff
diff --git a/packages/server/src/sites/door/browser/ticket.ts b/packages/server/src/sites/door/browser/ticket.ts
index ab524497a..2bfc2efc4 100644
--- a/packages/server/src/sites/door/browser/ticket.ts
+++ b/packages/server/src/sites/door/browser/ticket.ts
@@ -148,11 +148,12 @@ export function doorClient(options: {
         if (code === 'confirm' && answer.repeat) {
           // The ticket was used: what it was for may be done or not. The one of the answer is for
           // the same thing, so these words may go out with it now or at the next press.
-          held = { text: answer.ticket, at: now(), sent: words, ready: true };
+          ticket = { text: answer.ticket, at: now(), sent: words, ready: true };
+          // Other words pressed meanwhile keep theirs: with another they could be noted twice.
+          if ((held?.sent ?? words) === words) held = ticket;
           if (repeated) return { state: 'refused', code };
           repeated = true;
           proof = undefined;
-          ticket = held;
           continue;
         }
         if (code === 'confirm' && !confirmed) {
diff --git a/packages/server/test/sites/door/browser.test.ts b/packages/server/test/sites/door/browser.test.ts
index 2ca791d7a..ec483e3b8 100644
--- a/packages/server/test/sites/door/browser.test.ts
+++ b/packages/server/test/sites/door/browser.test.ts
@@ -337,6 +337,20 @@ describe('at an endpoint whose tickets the door uses up', () => {
     expect(kept.toSorted()).toEqual(['five', 'four', 'one', 'three', 'two']);
     expect(page.log.filter((what) => what === 'confirm')).toEqual([]);
   });
+
+  it('a repeat of the first words leaves the ticket of other words sent meanwhile alone', async () => {
+    const page = newPage(door());
+    page.lose = ['sending'];
+    await expect(page.client.send(words('one'))).rejects.toThrow('Failed to fetch');
+    // `two` is pressed while `one` is out again, and is noted without its answer.
+    const again = page.client.send(words('one'));
+    page.answer = () => new Response(null, { status: 503 });
+    const two = page.client.send(words('two'));
+    for (const answer of await Promise.all([again, two])) expect(response(answer).status).toBe(503);
+    page.answer = undefined;
+    response(await page.client.send(words('two')));
+    expect(page.kept().map(([message]) => message)).toEqual(['one', 'two']);
+  });
 });
 
 describe('the ordinary way', () => {
```

Why it is not in the tree: the gate runs `tws18-checks.mjs verified TWS18S11`, which wants the code of TWS18S11's full verify, or a new record whose `Verify:` line stands in `TWS18S11.md` or `TWS18S11.review.md`. Neither is this review's own report (rule 11), so any code change here turns the gate red. I had started a new full verify; it was stopped, and the code and `TWS18S11.verify.json` were put back as committed.

What is needed: apply the diff in the next step that runs a full verify of its own. TWS18S13b moves this file, but its brief says "not a line of its behaviour changes", so the brief needs a line for it, or another step takes it.

### 2. NOTE, admitted: `command` of an expired ticket has no age limit

An expired ticket hands its `command` on however old it is, while `command_log` forgets after 14 days. A page sent again later than that is noted again. The line in DECISIONS "14 days, longer than any ticket" is true of a ticket, not of a `command`.

Both are in one new line at the end of `docs/DECISIONS.md`.

## Checked and found right

- Ticket: `command` and `door` are inside the signature; another site, tenant, endpoint, key or an altered text gives a fresh ticket without the old `command`; the 2 seconds are spared only when `command` differs from the id.
- `openDoor`: `door_use` is the last statement, after lane and site; it shares the 1.5 s; the SQL function keeps a use longer than the ticket holds.
- Rules: a rule without a line, with another `usedBy`, or a caller without a table is a `TypeError`, before anything is read.
- Tests: the drivers use the real tables and count rows; the changed old cases match the brief's table and the further ones the TWS18S11 report names; none was loosened.
- No copied file, so no row for `THIRD_PARTY.md`; no frozen contract file changed.

## Commands, on the final code

- `tws18-checks.mjs verified TWS18S11`, `scope`, `kept`, `kpi KWS9`: ok. `tests ...` of the brief: 10 files, 175 passed.
- `pnpm test packages/server/test/isolation/sites-door.test.ts`: 9 passed.
- `verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0.
- `KWS_STEP=TWS18S11 ... --only KWS9 --gate`: exit 0, target met (it wrote `autobuild/kpi.json` and a row in `docs/KPI_LOG.md`).
- Full `pnpm verify`: not run to its end; `autobuild/steps/TWS18-verify.md` asks for none when nothing outside `autobuild/` and `docs/` changes. The record is TWS18S11's run.
