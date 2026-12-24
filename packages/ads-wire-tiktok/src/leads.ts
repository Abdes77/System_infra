// The leads of one form (Q41.917). TikTok gives them as a file: a task is made, asked for until it
// is done, and its file is brought (docs 1739052936772610, 1739053563877378). That runs once for
// each of the three regions, one request a page. No error here quotes the file: it holds what
// people wrote about themselves.
import { Inflate, unzipSync } from 'fflate';
import { idAt, readAnswer, storable, textAt } from './answer.ts';
import { readCsv } from './csv.ts';
import { cursorOf, readCursor } from './cursor.ts';
import { readInstant } from './days.ts';
import { missing, unreadable } from './errors.ts';
import { isId } from './ids.ts';
import { LEAD_REGIONS, type LeadRegion, likelyRegion, regionHeaders } from './lead-region.ts';
import { operation } from './operation.ts';
import { checkId, refuse } from './refuse.ts';
import { get, post } from './request.ts';
import type {
  Page,
  Paged,
  WireAnswer,
  WireContext,
  WireError,
  WireLead,
  WireResponse,
} from './wire.ts';

const MAX_FILE_BYTES = 8_388_608;
const MAX_UNPACKED_BYTES = 33_554_432;

// ---------- the cursor ----------

/** Each carries the regions begun so far, the last of them being asked now, then the task. */
const STAGES = { make: ['text'], ask: ['text', 'text'], file: ['text', 'text'] } as const;

interface Place {
  stage: keyof typeof STAGES;
  begun: LeadRegion[];
  region: LeadRegion;
  taskId: string;
}

/** TikTok only says "string". */
const isTaskId = (text: string): boolean => /^[\w.-]{1,200}$/.test(text);

function placeOf(ctx: WireContext, cursor: string | null): Place {
  if (cursor === null) {
    const region = likelyRegion(ctx);
    return { stage: 'make', begun: [region], region, taskId: '' };
  }
  const { stage, values } = readCursor(cursor, STAGES);
  const [regions, taskId = ''] = values;
  const begun = regions.split('-') as LeadRegion[];
  const known = begun.every((region) => LEAD_REGIONS.includes(region));
  if (!known || new Set(begun).size !== begun.length) refuse('cursor', 'cursor');
  // The first task is made without a cursor.
  if (stage === 'make' ? begun.length < 2 : !isTaskId(taskId)) refuse('cursor', 'cursor');
  return { stage, begun, region: begun.at(-1) as LeadRegion, taskId };
}

const cursorAt = (stage: Place['stage'], begun: LeadRegion[], ...taskId: string[]): string =>
  cursorOf(stage, begun.join('-'), ...taskId);

/** The cursor after the file of a region: the next region, or null after the third. */
function afterFile(begun: LeadRegion[]): string | null {
  const next = LEAD_REGIONS.find((region) => !begun.includes(region));
  return next === undefined ? null : cursorAt('make', [...begun, next]);
}

// ---------- the file ----------

/** Made anew each time: whoever gets an error may change it. */
const tooLarge = (): WireError => ({
  class: 'invalid',
  code: 'too_large',
  message: 'The file of leads is larger than this package reads',
  retryAfterMs: null,
  field: null,
  outcome: 'not_applied',
});
const taskFailed = (): WireError => ({
  class: 'transient',
  code: 'task_failed',
  message: 'TikTok could not make the file of leads',
  retryAfterMs: null,
  field: null,
  outcome: 'unknown',
});

/** `PK`, the first bytes of every zip; no file of leads in plain text begins with them. */
const isZip = (bytes: Uint8Array): boolean => bytes[0] === 0x50 && bytes[1] === 0x4b;

/**
 * The text of the one CSV in a zip. The sizes the zip states are checked first; they can be a lie,
 * so what comes out is counted as well, and unpacking stops at the limit.
 */
