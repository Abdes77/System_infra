// The rules of the import dialog that hold without a screen: which run an import takes, how far a
// running one is, why an import failed as a whole, and the text of each refusal. Only catalog
// keys leave this file, never a text of the server.
import type { BlockDataError, CsvImportJob } from '../../hooks.ts';

/** The most rows the request writes itself; above that the file is imported as a job. */
export const IMPORT_DIRECT_MAX_ROWS = 200;

export interface Message {
  key: string;
  values?: Record<string, string>;
}
export type ImportRowError = CsvImportJob['errors'][number];

/** Whole percent of the rows done, 0 to 100; 100 only when every row is done. */
export const percentOf = (done: number, rows: number): number =>
  rows > 0 ? Math.min(100, Math.max(0, Math.floor((done * 100) / rows))) : 0;

export const isActive = (job: CsvImportJob): boolean =>
  job.status === 'queued' || job.status === 'running';

/** The steps a running import is announced at; 0 before the first. Its end says the rest. */
export const milestoneOf = (job: CsvImportJob): 0 | 25 | 50 | 75 => {
  const percent = percentOf(job.done, job.rows);
  return percent >= 75 ? 75 : percent >= 50 ? 50 : percent >= 25 ? 25 : 0;
};

/** The codes that only ever say why a whole import ended. */
const WHOLE: ReadonlySet<string> = new Set([
  'no_access',
  'match_unavailable',
  'rows_missing',
  'match_unusable',
  'match_not_indexed',
  'duplicate_column',
  'unknown_column',
]);
/** Of those, the ones whose text names the column; the server names none the reader may not see. */
const NAMES_COLUMN: ReadonlySet<string> = new Set(['duplicate_column', 'unknown_column']);
/** Codes a single row can have too: they speak of the whole import up to the header row (1). */
const WHOLE_UP_TO_HEADER: ReadonlySet<string> = new Set(['not_found', 'forbidden']);

/** Each message once: a column listed three times is refused twice with the same words. */
const distinct = (messages: Message[]): Message[] => {
  const seen = new Set<string>();
  return messages.filter((m) => {
    const id = JSON.stringify([m.key, m.values?.column]);
    return !seen.has(id) && seen.add(id);
  });
};

const isWhole = (e: ImportRowError): boolean =>
  WHOLE.has(e.message) || (WHOLE_UP_TO_HEADER.has(e.message) && e.row <= 1);

/**
 * The errors of an ended import, split: `reasons` say why it failed as a whole (never with a row
 * number), `rows` are the errors of single rows. Only a `failed` import has reasons; one that
 * failed without naming any gets the general one.
 */
export function importReasons(
  status: CsvImportJob['status'],
  errors: readonly ImportRowError[],
): { reasons: Message[]; rows: ImportRowError[] } {
  if (status !== 'failed') return { reasons: [], rows: [...errors] };
  const reasons = errors.filter(isWhole).map((e): Message => {
    const key = `records:list.csv.reason.${e.message}`;
    if (e.field !== null) return { key, values: { column: e.field } };
    return { key: NAMES_COLUMN.has(e.message) ? `${key}_unnamed` : key };
  });
  return {
    reasons: reasons.length > 0 ? distinct(reasons) : [{ key: 'records:list.csv.reason.other' }],
    rows: errors.filter((e) => !isWhole(e)),
  };
}

/** A refused check, start or direct run. */
export interface Refusal {
  messages: Message[];
  /** The check refused the size of the file: it may still be imported without a check. */
  uncheckable: boolean;
  /** Asking again may succeed. */
  retry: boolean;
}

const key = (name: string): Message => ({ key: `records:list.csv.refusal.${name}` });
const HEADER = 'csv.header.';

