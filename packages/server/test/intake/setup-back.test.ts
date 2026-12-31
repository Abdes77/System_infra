// The way back of an import's set-up, and the way of a person who may not change the workspace, walked as
// a client would (TIMPCS07a; autobuild/SPEC.md Q40.521, Q40.522, Q40.525, Q40.526;
// docs/design/part-40-settings.md P11, P12). The client is `setup-client.ts`: it knows the id of the project
// and asks the server for all else. The way there, `setUp`, is proven in `setup.test.ts`.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ConfigObject, DraftOp, LiveObject } from '@erp/config';
import { getDraft, getPublished } from '@erp/config/server';
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { templatesDir } from '../../../../tools/seed/templates.mjs';
import type { RunCounts } from '../../src/intake/store.ts';
import { setTemplateSetup } from '../../src/intake/template-setup.ts';
import { runIntakeSweep } from '../../src/jobs/intake-sweep.ts';
import { b64, png } from '../branding/images.ts';
import { contextOf } from '../files/jobs-support.ts';
import {
  draft,
  fills,
  liveOf,
  type Person,
  planOf,
  publishDraft,
  recordType,
  table,
  unchangedBy,
  validCall,
} from '../isolation/intake-setup-cases/support.ts';
import { objectOf, ROLE_IDS, STAGE } from '../procedures/support.ts';
import {
  type Asks,
  type Choice,
  Cut,
  crmPlace,
  type Here,
  LOOK,
  type Look,
  OLD_SYSTEM,
  type OldSystem,
  type PlanView,
  projectWith,
  type Send,
  setUp,
  takeBack,
  type View,
  wireOf,
} from './setup-client.ts';
import { addRun, sql } from './support.ts';

const json = (path: string) => JSON.parse(readFileSync(join(templatesDir, path), 'utf8'));
beforeAll(() => {
  // As the entry of the client app does (`apps/client/server/index.ts`).
  setTemplateSetup({ [json('crm/template.json').id]: json('crm/intake/setup.json') });
});
afterAll(async () => {
  setTemplateSetup({});
  await closeConnections();
});

/** A test makes a workspace or two and walks through it. */
const TEST_MS = 60_000;
const ASKS: Asks = { plan: () => OLD_SYSTEM.plan, look: () => LOOK };

// ---------- where it stands ----------

const versionIn = async (place: Here) => (await getPublished(place.db))?.version as number;
/** What is published, without the counts of changes. */
const publishedIn = async (place: Here) =>
  (await liveOf(place))
    .map(({ rev: _, ...object }) => object)
    .sort((a, b) => (a.id < b.id ? -1 : 1));
type Published = Awaited<ReturnType<typeof publishedIn>>;
const ofKind = (live: Published, kind: LiveObject['kind']) => live.filter((o) => o.kind === kind);
const idOf = (live: Published, key: string) =>
  live.find((o) => o.kind === 'record_type' && o.key === key)?.id;

const viewOf = (place: Here, projectId: string) =>
  validCall<View>(place, place.people.owner, 'intake.setup.get', { projectId });
const planIn = (place: Here, projectId: string) =>
  validCall<PlanView>(place, place.people.owner, 'intake.plan.get', { projectId });

/** All that taking back leaves, but the ids of what is not made yet: they are new each time. */
async function standOf(place: Here, projectId: string) {
  const { revision: _, items, ...view } = await viewOf(place, projectId);
  const { plan, planVersion, needs, issues } = await planIn(place, projectId);
  return {
    published: await publishedIn(place),
    draftIsOpen: (await getDraft(place.db))?.open,
    view,
    items: items.map(({ objectId: _object, optionIds, ...item }) => ({
      ...item,
      options: Object.keys(optionIds ?? {}),
    })),
    plan,
    planVersion,
    needs,
    issues,
  };
}

/** A workspace whose set-up was brought to its end, and what was published before. */
async function settled({
  place,
  old = OLD_SYSTEM,
  asks = ASKS,
}: {
  place?: Here;
  old?: OldSystem;
  asks?: Asks;
} = {}) {
  const at = place ?? (await crmPlace());
  const { owner } = at.people;
  const before = { version: await versionIn(at), live: await publishedIn(at) };
  const projectId = await projectWith(at, owner, old);
  expect(await setUp(wireOf(at, owner).send, projectId, asks)).toMatchObject({ state: 'settled' });
  return { place: at, owner, projectId, before, live: await publishedIn(at) };
}

// ---------- the uncut way ----------

