// The part of the stand-in for leads (Q41.1584): forms, and TikTok's way of giving leads: a task
// per region, a wait, a file. With the part for results it is what `leadParts` gives.
import type { WireLead, WireResponse } from '../../../../../ads-wire-tiktok/src/wire.ts';
import { leadFile } from './lead-file.ts';
import type { Asked, SpeakerPart, SpeakerWorld } from './speaker.ts';
import { fail, may, need, type PathRule, pageOf } from './speaker-request.ts';
import { type ResultTraits, resultsPart } from './speaker-results.ts';
import type { Heard, Json } from './speaker-types.ts';

export type Region = 'us' | 'eu' | 'other';

/** Traits of TikTok, each off by default. */
export interface LeadOptions extends ResultTraits {
  /** A task answers `RUNNING` this many times. */
  running?: number;
  /** A file asked for later than this after TikTok wrote it is gone (doc 1739052936772610). */
  keepsMinutes?: number;
  /** No lead belongs to this region. */
  emptyRegion?: Region;
  /** The task of this region answers `FAILED`. */
  failedRegion?: Region;
  /** Default: the region asked first for the form. */
  regionOf?(lead: WireLead): Region;
  /** The id of the creative a lead came through; never our ad's. */
  creativeOf?(adId: string): string;
}

interface Task {
  id: string;
  accountId: string;
  formId: string;
  region: Region;
  madeAt: number;
  /**
   * The earliest moment its file may have been written: when it was made, or last said `RUNNING`.
   * TikTok does not say when; a file that is gone too early is found, one kept too long is not.
   */
  writtenFrom: number;
  done: boolean;
  /** How often it still answers `RUNNING`. */
  running: number;
}
type Asking =
  | { step: 'make'; accountId: string; formId: string; region: Region }
  | { step: 'ask' | 'file'; task: Task };

/** A recorded request of the wire: what had happened before it, read from its input and answer. */
export interface Recorded {
  ctx: { accountId: string; now: string };
  input: Readonly<Record<string, Json>>;
  value?: Json;
}

const ID = need('id');
const paths: Record<string, PathRule> = {
  'GET /page/get/': {
    advertiser_id: ID,
    business_type: need({ one: ['LEAD_GEN'] }),
    page: need({ int: [1, 1_000_000] }),
    page_size: need({ int: [1, 100] }),
  },
  'POST /page/lead/task/': {
    advertiser_id: ID,
    page_id: ID,
    task_id: may('id'),
  },
  'GET /page/lead/task/download/': { advertiser_id: ID, task_id: ID },
};

const FIRST_TASK = 7_700_000_000_000_000_001n;

const json = (body: Json): WireResponse => ({
  status: 200,
  headers: { 'content-type': 'application/json' },
  body: new TextEncoder().encode(JSON.stringify(body)),
});

function formRow(id: string, name: string, active: boolean): Json {
  return {
    create_time: '2026-11-02 08:15:00',
    destination_urls: [],
    page_id: id,
    preview_url: active ? `https://example.com/preview/${id}` : '',
    publish_time: active ? '2026-11-02 09:00:00' : '',
    status: active ? 'PUBLISHED' : 'EDITED',
    supported_objectives: ['LEAD_GENERATION'],
    template_id: '7500000000000000001',
    template_name: 'Classic',
    thumbnail: '',
    title: name,
    transfer_status: 'UNSET',
    update_time: '2026-11-02 09:00:00',
    user_id: '7600000000000000001',
  };
}

