// The recorded fixtures of all five wires in one form (Q41.1504). Each wire package writes them in a
// form of its own; here the spellings are read into `RecordedFixture`, so that the speaker's check is
// written once. It imports no code of a wire. A member of a file that nobody reads is an error.
import { readdirSync, readFileSync } from 'node:fs';
import type { BuiltAdsPlatform } from '../../../../src/advertising/transport/platforms.ts';
import type {
  WireContext,
  WireError,
  WireRequest,
  WireResponse,
  WireSecretName,
} from '../../../../src/advertising/transport/wire-types.ts';
import type { ContractNames } from './names.ts';

export interface RecordedFixture {
  operation: string;
  /** '<operation>/<file>.json' */
  name: string;
  /**
   * By the file's name. What is read says `error`, not the kind: an operation that always refuses has
   * its refusal in `answer.json`, and an `error*` file may hold a value (each entry of `sendResults`
   * with an error of its own, or null for an object that is gone).
   */
  kind: 'build' | 'answer' | 'error';
  /** Whole: what the file leaves out comes from the platform's base. */
  ctx: WireContext;
  /** Bytes are a Uint8Array here. */
  input: Readonly<Record<string, unknown>>;
  /** build: as it leaves, the query in the address, the body as text or bytes. Else null. */
  request: WireRequest | null;
  /** answer, error: else null. */
  response: WireResponse | null;
  /** answer, error: what the wire reads, where `error` is null. Else null. */
  value: unknown;
  /** The error the wire reads, or null: as much of the WireError as the file has (message, field, outcome and wait too); at least the class and the code. */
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
  /** The folders that are operations, by their names on disk. A folder in neither list throws. */
  operations?: readonly string[];
  /** What stands in `folder` and is no operation, each with the reason. */
  leftOut?: Readonly<Record<string, string>>;
}

type Data = Record<string, unknown>;
type Kind = RecordedFixture['kind'];

const FILE = /^(build|answer|error)(?:-[\w.-]+)?\.json$/;
/** Cases of a refusal before any request; the form of the check has no place for them. */
const THROWS = /^throws(?:-[\w.-]+)?\.json$/;

const CONTEXT_MEMBERS = [
  'accountId',
  'managerId',
  'currency',
  'currencyDigits',
  'timeZone',
  'identityId',
  'now',
];
const SOURCE_MEMBERS = ['page', 'read', 'confirmed', 'note'];
const ERROR_MEMBERS = ['class', 'code', 'message', 'retryAfterMs', 'field', 'outcome'];
const VALUES = ['value', 'answer', 'expected', 'result', 'error'];
const REQUEST_BODIES = ['body', 'json', 'bodyText', 'bodyBase64'];
const RESPONSE_BODIES = ['body', 'bodyText', 'bodyBase64', 'json', 'text', 'base64'];

const isObject = (value: unknown): value is Data =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** A whole number beyond the safe ones (`$int`): it stands bare in a JSON body. */
class LongInteger {
  readonly digits: string;
  constructor(digits: string) {
    this.digits = digits;
  }
}

function fail(what: string): never {
  throw new Error(what);
}

function members(value: unknown, needed: string[], optional: string[], at: string): Data {
  if (!isObject(value)) fail(`${at} is not an object`);
  for (const name of needed) if (!Object.hasOwn(value, name)) fail(`${at} lacks ${name}`);
  for (const name of Object.keys(value)) {
    if (![...needed, ...optional].includes(name)) fail(`${at} has a member nobody reads: ${name}`);
  }
  return value;
}

/** The one of `names` that `value` has, or undefined; two of them throw. */
function oneOf(value: Data, names: readonly string[], at: string): string | undefined {
  const given = names.filter((name) => Object.hasOwn(value, name));
  if (given.length > 1) fail(`${at} has ${given.join(' and ')}`);
  return given[0];
}

// ---------- markers ----------

const encode = (text: string): Uint8Array => new TextEncoder().encode(text);

function bytesOfBase64(value: unknown): Uint8Array {
  const bytes = Buffer.from(String(value), 'base64');
  if (typeof value !== 'string' || bytes.toString('base64') !== value) fail('no base64');
  return new Uint8Array(bytes);
}

