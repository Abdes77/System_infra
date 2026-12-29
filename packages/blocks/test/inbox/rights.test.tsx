// The right to change a record, known before a try where the rule reaches the browser, else told by
// the refusal; and the shared parts a block shows.
import type { ResolvedAccess, ResolvedRecordType } from '@erp/config';
import type { Expr } from '@erp/records/expr';
import type { RecordRow } from '@erp/records/model';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type BlockRuntime, BlockRuntimeContext } from '../../src';
import { ChannelIcon } from '../../src/inbox/channels.tsx';
import {
  type ChangeRight,
  ChangeRights,
  RightNote,
  useChangeRight,
} from '../../src/inbox/rights.tsx';
import { Empty, LoadError, MissingFields, NoRight, NotSetUp } from '../../src/inbox/States.tsx';
import { fakeRuntime, type Mounted, mount } from '../contract/helpers.tsx';

const TYPE = '0190a2c4-0000-7000-8000-0000000000a1';
const ME = '0190a2c4-0000-7000-8000-0000000000b1';
const OTHER = '0190a2c4-0000-7000-8000-0000000000b2';
const HIDDEN = '0190a2c4-0000-7000-8000-0000000000c1';
const row = (id: string, ownerId: string | null) => ({ id, ownerId, values: {} }) as RecordRow;
const MINE = row('mine', ME);
const THEIRS = row('theirs', OTHER);

const eq = (field: string): Expr => ({
  v: 1,
  root: { op: 'eq', left: { field }, right: { var: 'user.id' } },
});

function runtime(update: ResolvedAccess): BlockRuntime {
  const type = { id: TYPE, fields: [], access: { update } } as unknown as ResolvedRecordType;
  return {
    ...fakeRuntime([]),
    usePageScope: () => ({
      pageId: 'p',
      scope: { user: { id: ME }, now: '2026-12-23T00:00:00.000Z' },
      recordTypes: [type],
      setVariable() {},
    }),
  };
}

let view: Mounted;
beforeEach(() => {
  view = mount();
});
afterEach(() => view.unmount());

const seen: Record<string, ChangeRight> = {};
function Probe({ name, record }: { name: string; record: RecordRow | null }) {
  seen[name] = useChangeRight(TYPE, record);
  return null;
}

async function probe(update: ResolvedAccess, records: Record<string, RecordRow | null>) {
  await view.render(
    <BlockRuntimeContext.Provider value={runtime(update)}>
      <ChangeRights>
        {Object.entries(records).map(([name, record]) => (
          <Probe key={name} name={name} record={record} />
        ))}
      </ChangeRights>
    </BlockRuntimeContext.Provider>,
  );
}

describe('useChangeRight', () => {
  it('follows the type where it has no condition', async () => {
    await probe({ allow: true }, { a: MINE, none: null });
    expect([seen.a?.may, seen.none?.may]).toEqual([true, true]);
    await probe({ allow: false }, { a: MINE, none: null });
    expect([seen.a?.may, seen.none?.may]).toEqual([false, false]);
  });

  it('evaluates a condition for the row, from the start', async () => {
    await probe({ allow: true, when: eq('ownerId') }, { mine: MINE, theirs: THEIRS, none: null });
    expect([seen.mine?.may, seen.theirs?.may, seen.none?.may]).toEqual([true, false, true]);
  });

  it.each<[string, ResolvedAccess]>([
    ['an opaque rule', { allow: true, opaque: true }],
    ['a rule naming a hidden field', { allow: true, when: eq(HIDDEN) }],
  ])('leaves %s to the refusal', async (_name, update) => {
    await probe(update, { a: THEIRS });
    expect(seen.a?.may).toBe(true);
    await act(async () => seen.a?.refused());
    expect(seen.a?.may).toBe(false);
  });

  it('shares a refusal between two parts, per row, until the block is left', async () => {
    await probe({ allow: true }, { one: THEIRS, two: THEIRS, other: MINE, none: null });
    await act(async () => {
      seen.none?.refused();
      seen.one?.refused();
    });
    expect([seen.one?.may, seen.two?.may, seen.other?.may, seen.none?.may]).toEqual([
      false,
      false,
      true,
      true,
    ]);
    view.unmount();
    view = mount();
    await probe({ allow: true }, { one: THEIRS });
    expect(seen.one?.may).toBe(true);
  });

  it('needs the provider of the block', async () => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
    await expect(
      view.render(
        <BlockRuntimeContext.Provider value={runtime({ allow: true })}>
          <Probe name="x" record={MINE} />
        </BlockRuntimeContext.Provider>,
      ),
    ).rejects.toThrow('ChangeRights');
    quiet.mockRestore();
  });
});

describe('the shared parts', () => {
  const buttons = () => [...view.host.querySelectorAll('button')].map((b) => b.textContent);

  it('says a missing right where a keyboard reaches it', async () => {
    await view.render(<RightNote id="why">Not yours.</RightNote>);
    const note = view.host.querySelector<HTMLElement>('#why');
    note?.focus();
    expect(document.activeElement).toBe(note);
    expect(note?.textContent).toBe('Not yours.');
  });

  it('tells a member to ask, an administrator where to set up', async () => {
    await view.render(<NotSetUp mayCustomize={false} hint="Go here." />);
    expect(view.host.textContent).toBe('The inbox is not set up yet. Ask an administrator.');
    await view.render(<NotSetUp mayCustomize={true} />);
    expect(view.host.textContent).toBe('The inbox is not set up yet. Connect it in the settings.');
    await view.render(<NotSetUp mayCustomize={true} hint={<a href="/x">Hours</a>} ns="meetings" />);
    expect(view.host.textContent).toBe('Meetings are not set up yet.Hours');
  });

  it('shows the other states, each with one button at most', async () => {
    await view.render(<NoRight ns="meetings" />);
    expect(view.host.textContent).toBe('You may not see meetings. Ask an administrator.');
    await view.render(<MissingFields />);
    expect(buttons()).toEqual([]);
    await view.render(<Empty text="Nothing." />);
    expect(buttons()).toEqual([]);
    const press = vi.fn();
    await view.render(
      <Empty text="Nothing." action={{ label: 'Clear filters', onPress: press }} />,
    );
    expect(buttons()).toEqual(['Clear filters']);
    await view.render(<LoadError onRetry={press} />);
    expect(view.host.querySelector('[role="alert"]')).not.toBeNull();
    expect(buttons()).toEqual(['Try again']);
    await act(async () => view.host.querySelector('button')?.click());
    expect(press).toHaveBeenCalledTimes(1);
  });

  it('draws a decorative icon for every kind, also an unknown one', async () => {
    await view.render(
      <div>
        {['email', 'whatsapp', 'telegram', null].map((kind) => (
          <ChannelIcon key={String(kind)} kind={kind} />
        ))}
      </div>,
    );
    const icons = [...view.host.querySelectorAll('svg')];
    expect(icons).toHaveLength(4);
    expect(icons.every((i) => i.getAttribute('aria-hidden') === 'true')).toBe(true);
  });
});
