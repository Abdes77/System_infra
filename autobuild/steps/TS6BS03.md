# TS6BS03 · One client for Neon's API, shared by the restore source and the coming host

**Needs track T11F in main and main merged into this branch.** If `node autobuild/steps/ts6b-checks.mjs ready-t11f` fails, stop: write
`STATUS: BLOCKED` with that one reason and change nothing. T11F brought `tools/neon-mock/server.mjs` and changed `packages/server-admin/src/restore/neon.ts`
and `source.ts`; the names below were read on its branch before it was merged. Where the merged code differs, the code wins and the difference goes under "Deviations".

**Track TS6A may still be missing** (`node autobuild/steps/ts6b-checks.mjs ready` tells). While it is, import nothing of it (no `registry.ts`, `seal.ts`, `url-scrub.ts`) and
change none of its files: `packages/db/src/{index,contract,env,migrate,tenant-db,snapshot,storage,testing,platform-api}.ts`, the root `package.json`, `.env.example`,
`tools/db/**`, `tools/accept/**`, `packages/i18n/locales/**` and the rest of the list in `autobuild/steps/ts6b-checks.mjs` (`early` fails otherwise). `docs/DECISIONS.md` gets new lines at its end only. In
`packages/db/test/write-path/exports.test.ts` add this step's own lines, each with a comment, and change no other line.

## Outcome

The HTTP part of `packages/server-admin/src/restore/neon.ts` (the checked API base, the one `call` with its key, timeout, refusal
of redirects and scrubbed errors, the endpoint host rule) lives in `packages/db/src/hosts/neon-api.ts`, and the restore source uses
it from there with exactly today's behaviour. TS6BS05 builds the Neon host on the same client, so there is one copy
(builder rule 15, "reuse before port"; `@erp/db` cannot import `@erp/server-admin`).

## Read

