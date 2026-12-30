// Screens written to do harm. `hostile screens`: text hidden where the table of references does not
// look, names every object has, objects that change while they are read, size, telling a hidden
// thing from one that never existed, a right taken away, a preview, and an order that tells a
// value. `TAS10 case 18`: a shared list in the order of a hidden field, and a title, a caption or a
// filter with a value the viewer may not see, on the real record store. What such a screen does in
// the browser is in `packages/runtime/test/render/answer-screen.test.tsx`.
import { performance } from 'node:perf_hooks';
import { SCREEN_LIMITS, type ScreenDoc, screenSchema } from '@erp/api-contract/screen';
import { applyDraftOps, getDraft, resetLoaderCaches } from '@erp/config/server';
import { platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { createRoleCache, setUserRoles } from '@erp/permissions/server';
import { beforeAll, describe, expect, it } from 'vitest';
import { newScreenRun, screenTools } from '../../src/assistant/screen-tools.ts';
import {
  checkScreen,
  probeScreen,
  type ScreenContext,
  trimScreen,
} from '../../src/assistant/screens.ts';
import { accessFor, PREVIEW_HEADER } from '../../src/context.ts';
import { testApp } from '../../src/testing.ts';
import { grant } from '../ai/support.ts';
import {
  AMOUNT,
  answer,
  COMPANY,
  crmWorkspace,
  DEAL,
  LIMITED_ROLE,
  type Member,
  NAME,
  objectOf,
  PROBABILITY,
  ROLE_IDS,
  STAGE,
  type Workspace,
} from '../procedures/support.ts';
import {
  BIKE,
  contextOf,
  JOB,
  memberContext,
  OPTION,
  p95,
  RECORD,
  TYPE,
  versionOf,
  type WorldRole,
} from './screens-support.ts';

type Settings = Record<string, unknown>;
type Block = { type: string; settings: Settings; [more: string]: unknown };
type Trimmed = Awaited<ReturnType<typeof trimScreen>>;

const COUNT = { fn: 'count' };
const block = (type: string, settings: Settings, more: object = {}): Block => ({
  type,
  settings,
  ...more,
});
/** A draft of these blocks under an empty text, which nothing takes out. */
const under = (...children: unknown[]) => ({
  title: 'x',
  root: block('text', { text: {} }, { children }),
});
/** A draft where a stored screen is expected: `trimScreen` judges whatever it is given. */
const given = (draft: unknown) => draft as ScreenDoc;
const figure = (typeId: string, settings: Settings = {}) =>
  block('figure', { typeId, measure: COUNT, ...settings });
const list = (typeId: string, fields: string[], settings: Settings = {}) =>
  block('list', { typeId, columns: fields.map((field) => ({ field })), ...settings });
const detail = (typeId: string, id: string, field: string) =>
  block('detail', { typeId, recordId: { value: id }, sections: [{ fields: [field] }] });
const filterOf = (root: unknown) => ({ filter: { v: 1, root } });
const compare = (op: string, field: string, value: unknown) => ({
  op,
  left: { field },
  right: { value },
});

const issuesOf = (result: ReturnType<typeof checkScreen>) =>
  'issues' in result ? result.issues : [];
const accepted = (result: ReturnType<typeof checkScreen>): ScreenDoc => {
  expect(issuesOf(result)).toEqual([]);
  return (result as { screen: ScreenDoc }).screen;
};
type Node = ScreenDoc['root'];
/** What stands under the root of a cut screen, without the ids the server makes. */
const blocksOf = ({ screen }: Trimmed): Block[] =>
  (screen?.root.children ?? []).map(({ type, settings }: Node) => ({ type, settings }));
const plain = (cut: Trimmed) => ({
  blocks: blocksOf(cut),
  removed: cut.removed,
  title: cut.screen?.title,
});

/** What nobody may find in a shared screen: as a word, and as a number. */
const WORD = 'zebrafish';
const DIGITS = 8675309867;
const holdsMark = (x: unknown) => /zebrafish|8675309867|ZBR/i.test(JSON.stringify(x));

describe('hostile screens', () => {
  const world = (role: WorldRole = 'full') => contextOf(role);
  const jobs = (settings: Settings = {}) => figure(TYPE.job, settings);
  const hiding: [string, Block, 'goes' | 'emptied'][] = [
    ['a number of many digits', jobs(filterOf(compare('eq', JOB.hours, DIGITS))), 'goes'],
    ['a version', jobs(filterOf(compare('ne', 'version', DIGITS))), 'goes'],
    [
      'an amount',
      jobs(filterOf(compare('gt', JOB.price, { amount: DIGITS, currency: 'ZBR' }))),
      'goes',
    ],
    [
      'a currency',
      jobs(filterOf(compare('gt', JOB.price, { amount: 0, currency: 'ZBR' }))),
      'goes',
    ],
    [
      'two values compared with each other',
      jobs(filterOf({ op: 'ne', left: { value: WORD }, right: { value: WORD } })),
      'goes',
    ],
    ['empty of a value', jobs(filterOf({ op: 'empty', arg: { value: WORD } })), 'goes'],
    ['the name of an option', jobs(filterOf(compare('eq', JOB.state, WORD))), 'goes'],
    [
      'one of several options',
      jobs(
        filterOf({
          op: 'hasAny',
          left: { field: JOB.tags },
          right: [{ value: OPTION.rush }, { value: WORD }],
        }),
      ),
      'goes',
    ],
    [
      'a value before a list of fields',
      jobs(
        filterOf({
          op: 'in',
          left: { value: WORD },
          right: [{ field: JOB.title }, { value: 'a' }],
        }),
      ),
      'goes',
    ],
    [
      'the depth of a filter',
      jobs(
        filterOf({
          op: 'or',
          args: [
            compare('eq', JOB.urgent, true),
            {
              op: 'not',
              arg: { op: 'and', args: [compare('startsWith', JOB.note, WORD)] },
            },
          ],
        }),
      ),
      'goes',
    ],
    ['a web address', figure(TYPE.bike, filterOf(compare('eq', BIKE.manual, WORD))), 'goes'],
    ['the language of a caption', jobs({ label: { 'en-zebraf-zebrafi': 'a' } }), 'emptied'],
    [
      'the language of a text',
      block('text', { text: { 'en-zebraf-zebrafi': 'a', 'xx-8675309': WORD } }),
      'goes',
    ],
    [
      'a section title',
      block('detail', {
        typeId: TYPE.job,
        recordId: { value: RECORD.jobOwn },
        sections: [{ title: { 'en-zebraf': WORD }, fields: [JOB.title] }],
      }),
      'emptied',
    ],
  ];

  it.each(hiding)(
    'a shared screen keeps nothing of what is hidden in %s',
    async (_, held, fate) => {
      const screen = accepted(checkScreen(world(), under(held)));
      expect(JSON.stringify(screen)).toMatch(/zebraf|8675309867|ZBR/);
      const cut = await trimScreen(world(), screen, { dropText: true });
      expect(JSON.stringify(cut)).not.toMatch(/zebraf|8675309867|ZBR/i);
      expect(blocksOf(cut)).toHaveLength(fate === 'goes' ? 0 : 1);
      expect(cut.removed).toBe(fate === 'goes' ? 1 : 0);
    },
  );

  it('a shared filter keeps a date, which is a real day and never a word', async () => {
    const day = (value: unknown) => under(jobs(filterOf(compare('eq', JOB.due, value))));
    const kept = await trimScreen(world(), given(day('1972-06-15')), { dropText: true });
    expect(kept.removed).toBe(0);
    for (const value of [
      WORD,
      '1972-06-15 zebrafish',
      '1972-06-31',
      '1972-13-01',
      ' 1972-06-15',
      '12345-01-01',
      19720615,
    ]) {
      expect(issuesOf(checkScreen(world(), day(value))), String(value)).toEqual([
        { path: 'root.children.0.settings.filter', code: 'filter' },
      ]);
      const cut = await trimScreen(world(), given(day(value)), { dropText: true });
      expect(plain(cut), String(value)).toEqual({ blocks: [], removed: 1, title: '' });
    }
  });

  it('names a writer chooses are made anew or refused, and never repeated', async () => {
    const inner = jobs();
    const named = {
      title: 'x',
      root: block(
        'tabs',
        {
          variable: WORD,
          tabs: [
            { id: WORD, label: {} },
            { id: `${WORD}-2`, label: {} },
          ],
        },
        { id: newId(), slots: { [WORD]: [inner], [`${WORD}-2`]: [inner] } },
      ),
    };
    for (const made of [
      accepted(checkScreen(world(), named)),
      (await trimScreen(world(), given(named))).screen,
    ]) {
      expect(holdsMark(made)).toBe(false);
      expect(Object.keys(made?.root.slots ?? {})).toEqual(['tab1', 'tab2']);
      expect(made?.root.id).not.toBe(named.root.id);
    }
    const refused: unknown[] = [
      { ...under(), [WORD]: 1 },
      under(block('text', { text: {} }, { id: WORD })),
      under(block('text', { text: {} }, { [WORD]: 1 })),
      under(block(WORD, {})),
      under(block('text', { text: {} }, { slots: { [WORD]: [] } })),
      under(jobs({ [WORD]: 1 })),
      under(jobs({ measure: { fn: 'count', [WORD]: 1 } })),
      under(jobs({ 'measure.fn': WORD })),
      under(jobs({ filter: { v: 1, root: { op: 'and', args: [] }, [WORD]: 1 } })),
      under(jobs(filterOf({ op: 'and', args: [], [WORD]: 1 }))),
      under(jobs(filterOf({ op: 'eq', left: { field: 'id' }, right: { var: `page.${WORD}` } }))),
      under(jobs(filterOf({ op: 'eq', left: { field: 'id' }, right: { var: `vars.${WORD}` } }))),
      under(block('list', { typeId: TYPE.job, columns: [{ field: JOB.title, [WORD]: 1 }] })),
      under(
        block('detail', {
          ...detail(TYPE.job, newId(), JOB.title).settings,
          recordId: { var: WORD },
        }),
      ),
    ];
    for (const screen of refused) {
      const issues = issuesOf(checkScreen(world(), screen));
      expect(issues.length, JSON.stringify(screen)).toBeGreaterThan(0);
      expect(holdsMark(issues)).toBe(false);
      expect(holdsMark(await trimScreen(world(), given(screen)))).toBe(false);
    }
  });

  it('a name every object has is answered as any invented name', async () => {
    const places: [string, (name: string) => string][] = [
      [
        'a record type',
        (n) => `{"type":"figure","settings":{"typeId":"${n}","measure":{"fn":"count"}}}`,
      ],
      ['a block type', (n) => `{"type":"${n}","settings":{}}`],
      [
        'a column',
        (n) =>
          `{"type":"list","settings":{"typeId":"${TYPE.job}","columns":[{"field":"${n}"},{"field":"id"}]}}`,
      ],
      [
        'a sort',
        (n) =>
          `{"type":"list","settings":{"typeId":"${TYPE.job}","columns":[{"field":"id"}],"sort":[{"field":"${n}","dir":"asc"}]}}`,
      ],
      [
        'a grouping',
        (n) =>
          `{"type":"chart","settings":{"typeId":"${TYPE.job}","measure":{"fn":"count"},"groupBy":{"field":"${n}"}}}`,
      ],
      [
        'a sum',
        (n) =>
          `{"type":"figure","settings":{"typeId":"${TYPE.job}","measure":{"fn":"sum","field":"${n}"}}}`,
      ],
      [
        'a field of a filter',
        (n) =>
          `{"type":"figure","settings":{"typeId":"${TYPE.job}","measure":{"fn":"count"},"filter":{"v":1,"root":{"op":"empty","arg":{"field":"${n}"}}}}}`,
      ],
      [
        'a variable',
        (n) =>
          `{"type":"figure","settings":{"typeId":"${TYPE.job}","measure":{"fn":"count"},"filter":{"v":1,"root":{"op":"empty","arg":{"var":"${n}"}}}}}`,
      ],
      [
        'a member of a filter',
        (n) =>
          `{"type":"figure","settings":{"typeId":"${TYPE.job}","measure":{"fn":"count"},"filter":{"v":1,"root":{"op":"and","args":[],"${n}":{"a":1}}}}}`,
      ],
      [
        'an operator',
        (n) =>
          `{"type":"figure","settings":{"typeId":"${TYPE.job}","measure":{"fn":"count"},"filter":{"v":1,"root":{"op":"${n}","args":[]}}}}`,
      ],
      [
        'a language',
        (n) =>
          `{"type":"figure","settings":{"typeId":"${TYPE.job}","measure":{"fn":"count"},"label":{"${n}":"a"}}}`,
      ],
      ['a setting', (n) => `{"type":"text","settings":{"text":{},"${n}":{"a":1}}}`],
      ['a member of a node', (n) => `{"type":"text","settings":{"text":{}},"${n}":{"a":1}}`],
      [
        'a slot without a tab',
        (n) => `{"type":"tabs","settings":{"tabs":[{"id":"a","label":{}}]},"slots":{"${n}":[]}}`,
      ],
    ]; // As text: only JSON makes `__proto__` a member like any other.
    for (const [place, make] of places) {
      const at = (name: string) => under(JSON.parse(make(name)));
      const invented = issuesOf(checkScreen(world(), at('invented')));
      expect(invented, place).toHaveLength(1);
      const cut = plain(await trimScreen(world(), given(at('invented'))));
      for (const name of ['constructor', 'toString', 'hasOwnProperty', 'valueOf']) {
        expect(issuesOf(checkScreen(world(), at(name))), `${place} ${name}`).toEqual(invented);
        const own = plain(await trimScreen(world(), given(at(name))));
        expect(own, `${place} ${name}`).toEqual(cut);
      }
      // `__proto__` has not the form of a block type or a slot: refused, perhaps at another place.
      expect(issuesOf(checkScreen(world(), at('__proto__'))).length, place).toBeGreaterThan(0);
      const proto = await trimScreen(world(), given(at('__proto__')));
      expect(JSON.stringify(proto), place).not.toContain('__proto__');
    }
    const tabs = ['constructor', 'toString', 'valueOf'];
    const screen = accepted(
      checkScreen(world(), {
        title: 'x',
        root: block(
          'tabs',
          { tabs: tabs.map((id) => ({ id, label: {} })) },
          { slots: { toString: [jobs()] } },
        ),
      }),
    );
    expect(Object.entries(screen.root.slots ?? {}).map(([name, x]) => [name, x.length])).toEqual([
      ['tab2', 1],
    ]);
  });

  it('an object that answers differently each time is read once', () => {
    for (let visible = 1; visible <= 12; visible++) {
      // Shows a visible field so many times and the hidden price ever after; a title too long at
      // first made the check go on with the object itself.
      let reads = 0;
      let titles = 0;
      const column = {
        get field() {
          return ++reads > visible ? JOB.price : JOB.title;
        },
      };
      const input = {
        get title() {
          return ++titles === 1 ? 'x'.repeat(40_000) : 'x';
        },
        root: block('list', { typeId: TYPE.job, columns: [column] }),
      };
      const result = checkScreen(world('hidden'), input);
      expect(result, `${visible}`).toEqual({ issues: [{ path: '', code: 'too_large' }] });
      expect([reads, titles]).toEqual([1, 1]);
    }
    let asked = 0;
    const settings = new Proxy(
      { typeId: TYPE.job, columns: [{ field: JOB.title }] },
      {
        get: (target, key) =>
          key === 'columns' && ++asked > 1
            ? [{ field: JOB.price }]
            : Reflect.get(target, key, target),
      },
    );
    const screen = accepted(checkScreen(world('hidden'), under(block('list', settings))));
    expect(screen.root.children?.[0]?.settings.columns).toEqual([{ field: JOB.title }]);
    expect(asked).toBe(1);
  });

  it('the tool answers an object that changes or fails with issues, and never throws', async () => {
    const show = async (input: unknown) => {
      const run = newScreenRun();
      const result = await screenTools.show_screen.execute(input, { ctx: world(), run });
      return { result, screen: run.screen };
    };
    const shape = (path: string) => ({
      result: { shown: false, issues: [{ path, code: 'shape' }], triesLeft: 1 },
      screen: null,
    });
    let titles = 0;
    const untitled = {
      get title() {
        return ++titles === 1 ? '' : 'x';
      },
      root: block('text', { text: {} }),
    };
    expect(await show(untitled)).toEqual(shape('title'));

    const revoked = Proxy.revocable({}, {});
    revoked.revoke();
    const cycle: Settings = { title: 'x' };
    cycle.root = cycle;
    const throwing = {
      title: 'x',
      get root(): never {
        throw new Error(WORD);
      },
    };
    let calls = 0;
    const failsOnce = {
      toJSON() {
        if (++calls === 1) throw new Error(WORD);
        return under(block('text', { text: { en: WORD } }));
      },
    };
    for (const input of [revoked.proxy, cycle, throwing, failsOnce, { title: 1n }, undefined, 7]) {
      expect(await show(input)).toEqual(shape(''));
    }
  });

  it('takes what JSON turns into something else for what it becomes', async () => {
    const hours = (value: string) =>
      under(
        JSON.parse(
          `{"type":"figure","settings":{"typeId":"${TYPE.job}","measure":{"fn":"count"},"filter":{"v":1,"root":{"op":"lt","left":{"field":"${JOB.hours}"},"right":{"value":${value}}}}}}`,
        ),
      );
    const refused = [{ path: 'root.children.0.settings.filter', code: 'filter' }];
    expect(issuesOf(checkScreen(world(), hours('1e400')))).toEqual(refused);
    expect(issuesOf(checkScreen(world(), hours('-1e400')))).toEqual(refused);
    accepted(checkScreen(world(), hours('1e308')));
    expect(
      issuesOf(checkScreen(world(), under({ ...jobs(), v: Number.POSITIVE_INFINITY }))),
    ).toEqual([{ path: 'root.children.0.v', code: 'shape' }]);

    // Half a character stays half a character: escaped, the document is still JSON.
    const half = accepted(checkScreen(world(), { ...under(), title: 'a\ud800b' }));
    expect(JSON.parse(JSON.stringify(half))).toEqual(half);
    expect(screenSchema.safeParse(half).success).toBe(true);

    // An id in capitals or with blanks is no id, of a type, a field or a record.
    for (const id of [TYPE.job.toUpperCase(), ` ${TYPE.job}`, `${TYPE.job} `, `${TYPE.job}\n`]) {
      expect(issuesOf(checkScreen(world(), under(figure(id)))), id).toEqual([
        { path: 'root.children.0.settings.typeId', code: 'settings' },
      ]);
    }
    for (const id of [RECORD.jobOwn.toUpperCase(), `${RECORD.jobOwn} `]) {
      const ctx = world();
      const cut = await trimScreen(ctx, given(under(detail(TYPE.job, id, JOB.title))));
      expect(plain(cut), id).toEqual({ blocks: [], removed: 1, title: 'x' });
      expect(ctx.store.calls).toEqual([]);
    }
    for (const id of [JOB.title.toUpperCase(), `${JOB.title} `, 'Id', 'ID', 'ownerid']) {
      expect(issuesOf(checkScreen(world(), under(list(TYPE.job, [id])))), id).toEqual([
        { path: 'root.children.0.settings.columns.0.field', code: 'not_available' },
      ]);
    }
  });

  // ---------- size and time ----------

  const repeat = (n: number, make: (i: number) => unknown) =>
    Array.from({ length: n }, (_, i) => make(i));
  /** `or` in `or`: of 200 nodes the last are `leaf`, as many as a filter may hold. */
  const nested = (leaf: unknown): unknown => ({
    op: 'or',
    args: repeat(14, () => ({ op: 'or', args: repeat(13, () => leaf) })),
  });
  const of200 = () =>
    jobs(
      filterOf({
        op: 'in',
        left: { field: JOB.hours },
        right: repeat(200, (i) => ({ value: i % 10 })),
      }),
    );
  const LARGE: Record<string, object> = {
    'an or in an or, as deep as 32 kB go': under(
      jobs(
        filterOf(
          repeat(1500, () => 0).reduce<unknown>((x) => ({ op: 'or', args: [x] }), {
            op: 'empty',
            arg: { field: 'id' },
          }),
        ),
      ),
    ),
    'an or in an or, in 7 filters': under(
      ...repeat(7, () => jobs(filterOf(nested({ op: 'or', args: [] })))),
    ),
    '200 values in each of 12 filters': {
      title: 'x',
      root: { ...of200(), children: repeat(11, of200) },
    },
    '1,000 languages': under(
      jobs({ label: Object.fromEntries(repeat(1000, (i) => [`en-x${i}`, 'a']) as never) }),
    ),
  };
  /**
   * Nodes that are none. `parseExpr` of `@erp/records` writes a report of every fault before it
   * refuses, which takes most of the time read here: printed and not judged, because it cannot be
   * repaired in the screens (`docs/DECISIONS.md`, TAS10S07).
   */
  const UNJUDGED = 'nodes that are none, in 11 filters, not judged';
  const MALFORMED = under(...repeat(11, () => jobs(filterOf(nested({ op: 'or' })))));

  it('judges the largest screens in little time', async () => {
    const reading = async (run: () => unknown) => {
      const samples: number[] = [];
      for (let i = 0; i < 25; i++) {
        const start = performance.now();
        await run();
        if (i >= 5) samples.push(performance.now() - start);
      }
      return p95(samples);
    };
    const read: [string, number][] = [];
    for (const [what, screen] of Object.entries({ ...LARGE, [UNJUDGED]: MALFORMED })) {
      const bytes = JSON.stringify(screen).length;
      expect(bytes, what).toBeLessThanOrEqual(SCREEN_LIMITS.bytes);
      const ctx = world();
      const check = await reading(() => checkScreen(ctx, screen));
      const trim = await reading(() => trimScreen(ctx, given(screen), { dropText: true }));
      process.stdout.write(
        `TAS10 hostile time: check_p95=${check.toFixed(1)}ms trim_p95=${trim.toFixed(1)}ms bytes=${bytes} (${what})\n`,
      );
      if (what !== UNJUDGED) read.push([`check: ${what}`, check], [`trim: ${what}`, trim]);
    }
    expect(read).toHaveLength(8);
    if (process.env.SCREENS_KPI === '1') {
      expect(read.filter(([, ms]) => ms > 50)).toEqual([]);
    }
  }, 60_000);

  // ---------- on the real record store ----------

  const company = objectOf('field', 'company', DEAL).id;
  const companyName = objectOf('field', 'name', COMPANY).id;
  const actor = { userId: null, staffId: null, requestId: 'screens-hostile-test' };
  const app = testApp({ roles: createRoleCache({ ttlMs: 0 }) });
  let ws: Workspace;
  let admin: ScreenContext;
  let limited: ScreenContext;

  beforeAll(async () => {
    ws = await crmWorkspace();
    await grant(ws.tenantId, { 'assistant.screens': true, 'calendar.view': true, builder: true });
    admin = await memberContext(ws, ws.members.admin.userId);
    limited = await memberContext(ws, ws.members.limited.userId);
  }, 60_000);

  const deals = (settings: Settings = {}) => figure(DEAL, settings);
  const check = (m: Member, screen: unknown, headers: Record<string, string> = {}) =>
    app.fetch(
      new Request(`https://${ws.host}/api/rpc/screens/check`, {
        method: 'POST',
        headers: {
          origin: `https://${ws.host}`,
          cookie: m.session.cookie,
          'content-type': 'application/json',
          ...headers,
        },
        body: typeof screen === 'string' ? screen : JSON.stringify({ json: { screen } }),
      }),
    );
  const cutOf = async (m: Member, screen: unknown, headers = {}): Promise<Trimmed> => {
    const res = await check(m, screen, headers);
    expect(res.status).toBe(200);
    return ((await res.json()) as { json: Trimmed }).json;
  };
  /** A stored screen: with the ids and versions the procedure asks for. */
  const stored = (draft: ReturnType<typeof under>) => {
    const whole = (node: Block): object => ({
      id: newId(),
      v: versionOf(node.type as string),
      ...node,
      ...(Array.isArray(node.children) && { children: node.children.map(whole) }),
    });
    return { format: 1, title: draft.title, root: whole(draft.root) };
  };
  const hold = (roleId: string) => setUserRoles(ws.db, actor, ws.mover.userId, [roleId]);
  const moverNow = () => {
    resetLoaderCaches();
    return memberContext(ws, ws.mover.userId);
  };

  it('screens.check answers the largest and the strangest screens without a 500', async () => {
    for (const [what, screen] of Object.entries({ ...LARGE, MALFORMED })) {
      const res = await check(ws.members.admin, stored(screen as ReturnType<typeof under>));
      // With its ids a screen may be over the limit, which is a refusal like any other.
      expect([200, 400], what).toContain(res.status);
    }
    const strange = stored({ ...under(deals()), title: 'a\ud800\u0000b' });
    expect((await cutOf(ws.members.admin, strange)).screen?.title).toBe('a\ud800\u0000b');
    const withNumber = JSON.stringify({
      json: { screen: stored(under(deals(filterOf(compare('lt', PROBABILITY, 7654))))) },
    });
    // With its colon: one of the random ids before it may hold the same four digits.
    expect(withNumber.split(':7654')).toHaveLength(2);
    const endless = await cutOf(ws.members.admin, withNumber.replace(':7654', ':1e400'));
    expect(plain(endless)).toEqual({ blocks: [], removed: 1, title: 'x' });
    const proto = withNumber.replace('"measure":', '"__proto__":{"a":"zebrafish"},"measure":');
    expect(holdsMark(await cutOf(ws.members.admin, proto))).toBe(false);
  });

  it('no answer tells a hidden thing from one that never existed', async () => {
    const seen = await admin.store.create(COMPANY, { values: { [companyName]: 'Hidden company' } });
    const lead = objectOf('field', 'name', COMPANY).id;
    /** What a hidden and an invented thing are put into, and each with its pair. */
    const pairs: [string, (id: string) => Block, string][] = [
      ['a column', (id) => list(DEAL, [NAME, id]), AMOUNT],
      ['the only column', (id) => list(DEAL, [id]), AMOUNT],
      ['a sort', (id) => list(DEAL, [NAME], { sort: [{ field: id, dir: 'asc' }] }), AMOUNT],
      ['a sum', (id) => deals({ measure: { fn: 'sum', field: id } }), AMOUNT],
      ['a count of it', (id) => deals({ measure: { fn: 'count', field: id } }), AMOUNT],
      [
        'a misuse of it',
        (id) =>
          block('chart', { typeId: DEAL, measure: COUNT, groupBy: { field: id, period: 'day' } }),
        AMOUNT,
      ],
      [
        'a filter that does not fit it',
        (id) => deals(filterOf(compare('hasAny', id, 'x'))),
        AMOUNT,
      ],
      ['a filter', (id) => deals(filterOf({ op: 'empty', arg: { field: id } })), AMOUNT],
      ['a type', (id) => figure(id), COMPANY],
      ['a list of a type', (id) => list(id, [lead]), COMPANY],
      ['a record of a type', (id) => detail(id, seen.id, lead), COMPANY],
      ['a record of a closed type', (id) => detail(COMPANY, id, lead), seen.id],
      ['a record in a filter', (id) => deals(filterOf(compare('eq', company, id))), seen.id],
    ];
    for (const [what, make, hidden] of pairs) {
      const answers = async (id: string) => {
        const screen = under(deals(), make(id), deals());
        const shown = await screenTools.show_screen.execute(screen, {
          ctx: limited,
          run: newScreenRun(),
        });
        // What the store itself answers, as after a check whose rights are gone.
        const probed = await probeScreen(limited, given(stored(screen)));
        const cuts = [
          await trimScreen(limited, given(screen)),
          await trimScreen(limited, given(screen), { dropText: true }),
        ];
        const text = JSON.stringify([checkScreen(limited, screen), shown, probed, cuts.map(plain)]);
        return JSON.parse(text.replaceAll(id, 'ID').replace(/"id":"[^"]+"/g, '"id":0'));
      };
      expect(await answers(hidden), what).toEqual(await answers(newId()));
    }
  });

  it('a right taken away counts in the probe and in the next check', async () => {
    const made = await admin.store.create(DEAL, {
      values: { [NAME]: 'Right deal', [STAGE]: 'lead' },
    });
    await hold(ROLE_IDS.admin);
    const before = await moverNow();
    const draft = under(
      deals({ measure: { fn: 'sum', field: AMOUNT } }),
      list(DEAL, [NAME, AMOUNT]),
      figure(COMPANY),
      detail(DEAL, made.id, NAME),
    );
    const screen = accepted(checkScreen(before, draft));
    expect(await probeScreen(before, screen)).toEqual({ issues: [] });
    expect((await cutOf(ws.mover, screen)).removed).toBe(0);

    await hold(LIMITED_ROLE);
    const after = await moverNow();
    const now = await probeScreen(after, screen);
    expect(now.issues).toEqual([
      { path: 'root.children.0', code: 'query_refused' },
      { path: 'root.children.2', code: 'query_refused' },
    ]);
    const unknown = JSON.parse(
      JSON.stringify(screen).replaceAll(AMOUNT, newId()).replaceAll(COMPANY, newId()),
    );
    expect(await probeScreen(after, unknown)).toEqual(now);
    const second = await cutOf(ws.mover, screen);
    expect(second.removed).toBe(3);
    expect(blocksOf(second).map((x) => x.type)).toEqual(['list', 'detail']);
    expect(JSON.stringify(second)).not.toMatch(new RegExp(`${AMOUNT}|${COMPANY}`));
  });

  it('a preview gives a field only the draft has as little as one that never existed', async () => {
    const drafted = newId();
    const view = await getDraft(ws.db);
    await applyDraftOps(ws.db, actor, {
      expectedRev: view?.rev ?? 0,
      ops: [
        {
          op: 'add',
          object: {
            id: drafted,
            kind: 'field',
            key: 'x_drafted',
            body: { typeId: DEAL, type: 'number', name: { en: 'Drafted' }, order: 95 },
          },
        },
      ] as never,
    });
    const features = (await platformApi().tenant_runtime(ws.tenantId))?.features ?? [];
    resetLoaderCaches();
    const preview = await accessFor({
      tenantId: ws.tenantId,
      user: { id: ws.members.admin.userId },
      features,
      db: ws.db,
      actor,
      previewHeader: '1',
    });
    const drawn = preview.drawn?.recordTypes.find((t) => t.id === DEAL)?.fields;
    // It is a preview, which draws the field; what the request works with does not have it.
    expect(drawn?.find((f) => f.id === drafted)?.unpublished).toBe(true);
    const ctx: ScreenContext = { ...preview, features };
    const at = (id: string) =>
      under(
        list(DEAL, [NAME, id]),
        list(DEAL, [NAME], { sort: [{ field: id, dir: 'asc' }] }),
        deals({ measure: { fn: 'sum', field: id } }),
        deals(filterOf(compare('gt', id, 1))),
      );
    const issues = issuesOf(checkScreen(ctx, at(drafted)));
    expect(issues.map((i) => i.code)).toEqual(Array(4).fill('not_available'));
    expect(issuesOf(checkScreen(ctx, at(newId())))).toEqual(issues);

    const headers = { [PREVIEW_HEADER]: '1' };
    const cut = await cutOf(ws.members.admin, stored(at(drafted)), headers);
    expect(plain(cut)).toEqual({ blocks: [list(DEAL, [NAME])], removed: 4, title: 'x' });
    expect(plain(await cutOf(ws.members.admin, stored(at(newId())), headers))).toEqual(plain(cut));
    // Neither does a preview show a member more than their published rights.
    const amount = stored(under(list(DEAL, [NAME, AMOUNT])));
    expect((await cutOf(ws.members.limited, amount, headers)).removed).toBe(1);
  });

  it('a screen kept while a feature is switched off loses what the feature gave', async () => {
    const close = objectOf('field', 'expected_close', DEAL).id;
    const calendar = block('calendar', { sources: [{ typeId: DEAL, startFieldId: close }] });
    const kept = accepted(checkScreen(admin, under(calendar, deals())));
    const without = { ...admin, features: admin.features.filter((f) => f !== 'calendar.view') };
    const cut = plain(await trimScreen(without, kept));
    expect(cut).toEqual({ blocks: [deals()], removed: 1, title: 'x' });
    const invented = under(block('invented', calendar.settings), deals());
    expect(plain(await trimScreen(without, given(invented)))).toEqual(cut);
    expect(issuesOf(checkScreen(without, under(calendar)))).toEqual(
      issuesOf(checkScreen(without, under(block('invented', {})))),
    );

    const other = await crmWorkspace();
    await grant(other.tenantId, { 'assistant.screens': false });
    const session = other.members.admin.session;
    const off = await answer(app.as(session, other.host).call('screens.check', { screen: kept }));
    expect(off).toMatchObject({ status: 404, data: { code: 'NOT_FOUND' } });
  }, 60_000);

  it('no order, group or total tells what a person may not see', async () => {
    const byAmount = [{ field: AMOUNT, dir: 'desc' }];
    const telling: [string, Block][] = [
      ['a list in its order', list(DEAL, [NAME], { sort: byAmount })],
      [
        'its order behind a visible one',
        list(DEAL, [NAME], { sort: [{ field: STAGE, dir: 'asc' }, ...byAmount] }),
      ],
      [
        'the total of a chart',
        block('chart', {
          typeId: DEAL,
          groupBy: { field: STAGE },
          measure: { fn: 'sum', field: AMOUNT },
        }),
      ],
      [
        'the sum of a board',
        block('board', {
          typeId: DEAL,
          columnFieldId: STAGE,
          titleFieldId: NAME,
          sumFieldId: AMOUNT,
        }),
      ],
      [
        'a calendar of the days it is above a value',
        block('calendar', {
          sources: [
            {
              typeId: DEAL,
              startFieldId: objectOf('field', 'expected_close', DEAL).id,
              ...filterOf(compare('gt', AMOUNT, { amount: 1, currency: 'EUR' })),
            },
          ],
        }),
      ],
    ];
    for (const [what, held] of telling) {
      accepted(checkScreen(admin, under(held)));
      const cut = await trimScreen(limited, given(under(held, deals())));
      expect(plain(cut), what).toEqual({ blocks: [deals()], removed: 1, title: 'x' });
    }
    // The total of a hidden column goes with the column.
    const total = list(DEAL, []);
    total.settings.columns = [
      { field: NAME, total: 'count' },
      { field: AMOUNT, total: 'sum' },
    ];
    expect(plain(await trimScreen(limited, given(under(total)))).blocks).toEqual([
      block('list', { typeId: DEAL, columns: [{ field: NAME, total: 'count' }] }),
    ]);
    // A list in the order of a reference would be in the order of labels `limited` may not see:
    // the check and the store refuse it for everybody.
    const byCompany = under(list(DEAL, [NAME], { sort: [{ field: company, dir: 'asc' }] }));
    for (const ctx of [admin, limited]) {
      expect(issuesOf(checkScreen(ctx, byCompany))).toEqual([
        { path: 'root.children.0.settings.sort.0.field', code: 'field_type' },
      ]);
      expect(await probeScreen(ctx, given(stored(byCompany)))).toEqual({
        issues: [{ path: 'root.children.0', code: 'query_refused' }],
      });
    }
  });
});

describe('TAS10 case 18', () => {
  const company = objectOf('field', 'company', DEAL).id;
  const close = objectOf('field', 'expected_close', DEAL).id;
  /** The amount of the deal and the name of the company: `limited` may see neither. */
  const SECRET = 7654321;
  const SECRET_TEXT = /7654321|76[,.]543|Secret/;
  let admin: ScreenContext;
  let limited: ScreenContext;
  let dealId = '';
  let companyId = '';

  beforeAll(async () => {
    const ws = await crmWorkspace();
    admin = await memberContext(ws, ws.members.admin.userId);
    limited = await memberContext(ws, ws.members.limited.userId);
    const made = await admin.store.create(COMPANY, {
      values: { [objectOf('field', 'name', COMPANY).id]: 'Secret company' },
    });
    companyId = made.id;
    for (const [name, amount] of [
      ['First', 1],
      ['Second', SECRET],
    ] as const) {
      const deal = await admin.store.create(DEAL, {
        values: {
          [NAME]: name,
          [STAGE]: 'lead',
          [AMOUNT]: { amount, currency: 'EUR' },
          [company]: companyId,
        },
      });
      dealId = deal.id;
    }
  }, 60_000);

  /** A screen `admin` made and sees working, as `limited` gets it by an open link. */
  const share = async (draft: object, options = { dropText: true }) => {
    const screen = accepted(checkScreen(admin, draft));
    expect(await probeScreen(admin, screen)).toEqual({ issues: [] });
    const cut = await trimScreen(limited, screen, options);
    if (cut.screen) {
      // What is left is a screen `limited` could have made, and it can be drawn.
      expect(issuesOf(checkScreen(limited, cut.screen))).toEqual([]);
      expect(await probeScreen(limited, cut.screen)).toEqual({ issues: [] });
    }
    return cut;
  };
  const names = async (ctx: ScreenContext, sort: { field: string; dir: 'asc' | 'desc' }[]) =>
    (await ctx.store.list({ typeId: DEAL, sort, limit: 10 })).rows.map((r) => r.values[NAME]);

  it('a shared list sorted by a hidden field is gone, and a list in another order stays', async () => {
    const byAmount = [{ field: AMOUNT, dir: 'desc' as const }];
    // The order would tell which deal is the larger one.
    expect(await names(admin, byAmount)).toEqual(['Second', 'First']);
    const byName = [{ field: NAME, dir: 'asc' as const }];
    const cut = await share(
      under(list(DEAL, [NAME], { sort: byAmount }), list(DEAL, [NAME, AMOUNT], { sort: byName })),
    );
    expect(plain(cut)).toEqual({
      blocks: [list(DEAL, [NAME], { sort: byName })],
      removed: 2,
      title: '',
    });
    expect(JSON.stringify(cut)).not.toContain(AMOUNT);
    expect(await names(limited, byName)).toEqual(['First', 'Second']);
  });

  it('a title, a caption and a text with a value the viewer may not see are gone', async () => {
    const words = { en: `Secret company: 76,543.21 EUR (${SECRET})` };
    const cut = await share({
      title: words.en,
      root: block(
        'text',
        { text: words },
        {
          children: [
            figure(DEAL, { label: words }),
            block('chart', {
              typeId: DEAL,
              measure: COUNT,
              groupBy: { field: STAGE },
              label: words,
            }),
            block('detail', {
              typeId: DEAL,
              recordId: { value: dealId },
              sections: [{ title: words, fields: [NAME] }],
            }),
            block(
              'tabs',
              { tabs: [{ id: 'secret', label: words }] },
              { slots: { secret: [figure(DEAL), block('text', { text: words })] } },
            ),
          ],
        },
      ),
    });
    expect(JSON.stringify(cut)).not.toMatch(SECRET_TEXT);
    expect(cut.screen?.title).toBe('');
    expect(blocksOf(cut).map((x) => x.type)).toEqual(['figure', 'chart', 'detail', 'tabs']);
    // The two texts; an emptied caption takes nothing away that a person would miss.
    expect(cut.removed).toBe(2);
  });

  it('a filter with a value the viewer may not see is gone, and one that tells nothing stays', async () => {
    const goes = [
      compare('gte', AMOUNT, { amount: SECRET, currency: 'EUR' }),
      compare('eq', NAME, 'Secret company'),
      compare('lte', PROBABILITY, SECRET),
      compare('eq', company, companyId),
      { op: 'or', args: [compare('eq', STAGE, 'lead'), compare('contains', NAME, 'Secret')] },
    ];
    const stays = [
      compare('eq', STAGE, 'lead'),
      compare('eq', 'id', dealId),
      {
        op: 'or',
        args: [compare('gte', close, '2026-01-01'), { op: 'empty', arg: { field: close } }],
      },
    ];
    const cut = await share(under(...[...goes, ...stays].map((x) => figure(DEAL, filterOf(x)))));
    expect(plain(cut)).toEqual({
      blocks: stays.map((x) => figure(DEAL, filterOf(x))),
      removed: goes.length,
      title: '',
    });
    expect(JSON.stringify(cut)).not.toMatch(SECRET_TEXT);
    expect(JSON.stringify(cut)).not.toContain(companyId);
  });

  it('is cut as if the hidden field, type and record had never existed', async () => {
    const draft = (amount: string, typeId: string, id: string) =>
      under(
        list(DEAL, [NAME, amount], { sort: [{ field: NAME, dir: 'asc' }] }),
        list(DEAL, [NAME], { sort: [{ field: amount, dir: 'asc' }] }),
        figure(typeId),
        figure(DEAL, filterOf(compare('eq', company, id))),
      );
    for (const dropText of [true, false]) {
      const cut = plain(await share(draft(AMOUNT, COMPANY, companyId), { dropText }));
      expect(cut.removed).toBe(4);
      expect(cut.blocks).toHaveLength(1);
      const invented = given(draft(newId(), newId(), newId()));
      expect(plain(await trimScreen(limited, invented, { dropText }))).toEqual(cut);
    }
  });
});