const GET = 'intake.setup.get';
const ROLLBACK = 'builder.rollback';
const REVERT = 'intake.setup.revert';
/** The calls of a client nobody disturbs. */
const CALLS = [GET, ROLLBACK, GET, REVERT, GET];

/** The way back once, for all tests that look at it or compare with it. */
async function walkOnce() {
  const walk = await settled();
  const { place, owner, projectId } = walk;
  const { send, trace } = wireOf(place, owner);
  const undo: View['undo'][] = [];
  const seen: Send = async (path, input) => {
    const answer = await send(path, input);
    if (path === GET) undo.push((answer.data as View).undo);
    return answer;
  };
  const end = await takeBack(seen, projectId);
  return { ...walk, end, trace, undo, stand: await standOf(place, projectId) };
}
let walked: ReturnType<typeof walkOnce> | undefined;
const whole = () => {
  walked ??= walkOnce();
  return walked;
};

describe('the way back', () => {
  it(
    'taken back: the plan and all that is published are those of before; then the whole way goes again, with new record types',
    async () => {
      const { place, owner, projectId, before, live, end, trace, undo, stand } = await whole();
      // The round changed roles and made a theme: these are taken back as well.
      expect(ofKind(live, 'role')).not.toEqual(ofKind(before.live, 'role'));
      expect(ofKind(live, 'theme')).toHaveLength(1);

      expect(end).toEqual({ state: 'back' });
      expect(trace).toEqual(CALLS);
      expect(undo).toEqual([
        {
          possible: true,
          toVersion: before.version,
          expectedVersion: before.version + 1,
          next: 'rollback',
        },
        { possible: true, toVersion: null, expectedVersion: null, next: 'revert' },
        { possible: false, toVersion: null, expectedVersion: null, next: null },
      ]);
      expect(stand.published).toEqual(before.live);
      expect(stand.plan).toEqual(OLD_SYSTEM.plan);
      expect(stand.view).toMatchObject({
        state: 'proposed',
        current: true,
        problems: [],
        look: LOOK,
      });

      const again = wireOf(place, owner);
      const plan = () => {
        throw new Error('the server has the plan');
      };
      const second = await setUp(again.send, projectId, { plan, look: plan });
      expect(second).toMatchObject({
        state: 'settled',
        plan: { needs: { types: 0, fields: 0, options: 0 } },
      });
      // The proposal that taking back left is good as it stands: it is not made again.
      expect(again.trace).toEqual([
        'intake.plan.get',
        GET,
        'intake.setup.ops',
        'builder.draftApply',
        'builder.publish',
        'intake.setup.settle',
        'intake.plan.get',
      ]);
      const now = await publishedIn(place);
      const named = (objects: Published) => objects.map(({ kind, key }) => `${kind} ${key}`).sort();
      expect(named(now)).toEqual(named(live));
      for (const key of ['x_product', 'x_property', 'x_job']) {
        expect(idOf(now, key), key).toEqual(expect.any(String));
        expect(idOf(now, key), key).not.toBe(idOf(live, key));
      }
    },
    TEST_MS,
  );

  for (const path of [ROLLBACK, REVERT]) {
    it(
      `cut back: after ${path}, and started anew`,
      async () => {
        const { place, owner, projectId, before } = await settled();
        const cutAfter = CALLS.indexOf(path) + 1;
        const first = wireOf(place, owner, { cutAfter });
        await expect(takeBack(first.send, projectId)).rejects.toThrow(Cut);
        expect(first.trace).toEqual(CALLS.slice(0, cutAfter));

        const again = wireOf(place, owner);
        expect(await takeBack(again.send, projectId)).toEqual({ state: 'back' });
        // It goes on where the first was cut off, and does nothing twice.
        expect(again.trace).toEqual(CALLS.slice(cutAfter));
        expect(await standOf(place, projectId)).toEqual((await whole()).stand);
        expect(await versionIn(place)).toBe(before.version + 2);
      },
      TEST_MS,
    );
  }

  // The same call again: the version it names is not the published one any more, a revert finds nothing.
  for (const path of [ROLLBACK, REVERT]) {
    const second = `${path} 409`;
    it(
      `cut back: the answer of ${path} is lost and the same call sent again`,
      async () => {
        const { place, owner, projectId, before } = await settled();
        const { send, trace } = wireOf(place, owner, { lose: [path] });
        expect(await takeBack(send, projectId)).toEqual({ state: 'back' });
        expect(trace).toEqual(CALLS.flatMap((call) => (call === path ? [call, second] : [call])));
        expect(await standOf(place, projectId)).toEqual((await whole()).stand);
        expect(await versionIn(place)).toBe(before.version + 2);
      },
      TEST_MS,
    );
  }

  for (const [refusals, how] of [
    [2, 'is carried out at the third try: the client learns that it is finished'],
    [Number.POSITIVE_INFINITY, 'is never carried out: the client gives up and says why'],
  ] as const) {
    it(
      `cut back: ${ROLLBACK} is refused and ${how}`,
      async () => {
        const { place, owner, projectId, live } = await settled();
        const { send, trace } = wireOf(place, owner);
        let tries = 0;
        // As when versions are being published at the same moment.
        const busy: Send = async (path, input) =>
          path === ROLLBACK && ++tries <= refusals
            ? { status: 409, data: { code: 'CONFLICT' } }
            : send(path, input);
        const end = takeBack(busy, projectId);
        if (refusals === 2) {
          expect(await end).toEqual({ state: 'back' });
          expect(trace).toEqual([GET, GET, ...CALLS]);
          expect(await standOf(place, projectId)).toEqual((await whole()).stand);
        } else {
          await expect(end).rejects.toThrow(`${ROLLBACK} was answered 409`);
          expect(tries).toBe(4);
          expect(await publishedIn(place)).toEqual(live);
        }
      },
      TEST_MS,
    );
  }
});