const KNOWN: Readonly<Record<string, (value: unknown) => unknown>> = {
  $base64: bytesOfBase64,
  $bytes: bytesOfBase64,
  $text: (value) => (typeof value === 'string' ? encode(value) : fail('$text is not a text')),
  $int: (value) =>
    typeof value === 'string' && /^-?[1-9]\d*$/.test(value) && !Number.isSafeInteger(Number(value))
      ? new LongInteger(value)
      : fail('$int is no whole number beyond the safe ones'),
};

/** Puts values in place of `{ "$…": … }`, the inner ones first. */
function resolve(value: unknown, source: FixtureSource, inBody: boolean): unknown {
  if (Array.isArray(value)) return value.map((item) => resolve(item, source, inBody));
  if (!isObject(value)) return value;
  const names = Object.keys(value);
  const marker = names.find((name) => name.startsWith('$'));
  if (marker === undefined) {
    return Object.fromEntries(
      names.map((name) => [name, resolve(value[name], source, inBody)] as const),
    );
  }
  if (names.length > 1) fail(`${marker} does not stand alone`);
  const made = Object.hasOwn(KNOWN, marker) ? KNOWN[marker] : source.markers?.[marker];
  if (made === undefined) fail(`nobody reads the marker ${marker}`);
  if (marker === '$int' && !inBody) fail('$int stands only in a body');
  return made(resolve(value[marker], source, inBody));
}

/** The JSON text of a resolved body, long integers bare. */
function jsonText(body: unknown): string {
  const digits: string[] = [];
  // A text no fixture can hold: U+0000 is not written in any.
  const mark = '\u0000int';
  const text = JSON.stringify(body, (_key, value: unknown) => {
    if (value instanceof Uint8Array) fail('bytes inside a JSON body');
    if (!(value instanceof LongInteger)) return value;
    digits.push(value.digits);
    return `${mark}${digits.length - 1}`;
  });
  return text.replace(/"\\u0000int(\d+)"/g, (_all, at: string) => digits[Number(at)] as string);
}

/** The library types do not know the reviver's third argument. */
type Reviver = Parameters<typeof JSON.parse>[1];

/** The value of a file's text. A whole number that JSON would change without a word is refused. */
function readJson(text: string): unknown {
  const exact = (_key: string, value: unknown, context: { source?: string }): unknown =>
    Number.isInteger(value) && !Number.isSafeInteger(value) && String(value) !== context.source
      ? fail(`JSON changes the number ${context.source}: write it as text or by $int`)
      : value;
  return JSON.parse(text, exact as Reviver);
}

// ---------- the parts of a file ----------

/** The body a request or a response holds, or undefined for none. */
function bodyOf(
  holder: Data,
  bodies: readonly string[],
  source: FixtureSource,
  at: string,
): string | Uint8Array | undefined {
  const member = oneOf(holder, bodies, at);
  if (member === undefined) return undefined;
  const value = holder[member];
  if (member === 'bodyBase64' || member === 'base64') return bytesOfBase64(value);
  if (member === 'bodyText' || member === 'text') {
    return typeof value === 'string' ? value : fail(`${at}.${member} is not a text`);
  }
  if (value === null) return undefined;
  const resolved = resolve(value, source, true);
  return resolved instanceof Uint8Array ? resolved : jsonText(resolved);
}

function headersOf(value: unknown, at: string): Record<string, string> {
  if (!isObject(value) || Object.values(value).some((text) => typeof text !== 'string')) {
    fail(`${at}.headers are not texts`);
  }
  return value as Record<string, string>;
}

