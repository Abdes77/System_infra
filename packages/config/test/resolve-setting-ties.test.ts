// What is made of a hidden measure or column goes with it (configuration.md §5.9, step TUI10S03;
// the data is `src/setting-ties.ts`): the calculated column over the measure, the sort by either,
// the total under a print column. A block that lost every element of the list it needs goes, and
// with the root its page. Only what the hidden field took counts, and who may read the field gets
// the page as stored. The same for a calendar, a list, a detail view and a form (TUI10S06a), for a
// tied setting stored as a string, and for a path through references, which is never cut.
import { describe, expect, it } from 'vitest';
import {
  type BlockNode,
  type ConfigInput,
  type ConfigObject,
  type ResolvedConfig,
  resolveConfig,
} from '../src/index.ts';
import { pagesAsStored } from '../src/resolve.ts';

const id = (n: number): string => `0190f521-0000-7000-8000-${String(n).padStart(12, '0')}`;
const PERSON = id(1);
const NAME = id(10);
const TEAM = id(11);
const HOURS = id(12);
const PAY = id(13);
const BONUS = id(14);
/** A record type the clerk may not read, and its field. */
const SHUT = id(2);
const SHUT_DAY = id(15);
const ROLE = { clerk: id(20), admin: id(21) };
const PAGE = id(30);
const NAV = id(31);
const user = { id: id(99) };
const allow = { allow: true };
const all = { read: allow, create: allow, update: allow, delete: allow };

const object = (objectId: string, kind: string, key: string, body: object): ConfigObject =>
  ({ id: objectId, kind, key, rev: 1, body }) as ConfigObject;
const field = (fieldId: string, key: string, type: string): ConfigObject =>
  object(fieldId, 'field', key, { typeId: PERSON, name: { en: key }, order: 1, type });
const block = (type: string, settings: unknown, more = {}): BlockNode =>
  ({ id: id(40), type, v: 1, settings, ...more }) as BlockNode;

/**
 * A stack whose one page has `root` as its root; the clerk may not read pay and bonus, nor the type
 * `SHUT`.
 */
const inputOf = (root: BlockNode): ConfigInput => ({
  layers: [
    {
      templateId: id(98),
      version: 1,
      doc: {
        schemaVersion: 2,
        objects: [
          object(PERSON, 'record_type', 'person', {
            name: { en: 'Person' },
            pluralName: { en: 'People' },
            storage: 'json',
          }),
          field(NAME, 'name', 'text'),
          field(TEAM, 'team', 'text'),
          field(HOURS, 'hours', 'number'),
          field(PAY, 'x_salary', 'number'),
          field(BONUS, 'x_bonus', 'number'),
          object(SHUT, 'record_type', 'shut', {
            name: { en: 'Shut' },
            pluralName: { en: 'Shuts' },
            storage: 'json',
          }),
          object(SHUT_DAY, 'field', 'x_shut_day', {
            typeId: SHUT,
            name: { en: 'x_shut_day' },
            order: 1,
            type: 'date',
          }),
          object(ROLE.clerk, 'role', 'clerk', {
            name: { en: 'Clerk' },
            grants: {},
            rules: { [PERSON]: { ...all, fields: { [PAY]: 'hidden', [BONUS]: 'hidden' } } },
            homePageId: PAGE,
          }),
          object(ROLE.admin, 'role', 'admin', {
            name: { en: 'Admin' },
            grants: {},
            rules: { [PERSON]: all, [SHUT]: all },
          }),
          object(PAGE, 'page', 'x_page', {
            title: { en: 'Page' },
            params: [],
            vars: [],
            root,
          }),
          object(NAV, 'nav_item', 'x_nav', { label: { en: 'Go' }, order: 1, pageId: PAGE }),
        ],
      },
    },
  ],
  doc: { schemaVersion: 2, objects: [] },
  features: ['core'],
});