- packages/server-admin/src/restore/neon.ts (whole file: what moves is `NEON_API_URL`, `NEON_HOST_SUFFIX`, `NEON_ID`, `HOST_NAME`,
  `apiBase`, `isStandIn`, `inProduction`, the `.neon.tech` half of `neonHost`, `call`, and the loops of `restoreBranches` (pages), `waitReady` (with T11F's `readyWithinMs` and `RestoreSourceNotReadyError`) and `deleteBranch` (bounded waits, 423))
- packages/server-admin/test/restore/neon.test.ts and packages/server-admin/test/lifecycle/branch.test.ts (the tests that must pass unchanged); packages/server-admin/src/lifecycle/branch.ts (the exports' use of the source); packages/server-admin/src/restore/source.ts (`RestoreSourceError`, `RestoreSourceNotReadyError`)
- packages/db/package.json (`exports`); tools/checks/egress-only.mjs lines 1 to 20; tools/checks/egress-allow.json (the entry of restore/neon.ts)

## Owns

- packages/db/src/hosts/neon-api.ts, packages/db/test/hosts/neon-api.test.ts (new)
- packages/db/package.json: one line in `exports`, `"./neon-api": "./src/hosts/neon-api.ts"`; packages/db/test/write-path/exports.test.ts: the added
  line `'./neon-api'` in its list of entry points (it opens no database connection)
- packages/server-admin/src/restore/neon.ts; tools/checks/egress-allow.json (the entry moves to the new file, its reason extended by
  "and database projects (track TS6B)"; the old entry goes if the old file no longer needs it); docs/DECISIONS.md (new lines at the end)

## Do not change

- packages/server-admin/test/restore/** (they define this step: a refactor without a change of behaviour), packages/server-admin/test/lifecycle/**, packages/server/test/isolation/lifecycle.test.ts, packages/server-admin/src/lifecycle/**, packages/server-admin/test/live/**
- tools/checks/egress-only.mjs

## Interfaces

```ts
export const NEON_API_URL = 'https://console.neon.tech/api/v2';
export const NEON_HOST_SUFFIX = '.neon.tech';
export const NEON_ID: RegExp;   // ^[a-z0-9-]{1,60}$
export class NeonApiError extends Error { kind: 'config' | 'failed'; status?: number }
export interface NeonClient {
  /** True when the API base is `http` on the loopback host (the stand-in tools/neon-mock; T11F's `isStandIn`). */
  readonly local: boolean;
  call(method: 'GET' | 'POST' | 'DELETE', path: string, what: string, body?: unknown,
    accept?: readonly number[]): Promise<{ status: number; json: unknown }> }
export function neonClient(o: { apiUrl?: string; apiKey: string; fetch?: typeof fetch; callTimeoutMs?: number }): NeonClient;
/** The lower-cased host when it is a Neon endpoint host (or, with `local` and outside production, a loopback host); else null. */
export function neonEndpointHost(host: unknown, local?: boolean): string | null;
/** Every item of a paged list; `next` reads the cursor (`pagination.next` for branches, `pagination.cursor` for projects). At most 100 pages. */
export function neonPages<T>(client: NeonClient, path: string, query: Record<string, string>, what: string,
  read: (json: unknown) => { items: T[]; next?: string }): Promise<T[]>;
/** Calls `step`, then looks at the time, then sleeps, until it answers a value; after `timeoutMs` it throws `onTimeout()`, else `NeonApiError('failed')`. */
export function neonUntil<T>(what: string, o: { timeoutMs: number; pollMs: number; now(): number; sleep(ms: number): Promise<void>;
  onTimeout?: () => Error }, step: () => Promise<T | undefined>): Promise<T>;
```

Kept as they are: https only (http on `localhost` and `127.0.0.1`), no credentials, query or fragment in the base; the key only in
`Authorization`, only to the base's origin; `redirect: 'error'`; every call bounded, answer included (30 s default); a body never
reaches an error. The restore source turns `NeonApiError` into `RestoreSourceError` with today's codes and messages
(`source_unavailable` for `config`, `source_failed` for `failed`). What T11F added stays in it as it is: the branch prefix, `closeRun`, an open without a moment, `readyWithinMs` with `RestoreSourceNotReadyError`, and its own
stricter rule for a stand-in's host (`configuredAdminHost`, which needs the snapshot rule of `@erp/db`): it asks `neonEndpointHost(host)` without `local`, then that rule.

- Nothing is created at a real host and no live key is used: unset `NEON_API_KEY` in every command you run.
- A new test file that creates or migrates a database is named `*.slow.test.ts` (docs/HOWTO.md, "Add a dated table", as track T11A did), so
  `pnpm verify` stays under its limit; run it with `ERP_SLOW_TESTS=1 pnpm test <file>`. The gate runs every one of them and fails when a named file did not run.
- No message, log line, thrown error or stack carries a URL, a password or a key; an error of this code is a
  fixed sentence with ids, role names and an SQLSTATE or HTTP status at most, without `cause`.

## Tests

`neon-api.test.ts` with an injected `fetch`: the header and method, a foreign origin in `path`, a redirect, a timeout while the body
stalls, an error body with a marker that must not appear in the message or stack, an accepted status, 204, no JSON, each refused
base, `local`, `neonEndpointHost` for a Neon host, `neon.tech` itself, another host and loopback with and without `local` and in production; paging with both cursor names, a repeated and an empty cursor; `neonUntil` ending in time and by its limit.

## Done when

- `pnpm verify` exits 0: one full run to its end (about 27 minutes here: start it in the background with
  its output in `.tmp/`, wait for it), and the report has the line `Verify: exit 0 in <seconds> s`. A reviewer who changed
  anything does the same and writes that line into the review report; one who changed nothing starts it with `No changes needed.`
- `node autobuild/steps/ts6b-checks.mjs ready-t11f` and `… early` print ok
- `node autobuild/steps/ts6b-checks.mjs tests packages/db/test/hosts/neon-api.test.ts:14 packages/server-admin/test/restore/neon.test.ts packages/server-admin/test/restore/source.test.ts packages/server-admin/test/restore/imports.test.ts packages/server-admin/test/lifecycle/branch.test.ts packages/server/test/isolation/lifecycle.test.ts` prints ok, all but the first file unchanged
- `git grep -n "Bearer" packages/server-admin/src/restore packages/db/src` names the new file only
- docs/DECISIONS.md has the line `- TS6BS03: reuse existing Neon API client of the restore source (moved to @erp/db/neon-api) instead of a second one`

## Out of scope

Any new call to Neon (TS6BS05), the stand-in (TS6BS04). Rule 14: `@neondatabase/api-client` (MIT) exists and is not used: it brings
its own HTTP library, which `tools/checks/egress-only.mjs` bans; say so in the report.