function requestOf(value: unknown, source: FixtureSource): WireRequest {
  const request = members(
    value,
    ['method', 'url', 'headers'],
    ['secrets', 'query', 'maxRequestBytes', 'maxResponseBytes', ...REQUEST_BODIES],
    'request',
  );
  const headers = headersOf(request.headers, 'request');
  let url = typeof request.url === 'string' ? request.url : fail('request.url is not a text');
  if (request.query !== undefined) {
    if (!isObject(request.query) || url.includes('?')) fail('request.query does not fit the url');
    const parts = Object.entries(request.query).map(([name, entry]) => {
      const text = typeof entry === 'string' ? entry : JSON.stringify(entry);
      return `${encodeURIComponent(name)}=${encodeURIComponent(text)}`;
    });
    url += `?${parts.join('&')}`;
  }
  // Google leaves `secrets` out: they are the placeholders of the address and the headers.
  const places = [url, ...Object.values(headers)].join('\n').matchAll(/\{\{secret:(\w+)\}\}/g);
  const secrets = (request.secrets ?? [
    ...new Set([...places].map((match) => match[1])),
  ]) as WireSecretName[];
  const body = bodyOf(request, REQUEST_BODIES, source, 'request');
  return {
    method: request.method as WireRequest['method'],
    url,
    headers,
    secrets,
    ...(body === undefined ? {} : { body }),
    ...(request.maxRequestBytes === undefined
      ? {}
      : { maxRequestBytes: request.maxRequestBytes as number }),
    ...(request.maxResponseBytes === undefined
      ? {}
      : { maxResponseBytes: request.maxResponseBytes as number }),
  };
}

/** `status`, `headers` and a body; `at` is the member `response`, or the file itself (Google). */
function responseOf(holder: Data, source: FixtureSource, at: string): WireResponse {
  const { status } = holder;
  if (!Number.isInteger(status)) fail(`${at}.status is no whole number`);
  const body = bodyOf(holder, RESPONSE_BODIES, source, at) ?? '';
  return {
    status: status as number,
    headers: headersOf(holder.headers ?? {}, at),
    body: typeof body === 'string' ? encode(body) : body,
  };
}

function errorOf(value: unknown): Partial<WireError> {
  const error = members(value, ['class', 'code'], ERROR_MEMBERS, 'error');
  if (typeof error.class !== 'string' || typeof error.code !== 'string') {
    fail('error.class and error.code are texts');
  }
  return error as Partial<WireError>;
}

/** What `parse` has to give: the value, or the error. */
function readingOf(
  data: Data,
  source: FixtureSource,
): { value: unknown; error: Partial<WireError> | null } {
  const member = oneOf(data, VALUES, 'the file') ?? fail(`lacks one of ${VALUES.join(', ')}`);
  const given = resolve(data[member], source, false);
  if (member === 'value') return { value: given, error: null };
  if (member === 'error') return { value: null, error: errorOf(given) };
  // A whole WireAnswer.
  if (!isObject(given) || typeof given.ok !== 'boolean') fail(`${member} is no WireAnswer`);
  const part = given.ok ? 'value' : 'error';
  members(given, ['ok', part], [], member);
  return given.ok
    ? { value: given.value, error: null }
    : { value: null, error: errorOf(given.error) };
}

function contextOf(data: Data, source: FixtureSource): WireContext {
  const member = oneOf(data, ['ctx', 'context'], 'the file');
  const own = member === undefined ? {} : members(data[member], [], CONTEXT_MEMBERS, member);
  const ctx = { ...source.base, ...own };
  members(ctx, CONTEXT_MEMBERS, [], 'ctx');
  return ctx as WireContext;
}

function readFile(
  data: unknown,
  kind: Kind,
  folder: string,
  source: FixtureSource,
): Omit<RecordedFixture, 'operation' | 'name' | 'kind'> {
  const top = isObject(data) ? data : fail('the file is not an object');
  // Where the source stands: at the top, or in `source`.
  const from = Object.hasOwn(top, 'source')
    ? members(top.source, ['page', 'read', 'confirmed'], ['note'], 'source')
    : top;
  if (typeof from.confirmed !== 'boolean') fail('confirmed is not true or false');
  const flat = from === top && Object.hasOwn(top, 'status');
  const own =
    kind === 'build'
      ? ['request', 'account']
      : [...VALUES, ...(flat ? ['status', 'headers', ...RESPONSE_BODIES] : ['response'])];
  const head = from === top ? SOURCE_MEMBERS : ['source'];
  members(top, ['input'], [...head, 'operation', 'ctx', 'context', ...own], 'the file');
  if (top.operation !== undefined && top.operation !== folder) fail('operation is not the folder');

  const input = resolve(top.input, source, false);
  if (!isObject(input)) fail('input is not an object');
  const common = { ctx: contextOf(top, source), input, confirmed: from.confirmed };
  if (kind === 'build') {
    const request = requestOf(top.request, source);
    return { ...common, request, response: null, value: null, error: null };
  }
  const response = flat
    ? responseOf(top, source, 'the file')
    : responseOf(
        members(top.response, ['status'], ['headers', ...RESPONSE_BODIES], 'response'),
        source,
        'response',
      );
  return { ...common, request: null, response, ...readingOf(top, source) };
}