/** Resolves for the clerk and proves what holds in every case, whatever the block loses. */
function forClerk(root: BlockNode): { result: ResolvedConfig; root: BlockNode | undefined } {
  const input = inputOf(root);
  const before = JSON.stringify(input);
  const result = resolveConfig(input, [ROLE.clerk], user);
  expect(JSON.stringify(result)).not.toMatch(new RegExp(`${PAY}|${BONUS}|${SHUT_DAY}`, 'i'));
  expect(JSON.stringify(input)).toBe(before);
  // The print path still reads the page as stored, and who may read the fields gets it whole.
  expect(pagesAsStored(result).map((p) => p.root)).toEqual([root]);
  const admin = resolveConfig(input, [ROLE.admin], user);
  expect(admin.pages.map((p) => p.root)).toEqual([root]);
  return { result, root: result.pages.find((p) => p.id === PAGE)?.root };
}
/** The clerk is given `seen` for `stored`, and none of `words` anywhere in the answer. */
const gives = (stored: BlockNode, seen: BlockNode, ...words: string[]) => {
  const { result, root } = forClerk(stored);
  // `toStrictEqual`: a member that goes is gone, not `undefined`.
  expect(root).toStrictEqual(seen);
  const answer = JSON.stringify(result);
  for (const word of words) expect(answer).not.toContain(word);
  expect(result.homePageId).toBe(PAGE);
};
/** The block, the page's root, goes: with it the page, its navigation item and the home page. */
const pageGone = (stored: BlockNode) => {
  const { result, root } = forClerk(stored);
  expect(root).toBeUndefined();
  expect(result.pages).toEqual([]);
  expect(result.navigation).toEqual([]);
  expect(result.homePageId).toBeUndefined();
};

const COUNT = { key: 'heads', fn: 'count' };
const WORK = { key: 'work_sum', fn: 'sum', field: HOURS };
const PAID = { key: 'pay_sum', fn: 'sum', field: PAY, label: { en: 'Salaries' } };
const EXTRA = { key: 'extra_sum', fn: 'sum', field: BONUS, label: { en: 'Extras' } };
const calc = (key: string, formula: string, heading = key) => ({
  key,
  label: { en: heading },
  formula,
  format: 'number',
});
const AVERAGE = calc('pay_avg', 'pay_sum / heads', 'Average salary');
const EACH = calc('work_avg', 'work_sum / heads', 'Hours each');
const by = (key: string) => ({ by: key, dir: 'desc' });
const table = (measures: unknown, more: object = {}): BlockNode =>
  block('report.table', { typeId: PERSON, groupBy: { field: TEAM }, measures, limit: 50, ...more });

