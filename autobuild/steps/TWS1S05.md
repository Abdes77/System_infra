# TWS1S05 · The seams: outcomes, visitor, pick, loaders, register

## Outcome

The tracks that come after can record what a visit led to, say who the visitor is, choose a version and fill a part with data without touching a file of this track; and every process that needs these seams loads the same set, from one file.

## Read

- autobuild/SPEC.md, "Where the track starts" from `outcomes.ts` to `pick.ts` (the three code blocks are the contract, word for word), Q45.104, "What a stranger causes leaves only ids"
- docs/design/part-45.md, the paragraph "A deleted record" at the end of section 4
- packages/server/src/sites/serve.ts, host.ts, index.ts (S03); packages/db/migrations/tenant/4506_site_outcomes.sql (S02); `writeEvent` in packages/db/src/write-path.ts
- docs/HOWTO.md: "Add a job", "React to an event"; `git grep -n "topic: 'record.deleted'" packages/records/src`; packages/server/src/jobs/index.ts; `createApp` in packages/server/src/app.ts; packages/server/test/isolation-jobs/README.md

## Owns

- packages/server/src/sites/outcomes.ts, visitor.ts, pick.ts, loaders.ts, register.ts, testing.ts, erase.ts, jobs.ts (new), index.ts (exports)
- packages/server/src/jobs/index.ts and packages/server/src/app.ts: one line each that calls `registerSites()` (and the job)
- S04 and S05 both add to `packages/server/src/sites/index.ts` and `packages/server/test/isolation/sites.test.ts`: they run one after the other, the second keeps what the first wrote.
- packages/server/test/sites/outcomes.test.ts, visitor.test.ts, seams.test.ts, register.test.ts (new); packages/server/test/isolation/sites.test.ts (append); packages/server/test/isolation-jobs/sites.ts (new); docs/DECISIONS.md (end)

## Do not change

apps/client, packages/egress, packages/knowledge, packages/server/src/knowledge, packages/server/src/middleware/stage.ts, anything under tools/checks that is not named under "Owns"

## Interfaces

Copy the signatures of the spec exactly. Use nothing of the tracks TWS7 and TWS18.

```ts
// visitor.ts, beside the spec's own
export function cutLanding(address: string | null): string | null;                 // path and utm_* values, at most 2,000 characters
export type ClearVisitor = (tx: TenantWriteTx, who: { siteId: string; visitorId: string; all: boolean }) => Promise<void>;
export function onConsentBack(key: string, clear: ClearVisitor): void;             // a key given twice: TypeError
// erase.ts
export type ErasePerson = (tx: TenantWriteTx, typeId: string, recordId: string) => Promise<void>;
export function onSitePersonErased(key: string, erase: ErasePerson): void;
export function eraseSitePerson(tx: TenantWriteTx, typeId: string, recordId: string): Promise<void>;
// loaders.ts
export interface SiteSectionRef { id: string; part: string; variant: string; content: unknown; facts: readonly string[] }
export interface SiteLoader { live: boolean; load(site: LiveSite, section: SiteSectionRef, language: string): Promise<unknown> }
export function registerSiteLoader(key: string, loader: SiteLoader): void;
export function siteLoader(key: string): SiteLoader | null;
// register.ts
export function registerSites(): void;
export function siteSeamKeys(): string[];                                          // sorted
// testing.ts
export function fakeVisitors(): { add(siteId: string, visitorId: string): Promise<void>; takeBack(db: TenantDb, who: { siteId: string; visitorId: string; all: boolean }): Promise<void>; restore(): void };
```

Where the spec's block types one of these names, the spec wins and the report says so.

1. **outcomes.ts.** `recordSiteOutcome` runs in the caller's transaction, asks `visitorNow` first and stores what it gives back. One row for each (`via`, `sourceId`): sent twice, `{ id, repeated: true }` with the first id, no second event, nothing overwritten. For `kind: 'lead'` the lead pair is the record itself, set at once: events `site.outcome.recorded { id }` and `site.outcome.lead { id }`. `changeSiteOutcome` changes only what is named, under a lock on the row, and refuses what makes no sense (an amount without a currency known, a consent other than `denied`): `lead` set for the first time gives `site.outcome.lead`, any real change gives `site.outcome.changed { id }`, a change that alters nothing gives no event. `customer: null` empties the three customer fields. Events by `writeEvent(tx, …)`; payloads hold the id alone.
2. **visitor.ts.** Until `setVisitorReader`: everybody is `null`. `visitorNow` until `setVisitorNow`: no `visitorId` → landing cut to path and `utm_*` values, consent as given but never `granted`; a `visitorId` all the same → `{ null, null, 'denied' }`. The function that cuts a landing address is exported once (`cutLanding`) and used everywhere. `onConsentBack(key, clear)` refuses a key given twice; `consentTakenBack` runs the whole list in the order of the keys, in the one transaction, and one that fails fails all. Its first line is `outcomes`: consent `denied`, landing cut; with `all` landing and `visitor_id` empty; for this site's rows of this visitor only.
3. **pick.ts.** Default: the live version with `keep: true`. **loaders.ts:** a key given twice is a `TypeError`. `SiteSectionRef` is written here; S08a1 proves by a type test that the section of `@erp/site` is the same.
4. **erase.ts**: `eraseSitePerson(tx, typeId, recordId)` runs a list (`onSitePersonErased(key, erase)`) in the order of the keys; first line `outcomes`: visitor, landing and the record's ids emptied where the record or the lead is this person. Track T12I calls it, TWS8, TWS3 and TWS10 add a line each.
5. **A deleted record.** Job `sites.forget` (queue `automation`, feature `core`, on the event `record.deleted`, payload `{ typeId, id, version }`): empties `record_id` with `type_id`, or the lead pair, of its outcomes; counts and amounts stay. It answers at once when the tenant has no outcome of the record. It runs also when `sites.core` is off.
6. **register.ts**: `registerSites(): void`, safe to call twice, is the only place that sets readers and adds list lines; later tracks add a line there. `siteSeamKeys(): string[]` names what is registered (`loader:<key>`, `consent:<key>`, `erase:<key>`, `visitor`, `picker`). It is called in `createApp` (so `apps/client` has it) and in `registerServerJobs` (the job runner: apps/worker and the cron route).
7. **testing.ts**: `fakeVisitors()`, a stand-in of the visitor's row with lock, consent and withdrawal, on a table of the test's own or in memory with a real lock on the outcome's site row; it sets reader and check, throws where `refusalApplies()`. Two tests of the repository read the sources: **no file of packages/server/src imports a `…/testing.ts`** (packages/server/test/workflows/integrate.test.ts), so neither index.ts nor register.ts names it and tests import it by its path; and only test code imports `@erp/db/testing` (packages/db/test/tenant/seams.test.ts; `src/sites/testing.ts` does not count as such), so it does without.

