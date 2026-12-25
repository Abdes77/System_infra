# TADRS02b · [free] The recorded fixtures of all five wires, in one form

## Outcome

Each wire package writes its fixtures in a form of its own. One reader gives them all in one form, so that the speaker's check is written once for five platforms. It is proven today against the five folders that are in `main`.

## Read

- `autobuild/steps/TADR-common.md`; `C req Q41.1504`
- the heads and loaders: `packages/ads-wire-google/test/fixtures.ts`, `packages/ads-wire-microsoft/test/fixtures.ts`, `packages/ads-wire-tiktok/test/support.ts`, `packages/ads-wire-linkedin/test/fixtures.ts`, `packages/ads-wire-meta/test/conformance/{context,run}.ts`
- one `build*`, `answer*` and `error*` file of `setBudget` and `listAccounts` in each `packages/ads-wire-<platform>/test/fixtures/`

## Owns

- `PS/fixtures.ts`, `PS/fixtures.test.ts`

## Interfaces

```ts
export interface RecordedFixture {
  operation: string;
  /** '<operation>/<file>.json' */
  name: string;
  kind: 'build' | 'answer' | 'error';
  /** Whole: what the file leaves out comes from the platform's base. */
  ctx: WireContext;
  /** Bytes are a Uint8Array here. */
  input: Readonly<Record<string, unknown>>;
  /** build: as it leaves, the query in the address, the body as text or bytes. Else null. */
  request: WireRequest | null;
  /** answer, error: else null. */
  response: WireResponse | null;
  /** answer: what the wire reads. */
  value: unknown;
  /** error: as much of the WireError as the file has (message, field, outcome and wait too); at least the class and the code. */
  error: Partial<WireError> | null;
  confirmed: boolean;
}
export interface FixtureSource {
  /** The folder with one folder for each operation. */
  folder: URL;
  base: WireContext | null;
  /** Markers a platform invented (`$cursor` at Google). `$base64`, `$bytes`, `$text`, `$int` are known. */
  markers?: Readonly<Record<string, (value: unknown) => unknown>>;
  /** Folder to the operation's name in `SpeakerKit.operations`, where they differ (PS/names.ts): `createAccount` is `manager.createAccount`. */
  names?: ContractNames;
}
/** Every fixture of the folder that is one of an operation; throws with the file's name for a member nobody reads. */
export function readFixtures(source: FixtureSource): RecordedFixture[];
export const FIXTURE_SOURCES: Readonly<Record<BuiltAdsPlatform, FixtureSource>>;
```

**Settled**

- The spellings, counted on 25 December 2026: context `ctx` (Meta, Microsoft, TikTok, LinkedIn: with a base) or `context` (Google); a request's body `body`, `json` (Microsoft), `bodyText`, `bodyBase64`, bytes by marker, `query` beside the address (TikTok); a response in `response` with `body`, `bodyText`, `json`, `text`, `base64`, or as `status`, `headers`, `body` at the top (Google); the value `value`, `answer`, `expected`, or
  a whole `WireAnswer` in `result`; the source at the top or in `source`. `context.json` at LinkedIn. `{"$set": ...}` at LinkedIn is LinkedIn's own member, no marker.
- Folders that are no operation (`errors`, `leadHook`, `accountOf`, `changes`, `v26-fields.json`) are left out by a list in `FIXTURE_SOURCES`, each with a reason; a folder in neither list throws, so that a new kind of fixture is noticed. `throws*` files (Microsoft) are left out.
- **Names**: `operation` and `name` hold the contract's name (`manager.createAccount/build.json`), also where the folder is bare: Meta and Microsoft write `createAccount`, `findAccounts`, `identityState`, `requestIdentity` without `manager.`. A folder whose name fits an operation only after `names` is in the table; an entry of the table without a folder throws.
- **It imports no code of a wire.** `$cursor` of Google is text the wire writes: the *test* passes `writeCursor` of `packages/ads-wire-google/src/cursor.ts` as a marker; `FIXTURE_SOURCES.google` leaves it out and TADG2's kit gives it. A base context is read from the file where the wire keeps it in JSON, else written here with the path it was taken from.

## Done when

- `PS/fixtures.test.ts`, for each of the five wires in `main` (imported by relative path, in the test alone): every operation of `wire.operations` that has a folder; for **every** `build*` fixture of these `operation.build(ctx, input)` gives the read request (JSON bodies compared as values, bytes as bytes); for every `answer*` fixture `parse` gives its value, for every `error*` every member of the error the file has: class, code, outcome, message, field and wait. A fixture that cannot
  hold is named in the test with its reason, at most five in all
- a broken file of each kind in a temporary folder is refused with its name
- the test ends in under 5 s for each wire; `C quick PS/`, `C types`, `C free`, `C scope TADRS02b` pass; the full verify ended with exit 0
- the report has `Verify: exit 0`, `Rule 14:`, `Provides:`, `Counts:` (fixtures read for each platform and kind), `Not held:`

## Out of scope

- Changing a fixture or a wire. The check (TADRS02c, 02d).