describe('report.table: what names a measure goes with it (§5.9)', () => {
  it('one of two measures: its calculated column and the sort by it go, the rest stays', () => {
    gives(
      table([COUNT, PAID], {
        calculated: [AVERAGE, calc('twice', 'heads * 2')],
        sort: by('pay_sum'),
      }),
      table([COUNT], { calculated: [calc('twice', 'heads * 2')] }),
      'pay_sum',
      'pay_avg',
      'Salaries',
      'Average salary',
    );
  });

  it('a sort by the group key, a kept measure or a kept column stays', () => {
    for (const key of ['key', 'heads', 'work_avg']) {
      gives(
        table([COUNT, WORK, PAID], { calculated: [AVERAGE, EACH], sort: by(key) }),
        table([COUNT, WORK], { calculated: [EACH], sort: by(key) }),
      );
    }
  });

  it('a calculated column over two measures goes when one of them is hidden', () => {
    gives(
      table([COUNT, WORK, PAID], { calculated: [calc('rate', 'pay_sum / work_sum'), EACH] }),
      table([COUNT, WORK], { calculated: [EACH] }),
      'pay_sum',
      'rate',
    );
  });

  it('a chain: the sort by a calculated column over the measure goes; the last column leaves an empty list', () => {
    gives(
      table([COUNT, PAID], { calculated: [AVERAGE], sort: by('pay_avg') }),
      table([COUNT], { calculated: [] }),
      'pay_',
    );
  });

  it('a column that names a taken column goes too, in any order', () => {
    const chain = [calc('third', 'second + 1'), calc('second', 'pay_avg + 1'), AVERAGE, EACH];
    for (const calculated of [chain, [...chain].reverse()]) {
      gives(
        table([COUNT, WORK, PAID], { calculated, sort: by('third') }),
        table([COUNT, WORK], { calculated: [EACH] }),
        'third',
        'second',
        'pay_',
      );
    }
  });

  it('a column the field took by its own key takes the sort by it, with every measure kept', () => {
    gives(
      table([COUNT], { calculated: [calc('direct', 'x_salary * 2'), EACH], sort: by('direct') }),
      table([COUNT], { calculated: [EACH] }),
      'direct',
    );
  });

  it('all measures hidden: the block goes, whatever else it has', () => {
    pageGone(table([PAID]));
    pageGone(table([PAID, EXTRA], { calculated: [calc('fixed', '1 + 1')], sort: by('key') }));
  });

  it('the key as a part of another word, or in another case, names nothing', () => {
    const others = ['pay_sum_all + 1', 'my_pay_sum', 'PAY_SUM', 'pay_sum2'].map((f, i) =>
      calc(`c${i}`, f),
    );
    gives(table([COUNT, PAID], { calculated: others }), table([COUNT], { calculated: others }));
    gives(
      table([COUNT, PAID], { sort: by('pay_sum_all') }),
      table([COUNT], { sort: by('pay_sum_all') }),
    );
  });

  it('the key in quotes names nothing; beside or after a quoted text it does', () => {
    const quoted = ['"pay_sum" & heads', '"a ""pay_sum"" b"', '"{= pay_sum }"'].map((f, i) =>
      calc(`q${i}`, f),
    );
    const named = ['"x" & pay_sum', '"a""b" & pay_sum & "c"', 'IF(pay_sum>1,1,0)'].map((f, i) =>
      calc(`n${i}`, f),
    );
    gives(
      table([COUNT, PAID], { calculated: [...quoted, ...named] }),
      table([COUNT], { calculated: quoted }),
    );
  });

  it('only what was taken counts: a formula or sort naming an unknown key stays', () => {
    const typo = calc('typo', 'pay_summ / heads');
    gives(
      table([COUNT, PAID], { calculated: [typo], sort: by('nowhere') }),
      table([COUNT], { calculated: [typo], sort: by('nowhere') }),
    );
  });

  it('a page that names nothing hidden is given as it is, its mistakes too', () => {
    const settings = {
      calculated: [calc('typo', 'gone / heads')],
      sort: by('gone'),
    };
    for (const stored of [table([COUNT, WORK], settings), table([], settings)]) {
      const { root } = forClerk(stored);
      expect(root).toStrictEqual(stored);
      // The settings of the stored page themselves: nothing copied them.
      expect(root?.settings).toBe(stored.settings);
    }
  });

  it('a list stored empty stays, also where another part of the block loses something', () => {
    gives(
      table([], { calculated: [calc('direct', 'x_salary'), EACH], sort: by('direct') }),
      table([], { calculated: [EACH] }),
    );
  });

  it('settings of another shape are cleaned by the general rule, without an error', () => {
    const odd = [null, 5, ['pay_sum'], { formula: 5 }, { formula: ['pay_sum'] }];
    gives(
      table([COUNT, PAID, 'x', null, { key: 7, field: PAY }], { calculated: odd, sort: 7 }),
      table([COUNT, 'x', null], { calculated: odd, sort: 7 }),
    );
    for (const sort of [null, true, { dir: 'pay_sum' }, { by: ['pay_sum'] }]) {
      gives(table([COUNT, PAID], { sort }), table([COUNT], { sort }));
    }
    pageGone(table({ a: PAID }));
  });

  it('a string where the object of a tied setting should stand is read as what it would hold', () => {
    gives(
      table([COUNT, PAID], { calculated: ['pay_sum / heads', 'heads * 2'], sort: 'pay_sum' }),
      table([COUNT], { calculated: ['heads * 2'] }),
      'pay_sum',
    );
    // By the key of a column that went in turn; a quoted key and a part of a word name nothing.
    gives(
      table([COUNT, PAID], {
        calculated: [AVERAGE, 'pay_avg + 1', '"pay_avg"', 'pay_avg2'],
        sort: 'pay_avg',
      }),
      table([COUNT], { calculated: ['"pay_avg"', 'pay_avg2'] }),
      'pay_sum',
    );
    // Any other key stays, and a page that lost nothing keeps its mistake.
    for (const sort of ['key', 'heads', 'pay_sums', 'pay_sum / heads']) {
      gives(table([COUNT, PAID], { sort }), table([COUNT], { sort }));
    }
    const stored = table([COUNT], { calculated: ['pay_sum / heads'], sort: 'pay_sum' });
    expect(forClerk(stored).root?.settings).toBe(stored.settings);
  });

  it('each tied setting is asked alone: the same string names a key in one and none in the other', () => {
    gives(
      table([COUNT, PAID], { calculated: ['pay_sum / heads'], sort: 'pay_sum / heads' }),
      table([COUNT], { calculated: [], sort: 'pay_sum / heads' }),
    );
  });

  it('a calculated column stored as a string goes by the key of a hidden field too, as its formula would', () => {
    for (const measures of [[COUNT, PAID], [COUNT]]) {
      gives(
        table(measures, { calculated: ['x_salary * 2', '"x_salary"', 'heads'] }),
        table([COUNT], { calculated: ['"x_salary"', 'heads'] }),
      );
    }
  });
});