// ---------- a colleague ----------

/** Somebody puts an object of their own into the builder and publishes it. */
async function publishes(place: Here, who: Person, object: object) {
  const { rev: _, ...added } = object as ConfigObject;
  await draft(place, who, [{ op: 'add', object: added } as DraftOp]);
  await publishDraft(place, who);
}

describe('a colleague in the builder', () => {
  it(
    'colleague back: rolls the version back; the client learns that `revert` is next and ends the same',
    async () => {
      const { place, owner, projectId, before } = await settled();
      await validCall(place, place.people.colleague, ROLLBACK, { toVersion: before.version });
      const { send, trace } = wireOf(place, owner);
      expect(await takeBack(send, projectId)).toEqual({ state: 'back' });
      expect(trace).toEqual([GET, REVERT, GET]);
      expect(await standOf(place, projectId)).toEqual((await whole()).stand);
    },
    TEST_MS,
  );

  it(
    'colleague back: published something else since: the client stops and says so, and nothing changes',
    async () => {
      const { place, owner, projectId } = await settled();
      await publishes(place, place.people.colleague, recordType(newId(), 'x_theirs', 'Theirs'));
      const { send, trace } = wireOf(place, owner);
      const end = await unchangedBy(place, 'the client', () => takeBack(send, projectId));
      expect(end).toEqual({ state: 'later_version' });
      expect(trace).toEqual([GET]);
    },
    TEST_MS,
  );

  it(
    'colleague back: publishes between the answer and the call: `stale_base`, their change stays, and the client says so',
    async () => {
      const { place, owner, projectId, before, live } = await settled();
      const theirs = newId();
      let published: Published = [];
      const { send, trace } = wireOf(place, owner, {
        before: {
          [ROLLBACK]: async () => {
            await publishes(
              place,
              place.people.colleague,
              recordType(theirs, 'x_theirs', 'Theirs'),
            );
            published = await publishedIn(place);
          },
        },
      });
      const answers: unknown[] = [];
      const seen: Send = async (path, input) => {
        const answer = await send(path, input);
        if (path === ROLLBACK) answers.push(answer);
        return answer;
      };
      expect(await takeBack(seen, projectId)).toEqual({ state: 'later_version' });
      expect(answers).toMatchObject([
        { status: 409, data: { code: 'CONFLICT', data: { reason: 'stale_base' } } },
      ]);
      expect(trace).toEqual([GET, `${ROLLBACK} 409`, GET]);
      // Theirs beside all that the set-up made: nothing was undone.
      expect(published.map(({ id }) => id)).toContain(theirs);
      expect(published).toHaveLength(live.length + 1);
      expect(await publishedIn(place)).toEqual(published);
      expect(await versionIn(place)).toBe(before.version + 2);
    },
    TEST_MS,
  );
});

// ---------- only a look ----------