function validationMessage(
  issue: { path: string; code: string },
  step: 'check' | 'run',
): Message | null {
  if (issue.path.startsWith(HEADER)) {
    if (issue.code !== 'duplicate_column' && issue.code !== 'unknown_column') return null;
    return {
      key: `records:list.csv.reason.${issue.code}`,
      values: { column: issue.path.slice(HEADER.length) },
    };
  }
  if (issue.path !== 'csv') return null;
  if (issue.code === 'too_large') return key('tooLarge');
  if (issue.code === 'too_many_rows') return key(step === 'check' ? 'cannotCheck' : 'tooManyRows');
  if (issue.code === 'use_import_start') return key('useImportStart');
  return null;
}

const BY_CODE: Record<string, Message> = {
  // The only quota an import asks for is the number of records.
  QUOTA_EXCEEDED: { key: 'limits:quota.records.count' },
  FORBIDDEN: { key: 'records:list.csv.forbidden' },
  RATE_LIMITED: { key: 'limits:rate.write' },
  IMPORT_RUNNING: key('importRunning'),
  // Nothing was sent: the code that starts an import did not come, or somebody else signed in.
  IMPORT_NOT_STARTED: key('notStarted'),
  // The API or the host in front of it did not read a request of this size; nor will a start.
  PAYLOAD_TOO_LARGE: key('tooLargeToSend'),
};
/** The codes that the same file meets again. */
const FINAL: ReadonlySet<string> = new Set(['FORBIDDEN', 'QUOTA_EXCEEDED', 'PAYLOAD_TOO_LARGE']);

export function refusalOf(error: unknown, step: 'check' | 'run'): Refusal {
  const { code, issues = [] } = (error ?? {}) as Partial<BlockDataError>;
  if (code === 'VALIDATION') {
    const uncheckable =
      step === 'check' &&
      issues.some((i) => i.path === 'csv' && ['too_large', 'too_many_rows'].includes(i.code));
    const messages = uncheckable
      ? [key('cannotCheck')]
      : distinct(issues.flatMap((i) => validationMessage(i, step) ?? []));
    return {
      messages: messages.length > 0 ? messages : [{ key: 'records:list.csv.failed' }],
      uncheckable,
      retry: false,
    };
  }
  const known = code !== undefined && Object.hasOwn(BY_CODE, code) ? BY_CODE[code] : undefined;
  return {
    messages: [known ?? { key: 'records:list.csv.failed' }],
    uncheckable: false,
    retry: code === undefined || !FINAL.has(code),
  };
}

/** The codes of a request nobody of ours answered: the network, or the host in front of the API. */
const NO_ANSWER: ReadonlySet<string> = new Set([
  'UNKNOWN',
  'TIMEOUT',
  'BAD_GATEWAY',
  'GATEWAY_TIMEOUT',
  'MALFORMED_ORPC_ERROR_RESPONSE',
]);
/**
 * The codes of a server that failed on the way. `TENANT_BUSY` is one: each row takes its own place
 * on the database, so a row can be refused after others were written. So with `TENANT_MOVING`: the
 * workspace can stop taking writes for its move in the middle of the file.
 */
const BROKE_OFF: ReadonlySet<string> = new Set([
  'INTERNAL_SERVER_ERROR',
  'SERVICE_UNAVAILABLE',
  'TENANT_BUSY',
  'TENANT_MOVING',
]);

/**
 * Whether rows may have been written although the import ended with an error: it had no answer, or
 * the request that writes row by row broke off. The start of a job writes all or nothing, so an
 * answer to it is always clear.
 */
export function mayHaveWritten(error: unknown, by: 'request' | 'job'): boolean {
  const { code } = (error ?? {}) as Partial<BlockDataError>;
  if (code === undefined || NO_ANSWER.has(code)) return true;
  return by === 'request' && BROKE_OFF.has(code);
}

/** What the dialog then says instead of a refusal. */
export const UNANSWERED: Refusal = {
  messages: [key('unanswered')],
  uncheckable: false,
  retry: true,
};

/** Whether the direct run was refused because the file is one for the job. */
export const wantsJob = (error: unknown): boolean =>
  (error as Partial<BlockDataError> | null)?.issues?.some((i) => i.code === 'use_import_start') ===
  true;