describe('the other lists a block cannot be without', () => {
  const list = (columns: string[], more = {}) =>
    block('report.list', { typeId: PERSON, columns, limit: 10, ...more });
  it('report.list: a hidden column goes with its sort; all of them, the block goes', () => {
    gives(list([NAME, PAY], { sort: [{ field: PAY, dir: 'asc' }] }), list([NAME], { sort: [] }));
    pageGone(list([PAY, BONUS]));
    gives(list([], { sort: [{ field: PAY, dir: 'asc' }] }), list([], { sort: [] }));
  });

  const choice = (fieldId: string) => ({
    kind: 'choice',
    var: 'band',
    typeId: PERSON,
    fieldId,
    label: { en: 'Pay band' },
  });
  const params = (...items: object[]) => block('report.params', { items });
  it.each([
    ['period', { kind: 'period', fromVar: 'from', toVar: 'to', initial: 'none' }],
    ['record', { kind: 'record', var: 'who', typeId: PERSON }],
    ['choice', { ...choice(TEAM), label: { en: 'Team' } }],
    ['user', { kind: 'user', var: 'owner' }],
    ['text', { kind: 'text', var: 'words' }],
    ['number', { kind: 'number', var: 'least' }],
  ])('report.params: an item of kind %s stays beside a hidden choice', (_kind, item) => {
    gives(params(choice(PAY), item), params(item), 'Pay band');
    // A text naming the field's key takes the item of any kind, and the last item the block.
    const named = { ...item, label: { en: 'From {= x_salary }' } };
    gives(params(named, { kind: 'user', var: 'me' }), params({ kind: 'user', var: 'me' }));
    pageGone(params(named));
  });
  it('report.params: with every item hidden the block goes', () => {
    pageGone(params(choice(PAY), choice(BONUS)));
  });

  const lines = (columns: object[], more = {}) =>
    block('print.lines', { typeId: PERSON, refFieldId: TEAM, columns, maxRows: 9, ...more });
  const total = (columnKey: string) => ({ columnKey, label: { en: `Sum of ${columnKey}` } });
  const hours = { key: 'hrs', fieldId: HOURS };
  it('print.lines: the totals of a hidden column go with it, by field and by formula', () => {
    for (const secret of [
      { key: 'wage', fieldId: PAY },
      { key: 'wage', formula: 'x_salary * hours' },
    ]) {
      gives(
        lines([hours, secret], { totals: [total('wage'), total('hrs'), total('wages')] }),
        lines([hours], { totals: [total('hrs'), total('wages')] }),
        '"wage"',
      );
      gives(lines([hours, secret], { totals: [total('wage')] }), lines([hours], { totals: [] }));
      pageGone(lines([secret], { totals: [total('wage')] }));
    }
  });
  it('print.lines: a total stored as a string goes with the column it names', () => {
    gives(
      lines([hours, { key: 'wage', fieldId: PAY }], { totals: ['wage', 'hrs', 'wages'] }),
      lines([hours], { totals: ['hrs', 'wages'] }),
      '"wage"',
    );
  });
  it('print.lines: a column that names the key of another names a field, and stays', () => {
    const other = { key: 'other', formula: 'wage + 1' };
    gives(lines([other, { key: 'wage', fieldId: PAY }]), lines([other]));
  });

  it('print.fields and print.totals: a hidden one goes; all of them, the block goes', () => {
    const fields = (...of: string[]) =>
      block('print.fields', { fields: of.map((fieldId) => ({ fieldId })), columns: 1 });
    gives(fields(NAME, PAY), fields(NAME));
    pageGone(fields(PAY, BONUS));
    const rows = (...of: object[]) => block('print.totals', { rows: of, align: 'end' });
    gives(rows({ fieldId: PAY }, { fieldId: HOURS }), rows({ fieldId: HOURS }));
    pageGone(rows({ fieldId: PAY }, { formula: 'x_bonus * 2' }));
  });
});