describe('a round that changed nothing but the look', () => {
  /** Deals alone, whose name the template has. */
  const deals: OldSystem = {
    tables: { deals: { Id: ['1'], Name: ['Boiler'] } },
    words: { fields: [], pipelines: [] },
    plan: planOf(table('deals', { typeKey: 'deal' }, fills('Name', { fieldKey: 'name' }))),
  };
  const logoIn = async (place: Here, size: number): Promise<string> => {
    const input = { purpose: 'logo', contentType: 'image/png', data: b64(png(size, size)) };
    const { owner } = place.people;
    return (await validCall<{ fileId: string }>(place, owner, 'builder.themeUpload', input)).fileId;
  };

  for (const has of ['a theme', 'no theme'] as const) {
    it(
      `only a look: taken back in a workspace with ${has}, the look of before stands`,
      async () => {
        const place = await crmPlace();
        if (has === 'a theme') {
          const body = {
            appName: 'Before',
            colors: { primary: '#102030' },
            logoFileId: await logoIn(place, 20),
          };
          const theme = { id: newId(), kind: 'theme', key: 'x_look', body };
          await publishes(place, place.people.colleague, theme);
        }
        const look: Look = { ...LOOK, logoFileId: await logoIn(place, 40) };
        const { owner, projectId, before, live } = await settled({
          place,
          old: deals,
          asks: { plan: () => deals.plan, look: () => look },
        });
        const themes = ofKind(before.live, 'theme');
        expect(themes).toHaveLength(has === 'a theme' ? 1 : 0);
        expect(ofKind(live, 'theme')).toMatchObject([{ body: { ...themes[0]?.body, ...look } }]);
        const others = (objects: Published) => objects.filter(({ kind }) => kind !== 'theme');
        expect(others(live)).toEqual(others(before.live));

        const { send, trace } = wireOf(place, owner);
        expect(await takeBack(send, projectId)).toEqual({ state: 'back' });
        expect(trace).toEqual(CALLS);
        const stand = await standOf(place, projectId);
        expect(stand.published).toEqual(before.live);
        expect(stand.plan).toEqual(deals.plan);
        // What was asked for stays asked for.
        expect(stand.view).toMatchObject({ state: 'proposed', look, problems: [] });
      },
      TEST_MS,
    );
  }
});

// ---------- a load ----------

describe('records of a load', () => {
  /** A settled set-up and a load that made one product: the record, and the run as a load leaves it. */
  async function loaded() {
    const at = await settled();
    const { place, owner, projectId, live } = at;
    const tenant = { tenantId: place.home.tenantId };
    const typeId = idOf(live, 'x_product') as string;
    const name = live.find(
      (o) => o.kind === 'field' && o.body.typeId === typeId && o.key === 'x_name',
    );
    const values = { [name?.id as string]: 'Boiler' };
    const { id } = await validCall<{ id: string }>(place, owner, 'records.create', {
      typeId,
      values,
    });
    const none = { rows: 0, created: 0, updated: 0, unchanged: 0, skipped: 0, failed: 0 };
    const objects = Object.fromEntries(
      Object.keys(OLD_SYSTEM.tables).map((key) => [
        key,
        key === 'products' ? { ...none, rows: 1, created: 1 } : none,
      ]),
    );
    const counts = { objects } as unknown as RunCounts;
    const runId = await addRun(tenant, { projectId, kind: 'load', state: 'done', counts });
    /** The client stops, and all the set-up made and the load wrote is there. */
    const stops = async (reason: string) => {
      const { send, trace } = wireOf(place, owner);
      const end = await unchangedBy(place, 'the client', () => takeBack(send, projectId));
      expect(end).toEqual({ state: reason });
      expect(trace).toEqual([GET]);
      expect(await publishedIn(place)).toEqual(live);
      const record = await validCall(place, owner, 'records.get', { typeId, id });
      expect(record).toMatchObject({ values });
    };
    return { ...at, tenant, runId, record: { typeId, id }, stops };
  }

  it(
    'load stands: with its ledger swept the client is told `records_stand`, and types, fields and records stay',
    async () => {
      const { place, tenant, runId, record, stops } = await loaded();
      await sql(
        tenant,
        `insert into tenant.intake_writes (tenant_id, command_id, run_id, seq, line, object_no, row_no,
                type_id, record_id, source_object, source_key, state)
         values ($1::uuid, $2::uuid, $3::uuid, 1, 1, 1, 1, $4::uuid, $5::uuid, 'products', 'i:p1',
                 'written')`,
        [newId(), runId, record.typeId, record.id],
      );
      await stops('records_stand');
      const clock = () => Date.now() + 31 * 86_400_000;
      for (let again = true; again; ) {
        const context = contextOf('intake.sweep', place.db, undefined);
        again = (await runIntakeSweep(context, { clock }))?.again?.afterSeconds === 0;
      }
      const ledger = 'select 1 from tenant.intake_writes where tenant_id = $1::uuid';
      expect(await sql(tenant, ledger)).toEqual([]);
      await stops('records_stand');
    },
    TEST_MS,
  );

  it(
    'load stands: undone, but the undo kept a record: the client is told `records_kept`',
    async () => {
      const { projectId, tenant, runId, stops } = await loaded();
      const undo = { removed: 0, restored: 0, kept: { changed: 1 } };
      const undoId = await addRun(tenant, {
        projectId,
        kind: 'undo',
        state: 'done',
        counts: { undo },
      });
      await sql(
        tenant,
        `update tenant.intake_runs set undone_by_run_id = $3::uuid
          where tenant_id = $1::uuid and id = $2::uuid`,
        [runId, undoId],
      );
      await stops('records_kept');
    },
    TEST_MS,
  );
});

