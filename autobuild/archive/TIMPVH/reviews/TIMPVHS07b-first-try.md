STATUS: BLOCKED

F1 is real, but its ordered repair fails 37 tests of `packages/server/test/connectors/oauth-golden.test.ts`, a test of `main` that finishes sign-in states without the second box. The brief says not to change such a test and to stop here. F1 is therefore **not** repaired in the tree. F2 is repaired and F3 was repaired by S07; both are proved below.

## Findings

Finding F1: NOT repaired, blocked by `packages/server/test/connectors/oauth-golden.test.ts` · O12 "between the start and the finish, the second box taken out" (in the patch below, not in the tree) · before: `expected [ { …(6) } ] to deeply equal []`, the one received being `/token` on `second.timpvhs03.example.test`
Finding F2: repaired · V03 "refused definitions" (`account.test.ts`) · before: `expected [Function] to throw an error`
Finding F3: repaired · V02 "a value in a form that cannot be cleaned is no value, but a token answer is cleaned of it" (`account.test.ts`), repair of S07, commit 937589f6f4 · before (S07's rule taken out): `abcdefgh%: expected { ok: true, status: 200, …(2) } to match object { ok: false, …(2) }`, and with only `&` let through the same for `abcdefgh&`

### F1: what blocks it

- The fault is proved. With the second box taken out and the connection made again under its id with another connector, the first vendor's code is posted to the second vendor's `/token`. O04 `none` and "a box that names no connection" also answered `ok` where the ruling wants `oauth_state_invalid`.
- The ordered repair (`targetFits` false for `null` and for a box without `connectionId`, every connector) makes these three pass.
- `oauth-golden.test.ts` is the same as in `main`. Its helper `withState` (line 435) stores a state with the first box only, and `oauth-golden.json` expects `ok` and the other later outcomes for it. With the repair 37 of its tests fail: one of `oauthForward`, 24 of `finishOAuthFlow`, 12 of "both hops". All end in `oauth_state_invalid` before the token call. No other test of `main` failed in the run named below.
- The code cannot tell the golden test's state from a stripped one: both have only the first box. So no repair that refuses every state without the box can leave this test unchanged.

What would unblock it, for a ruling:

1. Let `withState` seal the second box as the start does. This is the smallest change and leaves `oauth-golden.json` and every assertion as they are. **Tried** on a temporary copy, now deleted, together with the patch: the copy, `account-oauth.test.ts` and `account.test.ts`, 307 tests, 307 passed.
2. Or keep the allowance and record F1 as open. The review's other form, an end date in the code, would fail the same 37 tests from that date on.

The change to `withState`, in place of its `oauth_state_put` call:

```ts
const connectionId = connections[connector] as string;
await platformApi().oauth_state_put(hash, ws.tenantId, connectionId, {
  ...sealed,
  connection: sealSecrets(ws.tenantId, `${oauthStateOwner(hash)}:connection`, {
    connectionId,
    connector,
  }),
});
```

The repair and its tests, ready to apply. One further O04 test of S07 changes with it: "a connector that is gone" answers `oauth_state_invalid` instead of `oauth_off` for a state without the box, since the ruling says every connector.

```diff
diff --git a/packages/server/src/connectors/oauth/callback.ts b/packages/server/src/connectors/oauth/callback.ts
index 8226456af6..d25b66dead 100644
--- a/packages/server/src/connectors/oauth/callback.ts
+++ b/packages/server/src/connectors/oauth/callback.ts
@@ -31,7 +31,7 @@ import type { HostInfo } from '../../middleware/context.ts';
 import { stageRefusal } from '../../middleware/rpc.ts';
 import { authenticate } from '../../middleware/session.ts';
 import { runtimeReader } from '../../middleware/tenant-state.ts';
-import { getConnector, hostsForm, oauthFeaturesOn, oauthFlowUsable } from '../registry.ts';
+import { getConnector, oauthFeaturesOn, oauthFlowUsable } from '../registry.ts';
 import { openSecrets, type SecretBox, SecretsUnavailableError } from '../secret-box.ts';
 import {
   ConnectionInputError,
@@ -266,17 +266,14 @@ async function finisherOf(
 
 /**
  * Whether the connection as it is now is the one the state was opened for: the same id, the same
- * connector, and for account hosts the same two hosts, which its row must still fit. A state from
- * before the second box (`null`), and one whose box names no connection, is good for a connector with
- * fixed hosts only.
+ * connector, and for account hosts the same two hosts, which its row must still fit. A state without
+ * the second box (`null`), or whose box lacks one of these, is good for no connector.
  */
 function targetFits(target: Record<string, string> | null, row: ConnectionRow): boolean {
+  if (target?.connectionId !== row.id) return false;
   const def = getConnector(row.connector);
-  if (target?.connectionId !== undefined) {
-    if (target.connectionId !== row.id) return false;
-  } else if (def !== undefined && hostsForm(def).form === 'account') return false;
   // A connector gone from the registry gets no token call either: `oauth_off`.
-  if (target === null || def === undefined) return true;
+  if (def === undefined) return true;
   try {
     return Object.entries(signInTarget(row, def)).every(([name, value]) => target[name] === value);
   } catch (error) {
diff --git a/packages/server/test/connectors/account-oauth.test.ts b/packages/server/test/connectors/account-oauth.test.ts
index ff9bed5436..abc8c1e554 100644
--- a/packages/server/test/connectors/account-oauth.test.ts
+++ b/packages/server/test/connectors/account-oauth.test.ts
@@ -721,7 +721,7 @@ describe('the start and the finish', () => {
     expect(await call(id)).toMatchObject({ ok: true });
   });
 
-  it('O04: a state of before the second box is good for fixed hosts only; a box that does not open is refused', async () => {
+  it('O04: a state without the second box, or with one that does not open or lacks a member, is refused for fixed hosts too', async () => {
     const setBox = (state: string, sql: string, more: readonly unknown[] = []) =>
       withConn('migrator', 'platform', (c) =>
         c.query(
@@ -741,10 +741,9 @@ describe('the start and the finish', () => {
     type Change = (state: string) => Promise<unknown>;
     const cases: [string, Pick<Account, 'def' | 'settings'>, Change, string][] = [];
     for (const account of [{ def: firstDef, settings: {} }, region('eu')]) {
-      const fixed = account.def === firstDef;
       const { key } = account.def;
       cases.push(
-        ['none', account, (s) => setBox(s, without), fixed ? 'ok' : 'oauth_state_invalid'],
+        ['none', account, (s) => setBox(s, without), 'oauth_state_invalid'],
         ...['null', '{}', '"x"', JSON.stringify(foreign.connection)].map(
           (box): (typeof cases)[number] => [
             box.slice(0, 12),
@@ -758,7 +757,7 @@ describe('the start and the finish', () => {
           'the connector alone',
           account,
           (s) => setBox(s, replaced, [sealed(s, { connector: key })]),
-          fixed ? 'ok' : 'oauth_state_invalid',
+          'oauth_state_invalid',
         ],
       );
     }
@@ -796,10 +795,10 @@ describe('the start and the finish', () => {
     }
   });
 
-  it('O04: a box that names no connection is good for fixed hosts only', async () => {
+  it('O04: a box that names no connection is refused, for fixed hosts too', async () => {
     const { eu } = REGIONS;
     for (const [account, target, outcome] of [
-      [{ def: firstDef, settings: {} }, {}, 'ok'],
+      [{ def: firstDef, settings: {} }, {}, 'oauth_state_invalid'],
       [region('eu'), { apiHost: eu.api, oauthHost: eu.oauth }, 'oauth_state_invalid'],
     ] as const) {
       const { url, state } = await ws.startSignIn(await make(account));
@@ -854,7 +853,7 @@ describe('the start and the finish', () => {
     expect(asked()).toEqual([]);
   }, 20_000);
 
-  it('O04: a connector that is gone answers oauth_off, also for a state of before the second box', async () => {
+  it('O04: a connector that is gone answers oauth_off, and a state without the second box oauth_state_invalid', async () => {
     for (const account of [region('eu'), { def: firstDef, settings: {} }]) {
       for (const without of [false, true]) {
         const id = await make(account);
@@ -867,7 +866,9 @@ describe('the start and the finish', () => {
           );
         }
         await ws.changeRow(id, { connector: 'timpvhs07_gone' });
-        expect(await ws.finishSignIn(state, vendor.codeFor(url))).toBe('oauth_off');
+        expect(await ws.finishSignIn(state, vendor.codeFor(url))).toBe(
+          without ? 'oauth_state_invalid' : 'oauth_off',
+        );
         expect(asked()).toEqual([]);
       }
     }
@@ -1597,6 +1598,29 @@ describe('a connection removed and made again under its id', () => {
     }
   });
 
+  it('O12: between the start and the finish, the second box taken out: oauth_state_invalid, and no token call', async () => {
+    for (const def of [secondDef, secondCcDef]) {
+      const id = await make(first);
+      const { url, state } = await ws.startSignIn(id);
+      // As a state opened before the second box was, or as a writer of the table can make one.
+      const changed = await withConn('migrator', 'platform', (c) =>
+        c.query(
+          `update platform.oauth_states set code_verifier_box = code_verifier_box - 'connection'
+            where state_hash = $1 returning state_hash`,
+          [stateHash(state)],
+        ),
+      );
+      expect(changed).toHaveLength(1);
+      await swap(id, def);
+      const outcome = await ws.finishSignIn(state, vendor.codeFor(url));
+      // The first vendor's code and the verifier go to no second vendor.
+      notSecond();
+      expect(outcome, def.key).toBe('oauth_state_invalid');
+      expect(vendor.asked).toEqual([]);
+      expect(await stored(id)).toEqual(NOTHING);
+    }
+  });
+
   it('O12: while the vendor answers: oauth_state_invalid, and nothing is stored', async () => {
     for (const def of [secondDef, secondCcDef]) {
       const id = await make(first);
```

If F1 is ruled in, its `- TIMPVHS07b:` line must name the accepted cost: a sign-in opened before the deploy and finished after it ends once in `oauth_state_invalid` and is started again. The S03 and S07 lines that call such states "good for fixed hosts only" are then superseded.

### F2: what changed

`platformSecretsIssue` (`registry.ts`) refuses an entry of `hosts.fixed` that is not `isExactHost`, now exported by `account.ts`. V03 tries a wildcard, `*`, a name without a dot and capitals, each alone, first and last in the list. It also accepts two full names, and a wildcard without `platformSecrets`.

### F3: what was added

S07 refuses `%` and `&` anywhere in a value. V02 had them only in the middle, so `abcdefgh%` and `abcdefgh&` were added. No product code changed.

## Done when

- **Every finding has its line; each repaired one has a test that failed before.** Lines: yes. F1 is not repaired: **does not hold**.
- **All 67 cases and the added ones pass, none skipped, tests of `main` unchanged.** Holds for the tree as it stands. `pnpm exec vitest run` over `packages/server/test/connectors`, `isolation/oauth.test.ts`, `isolation/account-hosts.test.ts`, `procedures/connections-oauth.test.ts`, `packages/server-admin/test/connector-types` and `intake/sources/read-error.test.ts`: 32 files, 992 tests passed, 0 failed, 0 skipped. This is also the run F1's repair was tried in. No case id was added; V03's description names the new refusal.
- **Only files of this track.** `git status --short`: `account.ts`, `registry.ts`, `account.test.ts`, `account-cases.ts`, `docs/DECISIONS.md`, this report. `autobuild/state.json` was modified before the step began and is not mine.
- **A `- TIMPVHS07b:` line per repair.** One, for F2, at the end of the TIMPVH section. F3 has S07's line.
- **The three phases.** `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each. `pnpm exec tsc --noEmit -p .tmp/timpvh-ts.json` over the seven test files: exit 0.
- **One full verify.** **Not run**, though F2 changed product code, so there is no `Verify:` line. Either ruling on F1 comes first, and applying the repair changes `packages` and would void the run. If F1 stays open instead, the full verify is still owed for F2.

Deviations:
- F1 was taken out of the tree again so that no red state is left; its patch is above.
- The full verify was not run, for the reason above.

Skipped: none (no live check in this step).

Rule 14: no search made; this is the platform's own registry and sign-in.