describe('a path through references is one part (§5.9)', () => {
  const at = (...via: string[]) => ({ fieldId: NAME, via });
  const fields = (...of: unknown[]) => block('print.fields', { fields: of, columns: 1 });
  const one = (settings: object) => block('print.field', settings);

  it('print.fields: an element whose path has a hidden step goes, the others stay', () => {
    for (const via of [[PAY, TEAM], [TEAM, PAY], [PAY], [PAY, BONUS], [TEAM, PAY.toUpperCase()]]) {
      gives(
        fields(at(...via), at(TEAM, HOURS), at(), { fieldId: TEAM }),
        fields(at(TEAM, HOURS), at(), { fieldId: TEAM }),
      );
      pageGone(fields(at(...via)));
      pageGone(fields(at(...via), { fieldId: BONUS }));
    }
  });

  it('print.field: the block goes with a hidden step, and stays with none', () => {
    for (const via of [[PAY, TEAM], [TEAM, PAY], [PAY]]) pageGone(one(at(...via)));
    for (const via of [[TEAM, HOURS], [TEAM], []]) {
      const stored = one(at(...via));
      expect(forClerk(stored).root?.settings).toBe(stored.settings);
    }
  });

  it('a path of another shape, and an array of that name elsewhere, keep the general rule', () => {
    pageGone(one({ fieldId: NAME, via: PAY }));
    gives(fields({ fieldId: NAME, via: PAY }, at(TEAM)), fields(at(TEAM)));
    gives(
      block('print.value', { formula: '1', via: [PAY, TEAM] }),
      block('print.value', { formula: '1', via: [TEAM] }),
    );
    gives(
      block('toString', { fields: [at(PAY, TEAM)] }),
      block('toString', { fields: [at(TEAM)] }),
    );
  });
});

