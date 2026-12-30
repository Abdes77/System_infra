// `ConditionWords`: a condition as nested lists, with the caller's marks and the note about people
// without a unit; no control, no raw id.
import { afterEach, describe, expect, it } from 'vitest';
import { ConditionWords, treeOf } from '../../src/condition/words-entry.ts';
import { type Mounted, mount } from '../forms/helpers.tsx';
import { BRANCH, OPEN, STATUS, TITLE, UNIT_A } from './cases.ts';
import { all, names } from './kit.tsx';

let view: Mounted;
afterEach(() => view?.unmount());

const line = (field: string, value: unknown) => ({ op: 'eq', left: { field }, right: { value } });
const note = 'Somebody without a unit reaches every record with this.';

async function render(root: unknown, mark?: Parameters<typeof ConditionWords>[0]['mark']) {
  view = mount();
  await view.render(
    <ConditionWords node={treeOf({ v: 1, root })} names={names} {...(mark ? { mark } : {})} />,
  );
  return view.host;
}

describe('conditions as words', () => {
  it('nests groups as lists', async () => {
    const host = await render({
      op: 'and',
      args: [
        line(STATUS, OPEN),
        { op: 'or', args: [line(TITLE, 'x'), { op: 'not', arg: line(BRANCH, UNIT_A) }] },
      ],
    });
    expect(all(host, 'ul')).toHaveLength(3);
    expect(all(host, 'li')).toHaveLength(5);
    expect(all(host, '[data-slot="condition-line"]').map((l) => l.textContent)).toEqual([
      'Status is Open',
      'Title is “x”',
      'Branch is North',
    ]);
    expect(host.textContent).toContain('All of these:');
    expect(host.textContent).toContain('Any of these:');
    expect(host.textContent).toContain('Not:');
    expect(host.textContent).not.toContain(UNIT_A);
    expect(all(host, 'button, input, select')).toEqual([]);
  });

  it('adds the caller’s words behind a line', async () => {
    const host = await render({ op: 'not', arg: { op: 'empty', arg: { field: TITLE } } }, (l) =>
      l.op === 'empty' ? '(holds)' : null,
    );
    expect(host.textContent).toBe('Title is not empty (holds)');
  });

  it('says who reaches everything, only where it does', async () => {
    const units = { op: 'in', left: { field: BRANCH }, right: [{ var: 'user.orgUnits' }] };
    expect((await render({ op: 'not', arg: units })).textContent).toContain(note);
    view.unmount();
    expect((await render(units)).textContent).not.toContain(note);
  });

  it('says both notes where both kinds of people reach everything', async () => {
    const units = { op: 'in', left: { field: BRANCH }, right: [{ var: 'user.orgUnits' }] };
    const portal = { op: 'eq', left: { field: 'id' }, right: { var: 'user.portalRecord' } };
    const notes = (host: Element) =>
      all(host, '[data-slot="condition-reach-all"]').map((x) => x.textContent);
    const both = notes(await render({ op: 'not', arg: { op: 'or', args: [units, portal] } }));
    expect(both).toHaveLength(2);
    expect(both[0]).toBe(note);
    expect(both[1]).toContain('everybody who is not a portal user');
    view.unmount();
    expect(notes(await render({ op: 'or', args: [units, portal] }))).toEqual([]);
  });

  it('says so for a condition nobody can read, and for one that is never true', async () => {
    expect((await render({ op: 'nope' })).textContent).toBe('a condition this page does not know');
    view.unmount();
    expect((await render({ op: 'or', args: [] })).textContent).toBe('never');
  });
});
