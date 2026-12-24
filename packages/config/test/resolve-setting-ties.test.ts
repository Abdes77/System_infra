// What is made of a hidden measure or column goes with it (configuration.md §5.9, step TUI10S03;
// the data is `src/setting-ties.ts`): the calculated column over the measure, the sort by either,
// the total under a print column. A block that lost every element of the list it needs goes, and
// with the root its page. Only what the hidden field took counts, and who may read the field gets
// the page as stored.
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

/** A stack whose one page has `root` as its root; the clerk may not read pay and bonus. */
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
          object(ROLE.clerk, 'role', 'clerk', {
            name: { en: 'Clerk' },
            grants: {},
            rules: { [PERSON]: { ...all, fields: { [PAY]: 'hidden', [BONUS]: 'hidden' } } },
            homePageId: PAGE,
          }),
          object(ROLE.admin, 'role', 'admin', {
            name: { en: 'Admin' },
            grants: {},
            rules: { [PERSON]: all },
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
  expect(JSON.stringify(result)).not.toMatch(new RegExp(`${PAY}|${BONUS}`, 'i'));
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
    gives(
      table([COUNT, PAID, 'x', null, { key: 7, field: PAY }], {
        calculated: ['pay_sum', null, { formula: 5 }],
        sort: 'pay_sum',
      }),
      table([COUNT, 'x', null], { calculated: ['pay_sum', null, { formula: 5 }], sort: 'pay_sum' }),
    );
    pageGone(table({ a: PAID }));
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