// ---------- without the builder ----------

describe('a person who may not change the workspace', () => {
  const TASK = objectOf('record_type', 'task').id;
  /** Jobs are the tasks of the template, and stages are those it has. By the end of an item's key. */
  const uses: [item: string, id: string][] = [
    ['type:x_jobs', TASK],
    [':x_jobs:x_title', objectOf('field', 'title', TASK).id],
    [':x_jobs:x_starts', objectOf('field', 'due', TASK).id],
    [`:${STAGE}`, STAGE],
  ];
  /** Everything else is left out. */
  const choices: Asks['choices'] = (items) =>
    items.map(({ key }): Choice => {
      const mapTo = uses.find(([end]) => key.endsWith(end))?.[1];
      return mapTo === undefined ? { key, choice: 'leave' } : { key, choice: 'map', mapTo };
    });

  for (const [who, how] of [
    ['in a workspace without the feature', { builder: false }],
    ['without the grants', { owner: ROLE_IDS.sales }],
  ] as const) {
    it(
      `without builder: ${who} maps some items and leaves the rest, and the plan is settled`,
      async () => {
        const place = await crmPlace(how);
        const { owner } = place.people;
        const configured = async () => ({
          version: await versionIn(place),
          draft: await getDraft(place.db),
          live: await publishedIn(place),
        });
        const before = await configured();
        expect(before.draft?.open).toBe(false);
        const projectId = await projectWith(place, owner, OLD_SYSTEM);
        const plan = () => OLD_SYSTEM.plan;
        // Nobody was asked about the items yet: what is proposed is to make them.
        expect(await setUp(wireOf(place, owner).send, projectId, { plan })).toEqual({
          state: 'not_allowed',
        });

        const { send, trace } = wireOf(place, owner);
        let ops: unknown;
        const seen: Send = async (path, input) => {
          const answer = await send(path, input);
          if (path === 'intake.setup.ops') ops = answer.data;
          return answer;
        };
        const end = await setUp(seen, projectId, { plan, choices });
        expect(ops).toEqual({ state: 'nothing' });
        expect(trace).toEqual([
          'intake.plan.get',
          GET,
          'intake.setup.save',
          'intake.setup.ops',
          'intake.setup.settle',
          'intake.plan.get',
        ]);
        if (end.state !== 'settled') throw new Error(`the client ended with ${end.state}`);
        // Left: two types with three fields each, the property of a job and the pipeline of a deal; the
        // options of three of these fields (3, 2 and 2), and the seven stages the template has not.
        expect(end.plan.needs).toEqual({ types: 2, fields: 8, options: 14 });
        const { items } = await viewOf(place, projectId);
        const left = (kind: string) =>
          items.filter((item) => item.kind === kind && item.choice === 'leave');
        expect([left('type').length, left('field').length]).toEqual([2, 8]);
        const targets = end.plan.plan?.objects.map(({ target }) => target);
        expect(targets?.slice(2)).toEqual([{ typeKey: 'task' }, { typeKey: 'deal' }]);
        expect(await configured()).toEqual(before);

        // Nothing was published, so the way back needs no builder either.
        const back = wireOf(place, owner);
        expect(await takeBack(back.send, projectId)).toEqual({ state: 'back' });
        expect(back.trace).toEqual([GET, REVERT, GET]);
        expect((await planIn(place, projectId)).plan).toEqual(OLD_SYSTEM.plan);
        expect(await configured()).toEqual(before);
      },
      TEST_MS,
    );
  }
});