function formsAndLeads(options: LeadOptions, seeded: readonly Task[] = []): SpeakerPart {
  const tasks = new Map(seeded.map((task) => [task.id, task]));
  /** `<account> <form>` -> the region asked first. */
  const first = new Map(seeded.map((t) => [`${t.accountId} ${t.formId}`, t.region]));
  const asking = new WeakMap<Heard, Asking>();
  /** The page size a request for forms asks for. */
  const sizes = new WeakMap<Heard, number>();
  const counts = { forms: 0, tasks: 0, files: 0 };
  const keeps = (options.keepsMinutes ?? 10) * 60_000;
  const creativeOf =
    options.creativeOf ?? ((adId) => String(BigInt(adId) + 1_000_000_000_000_000n));

  function regionOf(lead: WireLead, task: Task): Region {
    const region = options.regionOf?.(lead) ?? first.get(`${task.accountId} ${task.formId}`)!;
    if (region !== options.emptyRegion) return region;
    return region === 'us' ? 'eu' : 'us';
  }

  function hears(asked: Asked, world: SpeakerWorld): Heard {
    const { path, fields, headers } = asked;
    const accountId = fields.advertiser_id as string;
    if (!world.account(accountId)) fail(`account ${accountId}`, 'does not exist');
    const heard = (operation: string, input: Json, objectIds: string[] = []): Heard => ({
      operation,
      accountId,
      managerId: null,
      asPage: null,
      objectIds,
      input,
    });
    if (path === '/page/get/') {
      const page = fields.page as number;
      const forms = heard('listLeadForms', { cursor: page > 1 ? String(page) : null });
      sizes.set(forms, fields.page_size as number);
      return forms;
    }

    const header = headers['x-lead-region'];
    if (header !== undefined && header !== 'us' && header !== 'eu') {
      fail(path, `the region ${header}`);
    }
    const region: Region = header ?? 'other';
    const taskId = fields.task_id as string | undefined;
    let now: Asking;
    if (taskId === undefined) {
      now = {
        step: 'make',
        accountId,
        formId: fields.page_id as string,
        region,
      };
    } else {
      const task = tasks.get(taskId) ?? fail(path, `task ${taskId} does not exist`);
      if (task.accountId !== accountId) fail(path, 'a task of another account');
      if (task.region !== region) fail(path, 'a task of another region');
      const file = path === '/page/lead/task/download/';
      if (!file && fields.page_id !== task.formId) fail(path, 'a task of another form');
      if (file && !task.done) fail(path, 'the file of a task that is not done');
      now = { step: file ? 'file' : 'ask', task };
    }
    const formId = now.step === 'make' ? now.formId : now.task.formId;
    // TikTok gives the whole form: `from` is not sent, so the platform lists from the beginning.
    const input = { formId, from: new Date(0).toISOString(), cursor: null };
    const one = heard('listLeads', input, [formId]);
    asking.set(one, now);
    return one;
  }

  function sayForms(heard: Heard, value: Json, world: SpeakerWorld): { data: Json } {
    const { items, nextCursor } = value as {
      items: { id: string; name: string; active: boolean }[];
      nextCursor: string | null;
    };
    const { cursor } = heard.input as { cursor: string | null };
    const rows = items.map((form) => formRow(form.id, form.name, form.active));
    const at = { page: cursor ? Number(cursor) : 1, size: sizes.get(heard)! };
    counts.forms += 1;
    return {
      data: pageOf('list', rows, at, nextCursor !== null, world.shortPages),
    };
  }

  function sayLeads(heard: Heard, value: Json, world: SpeakerWorld): { data: Json } | WireResponse {
    const now = asking.get(heard);
    if (!now) throw new Error('this request for leads was not heard here');
    const at = Date.parse(world.now());
    if (now.step === 'make') {
      const { accountId, formId, region } = now;
      const id = String(FIRST_TASK + BigInt(tasks.size));
      const running = options.running ?? 0;
      tasks.set(id, {
        id,
        accountId,
        formId,
        region,
        madeAt: at,
        writtenFrom: at,
        done: false,
        running,
      });
      const key = `${accountId} ${formId}`;
      if (!first.has(key)) first.set(key, region);
      counts.tasks += 1;
      return { data: { status: 'CREATED', task_id: id } };
    }
    const { task } = now;
    if (now.step === 'ask') {
      const answer = (status: string) => ({
        data: { status, task_id: task.id },
      });
      if (task.running > 0) {
        task.running -= 1;
        task.writtenFrom = at;
        return answer('RUNNING');
      }
      if (task.region === options.failedRegion) return answer('FAILED');
      task.done = true;
      const file_name = `lead_generation_0_${world.now().slice(0, 10)}.csv`;
      return {
        data: {
          file_name,
          task_id: task.id,
          file_type: 'csv',
          status: 'SUCCEED',
        },
      };
    }
    // The form of the fixture `listLeads/error-expired.json`.
    if (at - task.writtenFrom > keeps) {
      return json({ message: 'file not exist', code: 40000, data: {} });
    }
    const { items, nextCursor } = value as unknown as {
      items: WireLead[];
      nextCursor: string | null;
    };
    if (nextCursor !== null) throw new Error('a file of TikTok holds every lead: list them all');
    // The wire gives every row the form it asked for, so a lead of another form would pass as ours.
    if (items.some((lead) => lead.formId !== task.formId))
      throw new Error('a lead of another form');
    const rows = items.filter((lead) => regionOf(lead, task) === task.region);
    counts.files += 1;
    return {
      status: 200,
      headers: { 'content-type': 'text/csv' },
      body: new TextEncoder().encode(leadFile(rows, items, creativeOf)),
    };
  }

  /** The part as it stood when the wire's request was recorded. Its ad ids are creatives' already. */
  function recorded({ ctx, input, value }: Recorded): SpeakerPart {
    const [, step, regions, id] = /^(ask|file):([a-z-]+):(\d+)$/.exec(String(input.cursor)) ?? [];
    const then = { ...options, creativeOf: (adId: string) => adId };
    if (!id) return formsAndLeads(then);
    const next = (value as { nextCursor?: string } | undefined)?.nextCursor;
    const done = step === 'file' || next?.startsWith('file:') === true;
    return formsAndLeads(then, [
      {
        id,
        accountId: ctx.accountId,
        formId: input.formId as string,
        region: regions!.split('-').at(-1) as Region,
        madeAt: Date.parse(ctx.now),
        writtenFrom: Date.parse(ctx.now),
        done,
        running: done ? 0 : 1,
      },
    ]);
  }

  return {
    operations: ['listLeadForms', 'listLeads'],
    paths,
    hears,
    says: { listLeadForms: sayForms, listLeads: sayLeads },
    unheard: {
      listLeadForms: {
        cursor: "the wire's own text; heard as null or the page number",
      },
      listLeads: {
        cursor: "the wire's own text: the region stands in a header, the task in the request",
        from: 'TikTok gives the whole form, the wire leaves out the older leads',
      },
    },
    recorded,
    seen: () => counts,
  };
}

export const leadParts = (options: LeadOptions = {}): readonly SpeakerPart[] => [
  formsAndLeads(options),
  resultsPart(options),
];