function unzip(zip: Uint8Array): WireAnswer<string> {
  const entries: { name: string; size: number; originalSize: number; compression: number }[] = [];
  // Reads the list at the end of the zip and unpacks nothing.
  unzipSync(zip, { filter: (entry) => entries.push(entry) < 0 });
  const tables = entries.filter(({ name }) => /\.csv$/i.test(name));
  if (tables.length > 1) return { ok: false, error: tooLarge() };
  const [entry] = entries;
  if (entry === undefined || entries.length > 1) return { ok: false, error: unreadable() };
  const { size, originalSize, compression } = entry;
  if (originalSize > MAX_UNPACKED_BYTES) return { ok: false, error: tooLarge() };

  // The only entry stands at the start: 30 bytes, its name, its extra field, then its data.
  const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  if (view.getUint32(0, true) !== 0x04034b50) return { ok: false, error: unreadable() };
  const start = 30 + view.getUint16(26, true) + view.getUint16(28, true);
  const packed = zip.subarray(start, start + size);
  // Its list can name fewer files than it holds: the leads of the others would be missing unseen.
  for (let at = start + size; at + 4 <= zip.length; at++) {
    if (view.getUint32(at, true) === 0x04034b50) return { ok: false, error: unreadable() };
  }

  const decoder = new TextDecoder('utf-8', { fatal: true });
  let total = 0;
  let text = '';
  const take = (part: Uint8Array) => {
    total += part.length;
    if (total <= MAX_UNPACKED_BYTES) text += decoder.decode(part, { stream: true });
  };
  if (compression === 0) take(packed);
  else if (compression === 8) {
    const inflate = new Inflate(take);
    for (let at = 0; at < packed.length && total <= MAX_UNPACKED_BYTES; ) {
      // One byte can become 1,032, so a part this long cannot pass the limit by more than that.
      const room = Math.floor((MAX_UNPACKED_BYTES - total) / 1_032);
      const end = at + Math.min(Math.max(room, 1), 65_536);
      inflate.push(packed.subarray(at, end), end >= packed.length);
      at = end;
    }
  } else return { ok: false, error: unreadable() };
  if (total > MAX_UNPACKED_BYTES) return { ok: false, error: tooLarge() };
  // A part of the file would read like a shorter list of leads.
  if (total !== originalSize) return { ok: false, error: unreadable() };
  return { ok: true, value: text + decoder.decode() };
}

/** The CSV of an answer, or TikTok's error in its place. */
function fileText(response: WireResponse): WireAnswer<string> {
  const { status, body } = response;
  const good = status >= 200 && status <= 299;
  if (good && isZip(body)) return unzip(body);
  const text = good ? new TextDecoder('utf-8', { fatal: true }).decode(body) : '';
  if (good && !text.trimStart().startsWith('{')) return { ok: true, value: text };
  const answer = readAnswer(response);
  // Even a JSON answer that says success is no file.
  return answer.ok ? { ok: false, error: missing('the file') } : answer;
}

// ---------- the rows ----------

/** The columns TikTok writes itself; every other one is a question of the form. */
const OWN_COLUMNS = [
  'lead id',
  'created_time',
  'ad_id',
  'ad_name',
  'adgroup_id',
  'adgroup_name',
  'campaign_id',
  'campaign_name',
  'form_id',
  'form_name',
] as const;
type OwnColumn = (typeof OWN_COLUMNS)[number];
/** The own columns a lead is read from. */
const NEEDED = ['lead id', 'created_time', 'campaign_id', 'adgroup_id', 'ad_id'] as const;

/** TikTok's columns stand before the questions of the form, so this many characters have them all. */
const HEADER_CHARACTERS = 10_000;

/** `2020-06-24 12:18:11(UTC+00:00)` as ISO text; undefined for any other form or offset. */
function instantOf(cell: string): string | undefined {
  const [, day, time] = /^(\d{4}-\d\d-\d\d) (\d\d:\d\d:\d\d)\(UTC\+00:00\)$/.exec(cell) ?? [];
  const text = `${day}T${time}.000Z`;
  const at = new Date(text);
  // 30 February and the hour 24 roll into another day.
  return !Number.isNaN(at.getTime()) && at.toISOString() === text ? text : undefined;
}