/** Every fixture of the folder that is one of an operation; throws with the file's name for a member nobody reads. */
export function readFixtures(source: FixtureSource): RecordedFixture[] {
  const entries = readdirSync(source.folder, { withFileTypes: true });
  const has = (list: Readonly<Record<string, string>> | undefined, name: string): boolean =>
    list !== undefined && Object.hasOwn(list, name);
  const found = entries
    .filter((entry) => !has(source.leftOut, entry.name))
    .map((entry) => {
      const known = source.operations?.includes(entry.name) ?? true;
      if (!entry.isDirectory() || !(known || has(source.names, entry.name))) {
        fail(`${entry.name}: neither an operation nor left out`);
      }
      return entry.name;
    })
    .sort();
  for (const name of [...Object.keys(source.names ?? {}), ...(source.operations ?? [])]) {
    if (!found.includes(name)) fail(`${name}: named in the source and has no folder`);
  }

  return found.flatMap((folder) => {
    const operation = has(source.names, folder) ? (source.names?.[folder] as string) : folder;
    const path = new URL(`${folder}/`, source.folder);
    return readdirSync(path)
      .sort()
      .filter((file) => !THROWS.test(file))
      .map((file): RecordedFixture => {
        const kind = (FILE.exec(file)?.[1] ??
          fail(`${folder}/${file}: not named <build|answer|error>[-case].json`)) as Kind;
        try {
          const data = readJson(readFileSync(new URL(file, path), 'utf8'));
          const read = readFile(data, kind, folder, source);
          return { operation, name: `${operation}/${file}`, kind, ...read };
        } catch (error) {
          return fail(`${folder}/${file}: ${(error as Error).message}`);
        }
      });
  });
}

// ---------- the five wires ----------

const folderOf = (platform: BuiltAdsPlatform): URL =>
  new URL(`../../../../../ads-wire-${platform}/test/fixtures/`, import.meta.url);

const words = (text: string): string[] => text.trim().split(/\s+/);

/** `manager.<name>` for the folders a wire names without it. */
const managerNames = (folders: string): ContractNames =>
  Object.fromEntries(words(folders).map((name) => [name, `manager.${name}`]));

/** `<object>.<name>` for the folders of the operations beside the wire. */
const besideNames = (object: string, folders: string): ContractNames =>
  Object.fromEntries(words(folders).map((name) => [name, `${object}.${name}`]));

const contextBase = (members: Partial<WireContext>): WireContext =>
  Object.freeze({
    managerId: null,
    currency: 'USD',
    currencyDigits: 2,
    timeZone: 'America/New_York',
    identityId: null,
    ...members,
  }) as WireContext;

const ERRORS = 'cases of the reader of errors, not of one operation';
const LEAD_HOOK = 'notifications the platform sends, which are no operation';