**The comparison of the processes, said openly.** `apps/site` does not exist before S08b. `register.test.ts` holds the list of processes as data, each started as a child process of its own that prints `siteSeamKeys()`: `apps/client` (importing its `server/hosted.ts`) and the job runner (`registerServerJobs()`). It proves that both print the same keys and that the list is not empty, and it **fails as soon as a folder `apps/site` exists that the list does not name**. S08b adds that line. Until then nobody may say the site app is covered.

## Done when

- `pnpm test packages/server/test/sites/outcomes.test.ts` passes: every `kind` and `via`; the same source eight times at once: one row, one event of each kind; two forms of one lead: two rows; each change and each no-change with its events; payload and audit hold no address, name, visitor or amount.
- `pnpm test packages/server/test/sites/visitor.test.ts packages/server/test/sites/seams.test.ts` passes: the defaults; with `fakeVisitors` consent taken back at the same moment as an outcome is written, 50 rounds: never a row with `granted` or a visitor afterwards; a second key refused; a failing line leaves everything as it was; the order of the keys.
- `pnpm test packages/server/test/sites/register.test.ts` passes, with a made-up third process that lacks a key: red.
- `pnpm test packages/server/test/jobs/registry.test.ts packages/server/test/record-jobs packages/server/test/files/seams.test.ts packages/server/test/isolation/part-03.test.ts packages/server/test/workflows/integrate.test.ts packages/server/test/workflows/triggers.test.ts packages/db/test/tenant/seams.test.ts packages/server/test/portal/containment.test.ts` passes: every deleted record now wakes one job more, and these run or count what a deletion wakes.
- `pnpm test packages/server/test/isolation/sites.test.ts packages/server/test/isolation/jobs.test.ts` passes: the job, the erasure and the withdrawal for A leave B's rows alone, also with B's ids.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` pass; docs/DECISIONS.md has the lines below; the report has `Verify: exit 0`.

## Lines for docs/DECISIONS.md

- `eraseSitePerson` is a list here, because the design names it and no spec builds it.
- `sites.forget` runs under `core`: rows of a site that was switched off must be emptied too.

## For the reviewer

You did not see the work and try to break it. Look for a personal value that ends in an audit row, an event, a log line or an error; for a consent that is taken back while an outcome is written; for a seam that one process has and another lacks. When you change nothing outside autobuild/ and docs/, run no full verify; when you do, run it as below and put the new `Verify:` line in your review report as well.

## Proving it

- `pg_ctlcluster 16 main start` before any database command. Fixtures are made-up people and companies under `.example.test`. A test that makes a staff member ends with `afterAll(removeSupportStaff)` (packages/server/test/support/staff-member.ts).
- One full `pnpm verify` to its end when all code is final. It lasts 12 to 30 minutes, so in the background: `mkdir -p .tmp; nohup setsid sh -c 'pnpm verify; echo "VERIFY EXIT $?"' > .tmp/verify-TWS1S05.out 2>&1 &`, then repeat `timeout 580 sh -c 'until grep -q "^VERIFY EXIT" .tmp/verify-TWS1S05.out; do sleep 10; done'; tail -n 40 .tmp/verify-TWS1S05.out`. The report carries the line `Verify: exit 0 in <n> s`, at the start of a line and only when it is true; the gate asks for it. Code changed afterwards: run it again.
- Red now and then in a loaded full run and not yours: hosting.test.ts case 1, request-path 'a locked tenant answers 402', ai-eval/builder, schedule/calendly-sync, auth/signin-pending, tools/kpi/test/kpi.test.ts 'runSuite'. Run such a file alone, name it in the report, run the full verify again. Never loosen, skip or raise a test, a check or a limit.
- docs/DECISIONS.md: only new lines at its end, each beginning `- TWS1S05: `. The report says under `Used:` which existing code or installed package each thing rests on, and under `For the chain session:` whatever other tracks must know.

## Out of scope

The real visitor, consent and picker (TWS3, TWS6), the risk check `setRiskCheck` (S07, in store.ts), rendering (S08a1).
