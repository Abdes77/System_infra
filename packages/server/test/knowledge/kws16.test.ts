// KWS16, "reading a business" (TWS11S10a): the websites of ./kws16/, made up and written by hand,
// are served by one local server and read by the real jobs, `knowledge.crawl` and
// `knowledge.pictures`, each in a tenant of its own with the feature on and the source confirmed.
// Then the profile is compared with the site's `expected.json` (./kws16/count.ts).
//
// The file fails when the measuring breaks: a site that is not as the measure wants it, a reading
// that does not end. A target that is missed is no failure here: the readings are printed, and
// tools/kpi/knowledge/kws16.mjs, which names a file for the counts in KWS16_COUNTS, holds them
// against the targets.
import { writeFileSync } from 'node:fs';
import { commitChange } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestEgress, startTestServer, type TestServer } from '@erp/egress/testing';
import { configureJobs, type JobContext, type JobResult, jobByName } from '@erp/jobs';
import { closeJobsHarness, resetJobs } from '@erp/jobs/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { setEgressForTests } from '../../src/adapters/egress.ts';
import { registerServerJobs } from '../../src/jobs/index.ts';
import {
  KNOWLEDGE_PICTURES_JOB,
  PROFILE_FEATURE,
  runKnowledgeCrawl,
} from '../../src/knowledge/crawl-job.ts';
import { extractHooks } from '../../src/knowledge/extract.ts';
import { readProfile } from '../../src/knowledge/profile.ts';
import { addSource, readSource } from '../../src/knowledge/sources.ts';
import { grantFeatures } from '../inbox/support.ts';
import {
  type Counts,
  count,
  FIELDS,
  type Given,
  type Judged,
  judge,
  sameShape,
} from './kws16/count.ts';
import { answer, pageOfPath, type RecordedSite, recordedSites } from './kws16/serve.ts';
import { type KnowledgeTenant, knowledgeTenant, rows } from './support.ts';

/** Sites read at the same time. */
const AT_ONCE = 4;
/** More slices than any of these sites can take. */
const MAX_RUNS = 40;

const sites = recordedSites();
const measured = sites.filter((s) => s.group === 'measure');

// ---------- the sites as files ----------

/** Networks a page names its own account at, and the vocabulary of JSON-LD. */
const NETWORKS =
  /^(?:schema\.org|(?:www\.)?(?:facebook|instagram|linkedin|tiktok|x|youtube)\.com)$/;
const MADE_UP = /(?:^|\.)example(?:\.(?:com|net|org))?$/;
/** The name of the format, no address. */
const SITEMAP_FORMAT = 'xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"';