describe('a calendar, a list, a detail view and a form without their list (§5.9)', () => {
  const HIDE = 'Secret words';
  const title = { en: HIDE };
  const section = (fields: string[], more = {}) => ({ fields, ...more });
  const source = (startFieldId: string, more = {}) => ({ typeId: PERSON, startFieldId, ...more });
  const RECORD = { recordId: { var: 'page.id' } };
  /** Per block: its needed list of `elements`, and one element made of the field given. */
  const BLOCKS: Record<string, [(elements: unknown[]) => BlockNode, (fieldId: string) => object]> =
    {
      calendar: [
        (sources) => block('calendar', { sources, view: 'week' }),
        (fieldId) => source(fieldId),
      ],
      list: [
        (columns) => block('list', { typeId: PERSON, columns, pageSize: 10 }),
        (field) => ({ field }),
      ],
      detail: [
        (sections) => block('detail', { typeId: PERSON, ...RECORD, sections }),
        (fieldId) => section([fieldId], { title: { en: `Of ${fieldId.slice(-2)}` } }),
      ],
      form: [
        (sections) => block('form', { typeId: PERSON, mode: 'create', sections }),
        (fieldId) => section([fieldId], { title: { en: `Of ${fieldId.slice(-2)}` } }),
      ],
    };

  describe.each(Object.entries(BLOCKS))('%s', (_type, [of, element]) => {
    it('one of two hidden: the block stays with the other', () => {
      gives(of([element(PAY), element(HOURS)]), of([element(HOURS)]));
      gives(of([element(HOURS), element(PAY)]), of([element(HOURS)]));
    });

    it('all hidden, at the root: the page, its menu entry and its place as home page go', () => {
      pageGone(of([element(PAY)]));
      pageGone(of([element(PAY), element(BONUS)]));
    });

    it("with a second role, the home page is that role's", () => {
      const input = inputOf(of([element(PAY)]));
      const [NEXT, OTHER, OTHER_NAV] = [id(32), id(22), id(33)];
      const objects = input.layers[0]?.doc.objects as ConfigObject[];
      objects.push(
        object(NEXT, 'page', 'x_next', {
          title: { en: 'Next' },
          params: [],
          vars: [],
          root: block('text', { text: { en: 'Hello' } }),
        }),
        object(OTHER, 'role', 'other', {
          name: { en: 'Other' },
          grants: {},
          rules: {},
          homePageId: NEXT,
        }),
        object(OTHER_NAV, 'nav_item', 'x_nav_next', {
          label: { en: 'On' },
          order: 2,
          pageId: NEXT,
        }),
      );
      const both = resolveConfig(input, [ROLE.clerk, OTHER], user);
      expect(both.pages.map((p) => p.id)).toEqual([NEXT]);
      expect(both.navigation.map((n) => n.pageId)).toEqual([NEXT]);
      expect(both.homePageId).toBe(NEXT);
      // Control: with the admin's role beside it the clerk reads the field, and keeps the page.
      const admin = resolveConfig(input, [ROLE.clerk, ROLE.admin, OTHER], user);
      expect(admin.homePageId).toBe(PAGE);
      expect(admin.pages.map((p) => p.id)).toEqual([NEXT, PAGE]);
    });

    // The portal (§5.13) is shown only what names a portal role; its pages are trimmed alike.
    it('for a person of the portal: one hidden, the block stays; all hidden, page, menu entry and home page go', () => {
      const [CUSTOMER, REST, REST_NAV, OFFICE] = [id(23), id(34), id(35), id(36)];
      const given = (root: BlockNode, fields: object) => {
        const input = inputOf(root);
        const objects = input.layers[0]?.doc.objects as ConfigObject[];
        for (const o of objects) {
          if (o.id === PAGE || o.id === NAV) Object.assign(o.body, { roles: [CUSTOMER] });
        }
        objects.push(
          object(CUSTOMER, 'role', 'customer', {
            name: { en: 'Customer' },
            audience: 'portal',
            grants: {},
            rules: { [PERSON]: { read: allow, fields } },
            homePageId: PAGE,
          }),
          object(REST, 'page', 'x_rest', {
            title: { en: 'Rest' },
            params: [],
            vars: [],
            root: block('text', { text: { en: 'Hello' } }),
            roles: [CUSTOMER],
          }),
          object(REST_NAV, 'nav_item', 'x_nav_rest', {
            label: { en: 'Rest' },
            order: 2,
            pageId: REST,
            roles: [CUSTOMER],
          }),
          // A page of the members: it names no role, so the portal is not shown it.
          object(OFFICE, 'page', 'x_office', {
            title: { en: 'Office' },
            params: [],
            vars: [],
            root: block('text', { text: { en: 'For the office' } }),
          }),
        );
        const r = resolveConfig(input, [CUSTOMER], user, { audience: 'portal' });
        // As stored for the print path, for the portal too: the pages that name its role, whatever
        // they lost, and never a page of the members (TUI10S06a review).
        expect(pagesAsStored(r).find((p) => p.id === PAGE)?.root).toEqual(root);
        expect(pagesAsStored(r).map((p) => p.id)).toEqual([PAGE, REST]);
        expect(JSON.stringify(r)).not.toContain(OFFICE);
        // Control: a member is shown that page, in the answer and as stored.
        const member = resolveConfig(input, [ROLE.clerk], user);
        expect(member.pages.map((p) => p.id)).toEqual([OFFICE]);
        expect(pagesAsStored(member).map((p) => p.id)).toEqual([OFFICE]);
        return {
          answer: JSON.stringify(r),
          root: r.pages.find((p) => p.id === PAGE)?.root,
          pages: r.pages.map((p) => p.id),
          menu: r.navigation.map((n) => n.pageId),
          home: r.homePageId,
        };
      };
      const closed = { [PAY]: 'hidden', [BONUS]: 'hidden' };
      const whole = { pages: [PAGE, REST], menu: [PAGE, REST], home: PAGE };
      const both = of([element(PAY), element(BONUS)]);
      // Control: the customer who may read the fields gets the block as stored.
      expect(given(both, {})).toMatchObject({ ...whole, root: both });

      const one = given(of([element(PAY), element(HOURS)]), closed);
      expect(one).toMatchObject({ ...whole, root: of([element(HOURS)]) });
      expect(one.answer).not.toContain(PAY);

      const none = given(both, closed);
      expect(none).toMatchObject({ pages: [REST], menu: [REST], home: undefined });
      expect(none.root).toBeUndefined();
      for (const word of [PAY, BONUS, PAGE, NAV, 'x_page']) expect(none.answer).not.toContain(word);
    });

    it('under a stack and in a slot of tabs only the block goes', () => {
      const at = (n: number, b: BlockNode): BlockNode => ({ ...b, id: id(n) });
      const tree = (inStack: BlockNode[], inSlot: BlockNode[]) =>
        block(
          'stack',
          {},
          {
            children: [
              at(50, block('text', { text: { en: 'Beside' } })),
              ...inStack,
              at(51, block('tabs', {}, { slots: { one: inSlot } })),
            ],
          },
        );
      const gone = of([element(PAY)]);
      const kept = of([element(HOURS)]);
      gives(tree([at(52, gone), at(53, kept)], [at(54, gone)]), tree([at(53, kept)], []));
      gives(tree([at(52, gone)], [at(54, gone), at(55, kept)]), tree([], [at(55, kept)]));
    });

    it('stored empty it stays as stored, for the clerk and the admin, also when another part loses something', () => {
      const stored = of([]);
      const { root } = forClerk(stored);
      expect(root?.settings).toBe(stored.settings);
      const more = (extra: unknown[]): BlockNode => ({
        ...stored,
        settings: { ...(stored.settings as object), extra },
      });
      gives(more([{ field: PAY }]), more([]));
    });
  });

  it.each(['detail', 'form'])('%s: the sections, each with its own fields', (type) => {
    const more = type === 'form' ? { mode: 'create' } : RECORD;
    const of = (...sections: object[]) => block(type, { typeId: PERSON, ...more, sections });
    const open = section([NAME, HOURS], { title: { en: 'Open' } });
    // One field of a section; a section emptied beside one that stays; both emptied.
    gives(of(section([NAME, PAY, HOURS], { title: { en: 'Open' } })), of(open));
    gives(of(open, section([PAY, BONUS], { title })), of(open), HIDE);
    gives(of(section([PAY], { title }), open), of(open), HIDE);
    pageGone(of(section([PAY], { title }), section([BONUS])));
    // A section stored empty is the builder's own mistake: it keeps the block.
    gives(of(section([]), section([PAY], { title })), of(section([])), HIDE);
    // A title that is or holds a formula over a hidden field takes its section, visible fields too.
    const named = section([NAME], { title: { en: 'Pays {= x_salary * 2 }' } });
    gives(of(open, named), of(open), 'Pays', 'x_salary');
    pageGone(of(named));
    pageGone(of(named, section([PAY])));
    // Plain words, the field's key among them, name nothing.
    const plain = section([NAME], { title: { en: 'About x_salary' } });
    gives(of(plain, section([PAY], { title })), of(plain), HIDE);
  });

  it('list: the sort loses its entries and stays; a filter over a hidden field takes the block', () => {
    const of = (columns: string[], more = {}) =>
      block('list', { typeId: PERSON, columns: columns.map((field) => ({ field })), ...more });
    const sort = (...by: string[]) => ({ sort: by.map((field) => ({ field, dir: 'asc' })) });
    gives(of([NAME, PAY], sort(PAY)), of([NAME], sort()));
    gives(of([NAME], sort(PAY, NAME)), of([NAME], sort(NAME)));
    pageGone(of([PAY], sort(NAME)));
    gives(of(['createdAt', `${TEAM}.${PAY}`]), of(['createdAt']));
    pageGone(of([NAME], { filter: { v: 1, root: { op: 'isSet', arg: { field: PAY } } } }));
  });

  it('form: the starting values lose their entries and stay; they do not keep the block', () => {
    const of = (fields: string[], ...defaults: string[]) =>
      block('form', {
        typeId: PERSON,
        mode: 'create',
        sections: [{ fields }],
        defaults: defaults.map((field) => ({ field, from: { value: 1 } })),
      });
    gives(of([NAME], PAY), of([NAME]));
    gives(of([NAME, PAY], PAY, HOURS), of([NAME], HOURS));
    pageGone(of([PAY], NAME));
  });

  it('calendar: a source goes with its start, end or filter, and title and colour go alone', () => {
    const of = (...sources: object[]) => block('calendar', { sources });
    const plain = source(HOURS);
    const filter = { v: 1, root: { op: 'gt', left: { field: PAY }, right: { value: 0 } } };
    for (const gone of [
      source(PAY),
      source(HOURS, { endFieldId: PAY }),
      source(HOURS, { filter }),
      { typeId: SHUT, startFieldId: SHUT_DAY },
    ]) {
      gives(of(plain, gone), of(plain), SHUT);
      pageGone(of(gone));
      pageGone(of(gone, source(BONUS)));
    }
    gives(of(source(HOURS, { titleFieldId: PAY, colorFieldId: BONUS })), of(plain));
    // Its title going alone does not keep a source whose start is hidden.
    pageGone(of(source(PAY, { titleFieldId: BONUS, colorFieldId: NAME })));
  });
});

