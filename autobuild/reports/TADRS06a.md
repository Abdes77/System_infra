STATUS: DONE

TADRS06a, the door's one edit: the stand-in for the platforms gets a third argument `{ asPage }`, and `ADS_APP_RATE` is exported. The first version from the handoff was held against the brief and found complete; added now: the line in `docs/DECISIONS.md`, the checks and this report. The run of the packages is started after this report; the track session adds its line (TADR-common, section 3).

## Done when

- New cases in `fake.test.ts`, block "the third argument: as whom it would be sent": null at `sendWire`, `sendDiscovery`, `sendManager` and the Page's id at `sendWireAsPage`; for every sample of `requests.ts` (with its first swapped form, at Meta also as a Page call) outcomes, requests the fake got and alarms are equal with a fake that reads the argument and one that does not; refused Page calls never reach the fake; `at` holds no secret placeholder and nothing but the id; a fake that writes into `at` changes nothing for the next request. Passed in the `quick` run below.
- `git diff` of `src` has no line that decides or sends: whole diff under `Diff:`. The only changed call is in `page.ts`, where `fakeAnswer` gets the id that was checked before.
- `node autobuild/steps/tadr-checks.mjs quick packages/server/test/advertising/transport packages/server/test/connectors`: 48 files, 2406 tests passed, "tadr-checks quick: ok" (typecheck, lint and check within).
- `node autobuild/steps/tadr-checks.mjs scope TADRS06a`: "tadr-checks scope: ok".
- `node autobuild/steps/tadr-checks.mjs free`: "tadr-checks free: ok".
- `node autobuild/steps/tadr-checks.mjs start TADRS06a packages`: started after this report.

Rule 14: nothing generic in this step

Provides:
- `interface FakeAt { asPage: string | null }` (type, from `advertising/transport/index.ts`)
- `setFakeWire(fake: ((platform: AdsPlatform, request: WireRequest, at: FakeAt) => Promise<SendAnswer>) | null): void`
- `fakeAnswer(platform: BuiltAdsPlatform, request: WireRequest, at?: FakeAt): Promise<SendAnswer> | null` (`transport/fake.ts`; left out: `{ asPage: null }`)
- `ADS_APP_RATE: Readonly<Record<BuiltAdsPlatform, number>>`, from `advertising/transport/index.ts` and from `packages/server/src/index.ts`

Beside TADS: `connected.ts` is not edited (its call of `fakeAnswer` takes the default), so `closedFor` and the lines around it are untouched and there is nothing to join.

Deviations: `connected.ts`, `managed.ts` and `discovery.ts` are not edited, although the brief lists them under "Owns" for a call of `fakeAnswer`: the default argument gives every caller but the Page's null (line in `docs/DECISIONS.md`).

Shared types changed: none (only additions)

For the screens: none

Skipped: none

Diff:

```diff
diff --git a/packages/server/src/advertising/transport/fake.ts b/packages/server/src/advertising/transport/fake.ts
index bbf3834d9c..348c3ee801 100644
--- a/packages/server/src/advertising/transport/fake.ts
+++ b/packages/server/src/advertising/transport/fake.ts
@@ -13,7 +13,12 @@ import {
 } from './platforms.ts';
 import type { AdsPlatform, WireRequest } from './wire-types.ts';
 
-type FakeWire = (platform: AdsPlatform, request: WireRequest) => Promise<SendAnswer>;
+/** As whom the door would have sent it. Never a token, never a secret. */
+export interface FakeAt {
+  asPage: string | null;
+}
+
+type FakeWire = (platform: AdsPlatform, request: WireRequest, at: FakeAt) => Promise<SendAnswer>;
 
 let seam: FakeWire | null = null;
 
@@ -24,7 +29,7 @@ const current = (): FakeWire | null => (inTest() ? seam : null);
 
 /** Tests: answers per request; may lose an answer after running it. */
 export function setFakeWire(
-  fake: ((platform: AdsPlatform, request: WireRequest) => Promise<SendAnswer>) | null,
+  fake: ((platform: AdsPlatform, request: WireRequest, at: FakeAt) => Promise<SendAnswer>) | null,
 ): void {
   if (!inTest()) throw new Error('setFakeWire: only with APP_ENV=test');
   seam = fake;
@@ -38,18 +43,20 @@ export function setFakeWire(
 export function fakeAnswer(
   platform: BuiltAdsPlatform,
   request: WireRequest,
+  at: FakeAt = { asPage: null },
 ): Promise<SendAnswer> | null {
   const fake = current();
-  return fake === null ? null : ask(fake, platform, request);
+  return fake === null ? null : ask(fake, platform, request, Object.freeze({ asPage: at.asPage }));
 }
 
 async function ask(
   fake: FakeWire,
   platform: BuiltAdsPlatform,
   request: WireRequest,
+  at: FakeAt,
 ): Promise<SendAnswer> {
   try {
-    return await fake(platform, request);
+    return await fake(platform, request, at);
   } catch {
     return { kind: 'lost', code: 'fake' };
   }
diff --git a/packages/server/src/advertising/transport/index.ts b/packages/server/src/advertising/transport/index.ts
index 4136efa03e..70d1fb0766 100644
--- a/packages/server/src/advertising/transport/index.ts
+++ b/packages/server/src/advertising/transport/index.ts
@@ -33,9 +33,10 @@ import type { AdsPlatform, WireRequest, WireResponse } from './wire-types.ts';
 
 export { registerPlatformStop } from './connected.ts';
 export { sendDiscovery, signedInAccounts } from './discovery.ts';
+export type { FakeAt } from './fake.ts';
 export { managerOf, platformAvailable, setFakeWire } from './fake.ts';
 export { sendManager } from './managed.ts';
-export { noteRate } from './pacing.ts';
+export { ADS_APP_RATE, noteRate } from './pacing.ts';
 
 /** Who an account is reached through. The row is TADS's `ads_accounts`; TADH takes it as a value. */
 export interface AccountRef {
diff --git a/packages/server/src/advertising/transport/page.ts b/packages/server/src/advertising/transport/page.ts
index 02709aabe9..a4160566f7 100644
--- a/packages/server/src/advertising/transport/page.ts
+++ b/packages/server/src/advertising/transport/page.ts
@@ -40,7 +40,7 @@ export async function sendAsPage(
   source: TokenSource,
   pageId: string,
 ): Promise<SendAnswer> {
-  const faked = fakeAnswer(call.platform, call.request);
+  const faked = fakeAnswer(call.platform, call.request, { asPage: pageId });
   if (faked !== null) return faked;
   const read = await exchange({ ...call, request: tokenRead(pageId), cost: 1 }, source);
   const token = await pageToken(read.answer, pageId, call);
diff --git a/packages/server/src/index.ts b/packages/server/src/index.ts
index 41a7a6a953..2e7b818886 100644
--- a/packages/server/src/index.ts
+++ b/packages/server/src/index.ts
@@ -23,6 +23,7 @@ export {
   startFundsPort,
 } from './advertising/funds/index.ts';
 export { type FundsPort, fundsPort, registerFundsPort } from './advertising/funds-port.ts';
+export { ADS_APP_RATE } from './advertising/transport/index.ts';
 export {
   allowedKindsOf,
   BUILDER_MAX_STEPS,
```

## First run of the packages, red outside the track

31 December 2026, 21:47 to 22:53 UTC: exit 1; 2,014 files and 52,335 tests passed, 3 failed, all in `packages/server-admin/test/lifecycle/archive.test.ts` ("the archive of old audit months: the copy (T11FS09)"). Known fault of the test on plain `main` from 22:00 to 24:00 UTC on the last day of a month (board order 1297); chain F's keeper repairs it. Nothing was changed for it. The run was repeated after 00:00 UTC, because the gate takes only a run that ended with exit 0.

Packages: exit 0