export const FIXTURE_SOURCES: Readonly<Record<BuiltAdsPlatform, FixtureSource>> = {
  google: {
    folder: folderOf('google'),
    // `CONTEXT` of packages/ads-wire-google/test/fixtures.ts.
    base: contextBase({
      accountId: '1234567890',
      managerId: '9876543210',
      now: '2026-12-21T15:00:00.000Z',
    }),
    operations: words(`
      addNegativeKeywords createAd createAdGroup createCampaign createConversion createKeywords
      createLeadForm findByMarker findTargets getAccount getObject googleAds.accountCapFor
      googleAds.createAssetGroup googleAds.linkCampaignAssets googleAds.readAccountBudget
      listAccounts listConversions listLeadForms listLeads listObjects manager.closeAccount
      manager.createAccount manager.findAccounts readFigures readSearchTerms sendResults
      setAccountCap setBid setBudget setEndDay setStatus uploadImage`),
    leftOut: {
      errors: ERRORS,
      leadHook: LEAD_HOOK,
      'v26-fields.json': 'the field names of the API version, for the tests of the wire',
    },
  },
  meta: {
    folder: folderOf('meta'),
    // `defaultContext` of packages/ads-wire-meta/test/conformance/context.ts.
    base: contextBase({
      accountId: '1001',
      identityId: '3001',
      now: '2026-12-22T12:00:00.000Z',
    }),
    operations: words(`
      createAd createAdGroup createCampaign createConversion createLeadForm findByMarker
      findTargets getAccount getLead getObject listAccounts listConversions listIdentities
      listLeadForms listLeads listObjects readFigures sendResults setAccountCap setBid setBudget
      setEndDay setStatus subscribeLeads uploadImage uploadVideo videoState`),
    names: managerNames('createAccount findAccounts identityState requestIdentity'),
  },
  microsoft: {
    folder: folderOf('microsoft'),
    // `BASE_CONTEXT` of packages/ads-wire-microsoft/test/fixtures.ts.
    base: contextBase({
      accountId: '9000000101',
      managerId: '9000000201',
      now: '2027-01-04T15:00:00Z',
    }),
    operations: words(`
      addNegativeKeywords createAd createAdGroup createCampaign createConversion createKeywords
      downloadReport findByMarker findTargets getAccount getObject listAccounts listConversions
      listObjects pollReport sendResults setBid setBudget setEndDay setStatus submitReport
      uploadImage`),
    names: {
      ...managerNames('createAccount findAccounts'),
      attachPhone: 'microsoftCall.attachPhone',
      createPhone: 'microsoftCall.createPhone',
      placesFile: 'microsoftTargeting.placesFile',
      placesFileUrl: 'microsoftTargeting.placesFileUrl',
      readTargets: 'microsoftTargeting.readTargets',
      setIntent: 'microsoftTargeting.setIntent',
      setTargets: 'microsoftTargeting.setTargets',
    },
    leftOut: {
      errors: ERRORS,
      accountOf: 'cases of `accountOf`, which is no operation',
      changes: 'cases of the reader of partial errors, not of one operation',
      'CORRECTIONS.md': 'a note on the fixtures',
    },
  },
  tiktok: {
    folder: folderOf('tiktok'),
    // Every file holds a whole context.
    base: null,
    operations: words(`
      createAd createAdGroup createCampaign createConversion findByMarker findTargets getAccount
      getObject listAccounts listConversions listIdentities listLeadForms listLeads listObjects
      manager.createAccount manager.findAccounts manager.moveBalance manager.readBalance
      readFigures sendResults setBid setBudget setEndDay setStatus uploadImage uploadVideo
      videoState`),
    leftOut: { leadHook: LEAD_HOOK },
  },
  linkedin: {
    folder: folderOf('linkedin'),
    base: JSON.parse(
      readFileSync(new URL('context.json', folderOf('linkedin')), 'utf8'),
    ) as WireContext,
    // LinkedIn's own member of a partial update, no marker.
    markers: { $set: (value) => ({ $set: value }) },
    operations: words(`
      createAd createAdGroup createCampaign createConversion createLeadForm findByMarker
      findTargets getAccount getObject listAccounts listConversions listIdentities listLeadForms
      listLeads listObjects manager.closeAccount manager.createAccount manager.findAccounts
      manager.identityState manager.requestIdentity readFigures sendResults setBid setBudget
      setEndDay setStatus startImageUpload uploadImage`),
    names: besideNames(
      'linkedinAds',
      'deleteDraft imageState pageNames readState setGroupTotal setRun tieConversion',
    ),
    leftOut: { 'context.json': 'the base context, read above' },
  },
};