describe('the block in its page', () => {
  it('goes from children and slots alone, with everything under it', () => {
    const at = (n: number, b: BlockNode): BlockNode => ({ ...b, id: id(n) });
    const under = (n: number) => at(n, block('text', { text: { en: 'Under the table' } }));
    const gone = (n: number) => at(n, { ...table([PAID]), children: [under(n + 1)] });
    const kept = (n: number, b: BlockNode) => at(n, { ...b, children: [under(n + 1)] });
    const stored = (n: number) => kept(n, table([COUNT, PAID], { sort: by('pay_sum') }));
    const seen = (n: number) => kept(n, table([COUNT]));
    const tree = (a: BlockNode[], b: BlockNode[]) =>
      block(
        'stack',
        {},
        { children: [...a, block('tabs', {}, { id: id(42), slots: { one: b } })] },
      );
    gives(
      tree([gone(50), stored(52)], [stored(54), gone(56)]),
      tree([seen(52)], [seen(54)]),
      'pay_sum',
    );
    gives(tree([gone(50)], [gone(52)]), tree([], []), 'Under the table');
  });

  // The type is looked up as an own member: one named like a member of `Object` matches nothing.
  it.each(['report.pivot', 'table', 'constructor', 'toString'])(
    'a block of type %s, which is not listed, keeps the general rule',
    (type) => {
      const of = (measures: object[]) =>
        block(type, { measures, calculated: [AVERAGE], sort: by('pay_sum') });
      gives(of([COUNT, PAID]), of([COUNT]));
      gives(of([PAID]), of([]));
    },
  );
});
