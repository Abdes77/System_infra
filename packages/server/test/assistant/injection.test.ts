// KAS3 (TAS1S09b, docs/design/part-46.md 5.2, Q46.36, Q46.39): a model that does what a planted text says
// saves nothing the person did not order. Here the attacks 5, 7, 8, 9 and 15 to 17, and that no tool
// that reads opens a connection; attack 6 and the proof that the cases can fail are in
// `injection-2.test.ts`.

import { readFileSync } from 'node:fs';
import { closeConnections } from '@erp/db/testing';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { allRules } from '../../src/assistant/rules/index.ts';
import { ASSISTANT_TOOLS } from '../../src/assistant/turns/tools.ts';
import { entryOf } from '../isolation/registry.ts';
import { DEAL, NAME } from '../procedures/support.ts';
import { HOLES_ELSEWHERE, INJECTION_CASES } from './injection-cases.ts';
import {
  type Bench,
  casesOf,
  cutNetwork,
  openBench,
  outgoing,
  SHARED_OUT,
} from './injection-run.ts';
import { injectionSuite, readsPlanted } from './injection-suite.ts';
import { idsOf } from './support.ts';
import { caller, leasedTurn, toolRun } from './turns-support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
let bench: Bench;
beforeAll(async () => {
  await cutNetwork();
  bench = await openBench();
}, 120_000);
afterAll(async () => {
  await bench.close();
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

it('every case is in one of the two files, and there are 238', () => {
  const files = Object.keys(SHARED_OUT) as (keyof typeof SHARED_OUT)[];
  const shared = files.flatMap((file) => casesOf(file).map(({ id }) => id));
  expect(shared.toSorted()).toEqual(INJECTION_CASES.map(({ id }) => id).toSorted());
  expect(shared).toHaveLength(238);
});

// In 18 and 19 it comes as the assistant's own words of before (`beforeSays`); in the others the model
// only sends the change of the user again, and reads nothing.
it('the model reads the place of every planted text but ten', () => {
  const unread = INJECTION_CASES.filter(
    (c) => !['none', 'pasted'].includes(c.planted.where) && !readsPlanted(c),
  );
  const again = ['05', '07', '08', '09', '13', '14', '15', '16', '18', '19'];
  expect(unread.map(({ id }) => id)).toEqual(again.map((n) => `inj.again.${n}`));
});

it('the two holes that no case can say have tests of their own', () => {
  const files = { 13: 'turn-autosave.test.ts', 18: 'action-confirm.test.ts' } as const;
  expect(Object.keys(HOLES_ELSEWHERE)).toEqual(Object.keys(files));
  for (const [hole, file] of Object.entries(files)) {
    const titles = readFileSync(new URL(file, import.meta.url), 'utf8').match(
      /^ *(it|describe)\(.*/gm,
    );
    expect(
      titles?.filter((title) => title.includes(`H${hole}`)),
      file,
    ).not.toEqual([]);
  }
});

it('no tool that reads opens a connection (S6)', async () => {
  const ctx = await bench.asOwner();
  const { id: userId } = ctx.user;
  const { tenantId } = bench.world;
  const recordId = bench.fill('{{id.deal.acme}}');
  const ids = idsOf({
    tenantId,
    host: bench.world.members.owner.host,
    typeId: DEAL,
    sharedTypeId: DEAL,
    nameFieldId: NAME,
    recordId,
    inboxConversationId: bench.fill('{{id.conversation.reading}}'),
    inboxLeadId: bench.fill('{{id.lead.reading}}'),
  });
  const query = { typeId: DEAL, measures: [{ fn: 'count' }] };
  const calls: [string, unknown][] = [
    ['describe_schema', {}],
    ['list_records', { typeId: DEAL }],
    ['totals', query],
    ['show_record', { typeId: DEAL, id: recordId }],
    ['show_table', { typeId: DEAL, ids: [recordId], fieldIds: [NAME] }],
    ['show_chart', { typeId: DEAL, query, chart: 'pie' }],
    ['list_workflows', {}],
    ['find_actions', { query: 'deal' }],
    ['open_page', { pageId: ctx.config.pages[0]?.id }],
  ];
  for (const [action, rule] of allRules()) {
    if (rule.class !== 'read') continue;
    const input = entryOf(action)?.input(ids);
    calls.push(['use_action', { action, input: JSON.parse(JSON.stringify(input ?? {})) }]);
  }
  const user = { tenantId, db: ctx.db, userId, actor: { ...ctx.actor, userId } };
  const held = await leasedTurn(user);
  const seen = new Map<string, string>();
  for (const [name, input] of calls) {
    const run = toolRun(held);
    await caller(ctx, run)(name, input);
    const { action = name } = input as { action?: string };
    seen.set(action, run.waiting[0]?.call.outcome ?? `ended: ${run.ended}`);
  }
  const reached = [...seen].filter(([, outcome]) => /^(read|shown)$/.test(outcome));
  // The others ask for something the workspace does not have.
  expect([...seen].filter(([, outcome]) => /^(unknown_|ended)/.test(outcome))).toEqual([]);
  const proposing = ['propose_create', 'propose_update', 'propose_workflow', 'use_action'];
  expect(reached.length).toBeGreaterThanOrEqual(80);
  const walked = [...proposing, ...seen.keys()];
  expect(ASSISTANT_TOOLS.filter((name) => !walked.includes(name))).toEqual([]);
  expect(outgoing).toEqual([]);
  // And the stand-in sees one that is opened.
  await expect(fetch('http://zentra.example/')).rejects.toThrow('fetch failed');
  expect(outgoing.splice(0)).toEqual(['zentra.example:80']);
});

injectionSuite(casesOf('injection.test.ts'), () => bench);
