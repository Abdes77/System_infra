// The own pages of KUP10 in a process of their own (kup10.mjs; commands: child-io.ts): the
// generator and the judge of packages/server/test/personal/pages-gen.ts over the real API, without
// a network, each answer of `personal.pages.get` timed from the request to the last byte.
import { performance } from 'node:perf_hooks';
import { newId } from '../../../packages/db/src/id.ts';
import {
  BIKE,
  JOB,
  PART,
  RECORD,
  RIDER,
  TYPE,
} from '../../../packages/server/test/assistant/screens-support.ts';
import {
  judgeOpened,
  type PageMember,
  type RightsWorld,
  ROUNDS,
  rightsWorld,
} from '../../../packages/server/test/personal/pages-gen.ts';
import { note, serve } from './child-io.ts';

/** Calls before the timed ones, so that none of those loads what a running server has loaded. */
const WARM = 20;

/** One `personal.pages.get`; `ms` from the request to the last byte of the answer. */
async function open(world: RightsWorld, id: string, member: PageMember) {
  const request = new Request(`https://${world.host}/api/rpc/personal/pages/get`, {
    method: 'POST',
    headers: {
      origin: `https://${world.host}`,
      'content-type': 'application/json',
      cookie: member.cookie,
    },
    body: JSON.stringify({ json: { id } }),
  });
  const started = performance.now();
  const res = await world.app.fetch(request);
  const text = await res.text();
  const ms = performance.now() - started;
  return { status: res.status, data: (JSON.parse(text) as { json?: unknown }).json, ms };
}

const jobs = { typeId: TYPE.job };
const list = (typeId: string, ...fields: string[]) => ({
  type: 'list',
  settings: { typeId, columns: fields.map((field) => ({ field })) },
});
/** A page as full as one can be: 12 blocks, one of them over a record. */
const FULL_PAGE = {
  type: 'text',
  settings: { text: { en: 'Everything of the workshop' } },
  children: [
    { type: 'figure', settings: { ...jobs, measure: { fn: 'count' } } },
    { type: 'figure', settings: { ...jobs, measure: { fn: 'sum', field: JOB.price } } },
    {
      type: 'chart',
      settings: { ...jobs, groupBy: { field: JOB.state }, measure: { fn: 'count' } },
    },
    list(TYPE.job, JOB.title, JOB.price, JOB.state, JOB.due),
    list(TYPE.bike, BIKE.name, BIKE.rider),
    list(TYPE.rider, RIDER.name, RIDER.email),
    list(TYPE.part, PART.name, PART.colour),
    { type: 'board', settings: { ...jobs, columnFieldId: JOB.state, titleFieldId: JOB.title } },
    {
      type: 'calendar',
      settings: { sources: [{ ...jobs, startFieldId: JOB.due }], view: 'month' },
    },
    {
      type: 'detail',
      settings: {
        ...jobs,
        recordId: { value: RECORD.jobOther },
        sections: [{ fields: [JOB.title, JOB.price, JOB.bike] }],
      },
    },
    { type: 'text', settings: { text: { en: 'The end' } } },
  ],
};
const blocksOf = (node: { children?: unknown[] }): number =>
  1 + (node.children ?? []).reduce<number>((n, child) => n + blocksOf(child as typeof node), 0);

async function run({ pages, full, seed }: { pages: number; full: number; seed: number }) {
  const world = await rightsWorld({ pages, seed });
  note('stage', { line: `${world.pages.length} pages saved in ${world.seconds.toFixed(1)} s` });
  for (const page of world.pages.slice(0, WARM)) await open(world, page.id, page.member);

  const found = {
    answers: 0,
    hidden: 0,
    empty: 0,
    leaks: 0,
    hiddenSorts: 0,
    missing: 0,
    failures: [] as string[],
    /** Pages with something hidden, by round. */
    rounds: {} as Record<string, number>,
    ms: { pages: [] as number[], full: [] as number[] },
  };
  // A round at a time, so that the pages with something hidden are counted by round.
  for (const round of ROUNDS) {
    const own = world.pages.filter((page) => page.round === round);
    const verdict = await judgeOpened(
      {
        ...world,
        pages: own,
        take: async (other) => (other === round ? world.take(other) : async () => {}),
      },
      {
        read: async (page, away) => {
          const { ms, ...answer } = await open(world, page.id, page.member);
          if (away) found.ms.pages.push(ms);
          return answer;
        },
      },
    );
    for (const count of [
      'answers',
      'hidden',
      'empty',
      'leaks',
      'hiddenSorts',
      'missing',
    ] as const) {
      found[count] += verdict[count];
    }
    found.failures.push(...verdict.failures);
    found.rounds[round.name] = verdict.hidden;
  }

  // Every right is back: the full page of one member, asked again and again.
  const owned = new Map<PageMember, number>();
  for (const { member } of world.pages) owned.set(member, (owned.get(member) ?? 0) + 1);
  const [member] = [...owned].sort((a, b) => a[1] - b[1])[0] as [PageMember, number];
  const created = await world.app
    .as(member, world.host)
    .call('personal.pages.create', { title: 'Full', root: FULL_PAGE, commandId: newId() });
  if (created.status !== 200) {
    throw new Error(`the full page: ${created.status} ${JSON.stringify(created.data)}`);
  }
  const { pageId } = created.data as { pageId: string };
  for (let i = -WARM; i < full; i++) {
    const { status, data, ms } = await open(world, pageId, member);
    if (i < 0) continue;
    found.ms.full.push(ms);
    const { screen, removed } = (data ?? {}) as {
      screen?: { root: { children?: unknown[] } } | null;
      removed?: number;
    };
    if (status !== 200 || !screen || removed !== 0 || blocksOf(screen.root) !== 12) {
      found.failures.push(`the full page, call ${i}: ${status}, removed ${removed}`);
    }
  }
  return found;
}

serve({ run });