/** The leads of a file since `since` (milliseconds), in the order of the file. */
function readLeads(text: string, formId: string, since: number): WireAnswer<WireLead[]> {
  // Without the columns it is another file, or an error in its place, however long.
  const start = text.slice(0, HEADER_CHARACTERS);
  const absent = NEEDED.find((name) => !start.includes(name));
  if (absent !== undefined) return { ok: false, error: missing(absent) };
  // Throws for a row with more or fewer cells than the header; `operation` drops what it says.
  const [header = [], ...rows] = readCsv(storable(text));
  // A question may have the name of one of TikTok's columns; TikTok's own comes first.
  const place = (name: OwnColumn): number => header.indexOf(name);
  const lacking = NEEDED.find((name) => place(name) < 0);
  if (lacking !== undefined) return { ok: false, error: missing(lacking) };
  const own = new Set(OWN_COLUMNS.map(place));

  const items: WireLead[] = [];
  for (const [i, row] of rows.entries()) {
    const wrong = (name: OwnColumn): WireAnswer<never> => {
      const message = `Lead ${i + 1} of TikTok's file has no ${name} that can be read`;
      return { ok: false, error: { ...missing(name), message } };
    };
    /** Null for none (`0` or empty), undefined for what is no id. */
    const idOf = (name: OwnColumn): string | null | undefined => {
      const cell = row[place(name)] as string;
      if (cell === '' || cell === '0') return null;
      return isId(cell) ? cell : undefined;
    };
    const id = idOf('lead id');
    if (!id) return wrong('lead id');
    const at = instantOf(row[place('created_time')] as string);
    if (at === undefined) return wrong('created_time');
    const campaignId = idOf('campaign_id');
    if (campaignId === undefined) return wrong('campaign_id');
    const adGroupId = idOf('adgroup_id');
    if (adGroupId === undefined) return wrong('adgroup_id');
    const adId = idOf('ad_id');
    if (adId === undefined) return wrong('ad_id');
    if (Date.parse(at) < since) continue;
    const fields = header.flatMap((name, column) =>
      own.has(column) ? [] : [{ name, value: row[column] as string }],
    );
    items.push({ id, formId, at, campaignId, adGroupId, adId, fields, clickId: null, test: false });
  }
  return { ok: true, value: items };
}

// ---------- the operation ----------

type Input = Page & { formId: string | null; from: string };

function checkForm({ formId }: Input): string {
  if (formId === null || formId === '') refuse('lead_form_missing', 'formId');
  return checkId(formId, 'formId');
}

/** `from` in milliseconds, without its part of a second: the file tells no times that fine. */
function sinceOf({ from }: Input): number {
  const at = readInstant(from) ?? refuse('day_invalid', 'from');
  return Math.floor(at / 1_000) * 1_000;
}

const waitOrGoOn = (nextCursor: string): WireAnswer<Paged<WireLead>> => ({
  ok: true,
  value: { items: [], nextCursor },
});

export const listLeads = operation<Input, Paged<WireLead>>({
  effect: 'read',
  build(ctx, input) {
    const page_id = checkForm(input);
    sinceOf(input);
    const { stage, region, taskId: task_id } = placeOf(ctx, input.cursor);
    const headers = regionHeaders(region);
    const advertiser_id = checkId(ctx.accountId, 'accountId');
    if (stage === 'file') {
      const query = { advertiser_id, task_id };
      return get('/page/lead/task/download/', query, { headers, maxResponseBytes: MAX_FILE_BYTES });
    }
    const body = { advertiser_id, page_id, task_id: stage === 'ask' ? task_id : undefined };
    return post('/page/lead/task/', body, { headers });
  },
  parse(ctx, input, response) {
    const { stage, begun, taskId } = placeOf(ctx, input.cursor);
    if (stage === 'file') {
      const file = fileText(response);
      if (!file.ok) return file;
      const leads = readLeads(file.value, checkForm(input), sinceOf(input));
      if (!leads.ok) return leads;
      return { ok: true, value: { items: leads.value, nextCursor: afterFile(begun) } };
    }

    const answer = readAnswer(response);
    if (!answer.ok) return answer;
    const status = textAt(answer.data, 'status');
    if (status === 'FAILED') return { ok: false, error: taskFailed() };
    const stated = textAt(answer.data, 'task_id') ?? idAt(answer.data, 'task_id');
    if (stage === 'make') {
      if (stated === undefined || !isTaskId(stated)) {
        return { ok: false, error: missing('task_id') };
      }
      return waitOrGoOn(cursorAt('ask', begun, stated));
    }
    // Another task than the one asked for: ours would never be done.
    if (stated !== undefined && stated !== taskId) return { ok: false, error: missing('task_id') };
    if (status === 'SUCCEED') return waitOrGoOn(cursorAt('file', begun, taskId));
    const waits = status === 'CREATED' || status === 'RUNNING';
    return waits ? waitOrGoOn(input.cursor as string) : { ok: false, error: missing('status') };
  },
});