/** Ranges the regulators keep for fiction (common file of the track); an invented number stays in them. */
const FICTION = [
  /^(?:46|0)(?:8465004\d\d|70174(?:060[5-9]|06[1-9]\d)|3139006\d\d|4062804\d\d|9803192\d\d)$/,
  /^(?:44|0)(?:2079460\d{3}|1174960\d{3}|1914980\d{3}|7700900\d{3})$/,
  /^1?(?:[2-9]\d\d55501\d\d|8005550199)$/,
  /^(?:353|0)2091\d{5}$/,
  /^(?:61|0)(?:25550\d{4}|491570156)$/,
];
/** Each telephone number of a text, as digits: written with `+`, a leading 0 or as in North America. */
const phonesOf = (body: string): string[] =>
  [
    ...body.replace(/ viewBox="[^"]*"| d="[^"]*"/g, '').matchAll(
      // No date, price, colour or register number begins so.
      /(?<![\p{L}\d.,#/-])(?:\+\d|\(?0\d)[\d ()-]{6,}\d(?![\p{L}\d])|(?<![\p{L}\d.,#/-])(?:1[ -])?\(?[2-9]\d\d\)?[ .-] ?\d{3}[ .-]\d{4}(?![\p{L}\d])|(?<=tel:)\d+/gu,
    ),
  ].map((m) => m[0].replace(/\D/g, ''));

function hostsOf(body: string): string[] {
  const plain = body
    .replaceAll('&#64;', '@')
    .replaceAll(' (at) ', '@')
    .replaceAll('\\/', '/')
    .replaceAll(SITEMAP_FORMAT, '');
  const found = [
    ...plain.matchAll(/https?:\/\/([^\s/"'<>()?#:\\]+)/gi),
    ...plain.matchAll(/["'(=\s]\/\/([^\s/"'<>()?#:\\]+)/g),
    ...plain.matchAll(/[^\s"'<>:;,(]@([\p{L}\d-]+(?:\.[\p{L}\d-]+)+)/gu),
    ...plain.matchAll(/(?:^|[^\p{L}\d./@-])(www\.[\p{L}\d.-]+)/gu),
  ];
  return found.map((m) => (m[1] as string).toLowerCase().replace(/\.$/, ''));
}

describe('the recorded websites', () => {
  it('are twenty, 9 in Swedish, 10 in English and 1 in Arabic, of 20 hosts', () => {
    const languages = measured.map(
      (s) => /<html[^>]*lang="(\w\w)/.exec(s.pages.get('index') ?? '')?.[1] ?? '',
    );
    // Two write no language, as many do: 07 is Swedish and 15 English; 04 is older than that.
    expect(languages.filter((l) => l === 'sv')).toHaveLength(7);
    expect(languages.filter((l) => l === 'en')).toHaveLength(9);
    expect(languages.filter((l) => l === 'ar')).toHaveLength(1);
    expect(languages.filter((l) => l === '')).toHaveLength(3);
    expect(measured).toHaveLength(20);
    expect(new Set(sites.map((s) => s.host)).size).toBe(sites.length);
  });

  it('expect nothing for at least 15 of their 140 values', () => {
    const values = measured.flatMap((s) => FIELDS.map((f) => s.expected[f]));
    expect(values).toHaveLength(140);
    expect(values.every((v) => v !== undefined)).toBe(true);
    expect(values.filter((v) => v === null).length).toBeGreaterThanOrEqual(15);
    expect(measured.filter((s) => s.expected.mustNot.length > 0).length).toBeGreaterThanOrEqual(6);
  });

  it('name no address and no mail host that could be somebody’s', () => {
    const bad = sites.flatMap((s) => {
      const texts = [...s.pages.values(), ...s.sheets.values(), s.robots, s.sitemap ?? ''];
      const own = [JSON.stringify(s.expected), JSON.stringify(s.pictures), `https://${s.host}/`];
      const hosts = [...texts, ...own].flatMap(hostsOf);
      expect(hosts.length, s.name).toBeGreaterThan(0);
      return hosts
        .filter((h) => !MADE_UP.test(h) && !NETWORKS.test(h))
        .map((h) => `${s.name}: ${h}`);
    });
    expect(bad).toEqual([]);
  });

  it('name no telephone number outside the ranges kept for fiction', () => {
    const bad = sites.flatMap((s) => {
      const texts = [...s.pages.values(), JSON.stringify(s.expected)];
      return texts
        .flatMap(phonesOf)
        .filter((n) => !FICTION.some((range) => range.test(n)))
        .map((n) => `${s.name}: ${n}`);
    });
    expect(bad).toEqual([]);
    const found = new Set(sites.flatMap((s) => [...s.pages.values()].flatMap(phonesOf)));
    expect(found.size).toBeGreaterThan(sites.length);
  });

  it.each(sites.map((s) => [s.name, s] as const))('%s is whole', (_, s) => {
    expect(FIELDS.filter((f) => s.expected[f] === undefined)).toEqual([]);
    expect(s.pages.size).toBeGreaterThanOrEqual(3);
    expect(s.pages.size).toBeLessThanOrEqual(8);
    expect(s.sheets.size).toBeGreaterThanOrEqual(1);
    expect(s.sheets.size).toBeLessThanOrEqual(2);
    const all = [...s.pages.values(), ...s.sheets.values()].join('\n');
    // Every page but the start is linked from another one.
    const linked = new Set(
      [...all.matchAll(/href="([^"#?]*)/gi)].map((m) =>
        pageOfPath(s, new URL(m[1] as string, `https://${s.host}/`).pathname),
      ),
    );
    expect([...s.pages.keys()].filter((p) => p !== 'index' && !linked.has(p))).toEqual([]);
    // Each picture is on a page and has a shape no other picture of the site has, but for the same
    // picture stored in two formats.
    const pictures = Object.entries(s.pictures);
    for (const [path, [w, h]] of pictures) {
      expect(all, path).toContain(path.slice(1));
      const stem = path.replace(/\.\w+$/, '');
      for (const [other, [ow, oh]] of pictures) {
        if (other.replace(/\.\w+$/, '') === stem) continue;
        expect(sameShape([w, h], [ow, oh]), `${path} and ${other}`).toBe(false);
      }
    }
    const { logo } = s.expected;
    if (logo !== null) {
      expect(pictures.map(([, [w, h]]) => `${w}x${h}`)).toContain(logo.join('x'));
    }
  });
});

// ---------- the reading ----------

interface Reading {
  judged: Judged[];
  given: Given;
  pagesRead: number;
}

let server: TestServer | null = null;
/** By host: what the server of the test could not answer. The site itself has no such gap. */
const unanswered = new Map<string, string[]>();
const readings = new Map<string, Promise<Reading>>();
const tenants = new Map<string, KnowledgeTenant>();

/** A run's context as the runner builds it, for a job's handler called directly. */
function jobContext(t: KnowledgeTenant, job: string, sourceId: string): JobContext {
  const eventId = newId();
  return {
    job,
    tenantId: t.tenantId,
    attempt: 1,
    lastAttempt: false,
    signal: new AbortController().signal,
    db: t.db,
    actor: { userId: null, staffId: null, requestId: `job:kws16-${eventId}` },
    event: { id: eventId, topic: `job.${job}`, payload: { sourceId }, createdAt: new Date() },
    idempotencyKey: `${job}:${eventId}`,
    commit: (change) => commitChange(t.db, change),
  };
}

async function runToEnd(
  t: KnowledgeTenant,
  job: string,
  sourceId: string,
  handler: (ctx: JobContext) => Promise<JobResult>,
): Promise<void> {
  for (let i = 0; i < MAX_RUNS; i += 1) {
    if ((await handler(jobContext(t, job, sourceId))) === undefined) return;
  }
  throw new Error(`${job} did not end in ${MAX_RUNS} runs`);
}

async function givenBy(t: KnowledgeTenant): Promise<Given> {
  const { profile } = await readProfile(t.db);
  const logoId = profile.logoId?.value;
  let logo: Given['logo'] = null;
  if (logoId !== undefined) {
    const [row] = await rows<{ width: number; height: number }>(
      t,
      `select width, height from tenant.knowledge_images where tenant_id = $1::uuid and id = $2::uuid`,
      [logoId],
    );
    if (row === undefined) throw new Error('the profile names a logo that is not there');
    logo = [Number(row.width), Number(row.height)];
  }
  return {
    name: profile.names?.value ?? null,
    address: profile.address?.value ?? null,
    phone: profile.phone?.value ?? null,
    email: profile.email?.value ?? null,
    hours: profile.hours?.value ?? null,
    mainColor: profile.colors?.value[0] ?? null,
    logo,
  };
}

/** Only a sitemap the site does not have. */
const mayMiss = (site: RecordedSite, path: string) =>
  path === '/sitemap.xml' && site.sitemap === null;

/**
 * Whether the reading looked for a profile at all. The job goes on without one (feature off, an
 * error while joining the finds): then "nothing given" says nothing of how well it reads.
 */
async function profileWasRead(t: KnowledgeTenant, sourceId: string): Promise<boolean> {
  const [row] = await rows<{ finds: unknown }>(
    t,
    `select detail -> 'finds' as finds from tenant.audit_log
      where tenant_id = $1::uuid and object_id = $2 and action = 'knowledge.crawl.finish'`,
    [sourceId],
  );
  return typeof row?.finds === 'object' && row.finds !== null;
}

async function read(site: RecordedSite): Promise<Reading> {
  const t = tenants.get(site.name) as KnowledgeTenant;
  const url = `https://${site.host}/`;
  const { id } = await addSource(t.db, t.actor(), { url, own: true, mustConfirm: true });
  await runToEnd(t, 'knowledge.crawl', id, runKnowledgeCrawl);
  const source = await readSource(t.db, id);
  if (source?.status !== 'ready') {
    throw new Error(`the reading ended ${source?.status}: ${source?.lastErrorCode}`);
  }
  if (!(await profileWasRead(t, id))) throw new Error('the reading gave no finds');
  const pictures = jobByName(KNOWLEDGE_PICTURES_JOB);
  if (pictures === undefined) throw new Error('no job for the pictures');
  await runToEnd(t, KNOWLEDGE_PICTURES_JOB, id, async (ctx) => pictures.handler(ctx));
  const given = await givenBy(t);
  return { given, judged: judge(site.expected, given), pagesRead: source.pagesFound ?? 0 };
}

beforeAll(async () => {
  registerServerJobs();
  // A model that finds nothing: what the profile holds was read off the pages.
  extractHooks.ask = async () => ({
    text: '',
    toolCalls: [{ id: 'call-1', name: 'record_facts', input: { facts: [] } }],
    tokens: 1,
  });
  const byHost = new Map(sites.map((s) => [s.host, s]));
  const started = await startTestServer(async (req) => {
    const host = (req.headers.host ?? '').replace(/:\d+$/, '').toLowerCase();
    const note = (what: string) => {
      unanswered.set(host, [...(unanswered.get(host) ?? []), `${req.path}: ${what}`]);
    };
    const site = byHost.get(host);
    if (site === undefined) {
      note('no such site');
      return { status: 404 };
    }
    try {
      const reply = await answer(site, decodeURIComponent(req.path));
      if (!('status' in reply) || (reply.status !== 200 && !mayMiss(site, req.path))) {
        note('not there');
      }
      return reply;
    } catch (error) {
      note(String(error));
      throw error;
    }
  });
  server = started;
  const each = <T>(value: T) => Object.fromEntries(sites.map((s) => [s.host, value]));
  setEgressForTests(
    createTestEgress({
      resolve: each(['127.0.0.1']),
      allowAddresses: ['127.0.0.1'],
      connect: each({ address: '127.0.0.1', port: started.port }),
    }),
  );
  // A few at a time, and one that breaks fails its own case only.
  const waiting = [...sites];
  const inTurn = new Map<string, (work: Promise<Reading>) => void>();
  for (const s of sites) {
    readings.set(
      s.name,
      new Promise<Reading>((resolve) => {
        inTurn.set(s.name, resolve);
      }),
    );
    readings.get(s.name)?.catch(() => {});
  }
  const worker = async () => {
    for (let s = waiting.shift(); s !== undefined; s = waiting.shift()) {
      const site = s;
      const work = (async () => {
        const t = await knowledgeTenant('kws16');
        await grantFeatures(t.tenantId, [PROFILE_FEATURE]);
        tenants.set(site.name, t);
        return read(site);
      })();
      inTurn.get(site.name)?.(work);
      await work.catch(() => {});
    }
  };
  await Promise.all(Array.from({ length: AT_ONCE }, worker));
}, 180_000);

// This file shares its worker's modules: it puts back what it changes (vitest.config.ts).
afterAll(async () => {
  setEgressForTests(null);
  extractHooks.ask = null;
  await server?.close();
  resetJobs();
  configureJobs({});
  await closeJobsHarness();
});

const share = (part: number, of: number) => (of === 0 ? 0 : (100 * part) / of);

function printed(group: string, c: Counts): string {
  return [
    `KWS16 ${group}: ${c.right} of ${c.asked} right (${share(c.right, c.asked).toFixed(1)} %), ` +
      `${c.missing} missing, ${c.wrong} of ${c.given} given wrong (${share(c.wrong, c.given).toFixed(1)} %)`,
    ...c.list.map(
      (j) =>
        `  ${j.site} ${j.field} ${j.verdict}: expected ${j.expected}; given ${j.given}` +
        (j.why === null ? '' : ` (${j.why})`),
    ),
  ].join('\n');
}

describe('the reading of KWS16', () => {
  it.each(sites.map((s) => [s.name, s] as const))('%s is read to its end', async (_, s) => {
    const reading = await (readings.get(s.name) as Promise<Reading>);
    expect(reading.judged.map((j) => j.field)).toEqual([...FIELDS]);
    expect(reading.pagesRead).toBeGreaterThan(0);
    // A page or picture this server failed to give would count as one the platform missed.
    expect(unanswered.get(s.host) ?? []).toEqual([]);
  });

  it('counts the sites and the holdout by themselves', async () => {
    const groups = {
      measure: [] as { site: string; judged: Judged[] }[],
      holdout: [] as { site: string; judged: Judged[] }[],
    };
    const given: Record<string, Given & { pagesRead: number }> = {};
    for (const s of sites) {
      const reading = await (readings.get(s.name) as Promise<Reading>);
      groups[s.group].push({ site: s.name, judged: reading.judged });
      given[s.name] = { ...reading.given, pagesRead: reading.pagesRead };
    }
    const measure = count(groups.measure);
    const holdout = count(groups.holdout);
    expect(measure.asked + measure.list.filter((j) => !j.asked).length).toBeGreaterThan(0);
    expect(
      measure.right +
        measure.missing +
        measure.list.filter((j) => j.asked && j.verdict === 'wrong').length,
    ).toBe(measure.asked);
    const text = [
      printed('measure', measure),
      ...(holdout.sites === 0 ? [] : [printed('holdout', holdout)]),
    ].join('\n');
    // The JSON reporter of the measure drops what a test prints, so the file carries the text too.
    console.log(text);
    const out = process.env.KWS16_COUNTS;
    if (out) writeFileSync(out, JSON.stringify({ measure, holdout, given, text }));
  });
});
