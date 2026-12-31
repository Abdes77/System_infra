// The AI help's way through the draft store: `propose` asks on the stored draft, `applyProposal`
// takes a proposal into the draft at most once and only on the state it was made on. The source
// is a memory one that refuses a stale revision with `CONFLICT`, as the server does; one test
// goes through the app's real oRPC client with only its link faked.
import { createRequire } from 'node:module';
import { join } from 'node:path';
import type { ConfigDoc, DraftOp, PageBody } from '@erp/config';
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { BuilderApi, DraftSource, DraftState, DraftStore, Proposal } from '../../src';
import { noGrants, sameDocument, tenantSource, useDraftStore } from '../../src';
import { type Mounted, mount } from '../forms/helpers.tsx';
import { memorySource, PAGE_ID } from '../puck/session.tsx';

const page: PageBody = {
  title: { en: 'Hello' },
  params: [],
  vars: [],
  root: {
    id: '0190f200-0000-7000-8000-0000000000d1',
    type: 'text',
    v: 1,
    settings: { text: { en: 'Hello' } },
  },
};
const titled = (en: string): PageBody => ({ ...page, title: { en } });
const setTitle = (en: string) => (b: PageBody) => ({ ...b, title: { en } });
const OPS: DraftOp[] = [{ op: 'update', id: PAGE_ID, body: titled('Proposed') }];
const REQUEST = { description: 'Another title', focus: 'page', pageId: PAGE_ID } as const;

const refusal = (code: string, message = code) => Object.assign(new Error(message), { code });

function gate() {
  let open: () => void = () => {};
  const opened = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { opened, open: () => open() };
}

/** One stored draft with revisions, any number of windows on it, and every call in order. */
function server() {
  const inner = memorySource(page);
  const log: string[] = [];
  /** Run once each, before the call of that name does anything. */
  const before: { load?: () => Promise<void>; apply?: () => Promise<void> } = {};
  /** Run at each question, after its revision was checked. */
  let think: () => Promise<void> = async () => {};
  const once = async (name: 'load' | 'apply') => {
    const run = before[name];
    delete before[name];
    await run?.();
  };
  const source: DraftSource = {
    ...inner,
    async load() {
      log.push('load');
      await once('load');
      return inner.load();
    },
    async apply(state, ops) {
      log.push(`apply ${state.rev}`);
      await once('apply');
      // The memory source checks the revision and writes in one go, as the server does in one
      // transaction; its refusal gets the server's code.
      return inner.apply(state, ops).catch((e: Error) => {
        throw e.message === 'stale rev' ? refusal('CONFLICT', 'draft_rev') : e;
      });
    },
    async propose(state): Promise<Proposal> {
      log.push(`propose ${state.rev}`);
      if (state.rev !== (await inner.load()).rev) throw refusal('CONFLICT', 'draft_rev');
      await think();
      return { ops: OPS as Proposal['ops'], summary: 'A title', issues: [], doc: state.doc };
    },
  };
  return {
    source,
    log,
    before,
    title: () => inner.stored().title.en,
    writes: () => inner.calls.length,
    thinks(run: () => Promise<void>) {
      think = run;
    },
    /** Another window or another person changes the draft. */
    async elsewhere(title = 'Elsewhere') {
      await inner.apply(await inner.load(), [{ op: 'update', id: PAGE_ID, body: titled(title) }]);
    },
  };
}

function Probe({ source, out }: { source: DraftSource; out: { store?: DraftStore } }) {
  out.store = useDraftStore(source);
  return null;
}

const views: Mounted[] = [];
afterEach(() => {
  for (const v of views.splice(0)) v.unmount();
});

async function open(source: DraftSource): Promise<() => DraftStore> {
  const out: { store?: DraftStore } = {};
  const view = mount();
  views.push(view);
  await view.render(<Probe source={source} out={out} />);
  await vi.waitFor(() => expect(out.store?.status).toBe('ready'));
  return () => out.store as DraftStore;
}

/** Runs `work` inside `act` and gives back what it answered. */
async function acted<T>(work: () => Promise<T>): Promise<T> {
  let answer: { value: T } | undefined;
  await act(async () => {
    answer = { value: await work() };
  });
  return (answer as { value: T }).value;
}

const shown = (store: DraftStore) => store.pages.find((p) => p.id === PAGE_ID)?.body.title.en;
const held = (store: DraftStore) => store.state as DraftState;

describe('QU05.73 propose', () => {
  it('sends the waiting edits first and asks on the draft that holds them', async () => {
    const s = server();
    const store = await open(s.source);
    act(() => store().editPage(PAGE_ID, setTitle('Typed'), { delayMs: 60_000 }));
    s.log.length = 0;
    const { proposal, base } = await acted(() => store().propose(REQUEST));
    expect(s.log).toEqual(['apply 0', 'propose 1']);
    expect(proposal.ops).toEqual(OPS);
    expect(base).toBe(store().state);
    expect(base.rev).toBe(1);
    // The question wrote nothing but the edit.
    expect(s.title()).toBe('Typed');
    expect(s.writes()).toBe(1);
  });

  it('hands the request on as it came', async () => {
    const s = server();
    const propose = vi.fn(s.source.propose);
    const store = await open({ ...s.source, propose });
    await acted(() => store().propose(REQUEST));
    expect(propose.mock.calls.map((c) => c[1])).toEqual([REQUEST]);
  });

  it('loads the draft after a CONFLICT and asks once more', async () => {
    const s = server();
    const store = await open(s.source);
    await s.elsewhere();
    s.log.length = 0;
    const { base } = await acted(() => store().propose(REQUEST));
    expect(s.log).toEqual(['propose 0', 'load', 'propose 1']);
    expect(base).toBe(store().state);
    expect(shown(store())).toBe('Elsewhere');
  });

  it('reports a second CONFLICT and does not ask a third time', async () => {
    const s = server();
    const store = await open(s.source);
    const conflict = refusal('CONFLICT', 'draft_rev');
    s.thinks(async () => {
      throw conflict;
    });
    s.log.length = 0;
    const error = await acted(() =>
      store()
        .propose(REQUEST)
        .catch((e: unknown) => e),
    );
    expect(error).toBe(conflict);
    expect(s.log).toEqual(['propose 0', 'load', 'propose 0']);
    expect(s.writes()).toBe(0);
  });

  it('reports any other refusal at once and leaves the draft as it is', async () => {
    const s = server();
    const store = await open(s.source);
    const state = store().state;
    const declined = refusal('AI_DECLINED');
    s.thinks(async () => {
      throw declined;
    });
    s.log.length = 0;
    const error = await acted(() =>
      store()
        .propose(REQUEST)
        .catch((e: unknown) => e),
    );
    expect(error).toBe(declined);
    expect(s.log).toEqual(['propose 0']);
    expect(store().state).toBe(state);
    expect(store().error).toBeNull();
  });

  it('rejects on a source without proposals', async () => {
    const { propose: _none, ...source } = server().source;
    const store = await open(source);
    await expect(acted(() => store().propose(REQUEST))).rejects.toThrow('without proposals');
  });

  it('does not hold up an edit while the AI works; the answer is then for an older draft', async () => {
    const s = server();
    const store = await open(s.source);
    const answer = gate();
    s.thinks(() => answer.opened);
    const asked = store().propose(REQUEST);
    await acted(() => vi.waitFor(() => expect(s.log).toContain('propose 0')));
    act(() => store().editPage(PAGE_ID, setTitle('Typed')));
    await acted(() => store().flush());
    expect(s.title()).toBe('Typed');
    answer.open();
    const { base } = await acted(() => asked);
    expect(await acted(() => store().applyProposal({ ops: OPS, base }))).toBe('stale');
    expect(s.title()).toBe('Typed');
    expect(s.writes()).toBe(1);
  });

  it('never puts an edit of this window over what another one wrote meanwhile', async () => {
    const s = server();
    const store = await open(s.source);
    // Between the question and its CONFLICT, somebody else writes and this person types.
    let first = true;
    s.thinks(async () => {
      if (!first) return;
      first = false;
      await s.elsewhere();
      store().editPage(PAGE_ID, setTitle('Typed'), { delayMs: 60_000 });
      throw refusal('CONFLICT', 'draft_rev');
    });
    const { base } = await acted(() => store().propose(REQUEST));
    // The edit was refused, as every edit on an older draft, and the store says so.
    expect(s.title()).toBe('Elsewhere');
    expect(shown(store())).toBe('Elsewhere');
    expect(store().dirty).toBe(false);
    expect(store().error).toContain('draft_rev');
    expect(base).toBe(store().state);
    expect(base.rev).toBe(1);
  });
});

describe('QU05.86 applyProposal', () => {
  it('applies on the draft the proposal was made on', async () => {
    const s = server();
    const store = await open(s.source);
    const { proposal, base } = await acted(() => store().propose(REQUEST));
    s.log.length = 0;
    const ops = proposal.ops as DraftOp[];
    expect(await acted(() => store().applyProposal({ ops, base }))).toBe('applied');
    expect(s.log).toEqual(['apply 0']);
    expect(s.title()).toBe('Proposed');
    expect(shown(store())).toBe('Proposed');
    expect(store().state?.rev).toBe(1);
    expect(store().error).toBeNull();
    expect(store().saving).toBe(false);
  });

  it('sends one apply for two presses at once, and none for a later one', async () => {
    const s = server();
    const store = await open(s.source);
    const { base } = await acted(() => store().propose(REQUEST));
    const press = () => store().applyProposal({ ops: OPS, base });
    expect(await acted(() => Promise.all([press(), press()]))).toEqual(['applied', 'stale']);
    expect(await acted(press)).toBe('stale');
    expect(s.writes()).toBe(1);
    expect(s.title()).toBe('Proposed');
  });

  it('writes once when two windows apply at the same moment', async () => {
    const s = server();
    const one = await open(s.source);
    const two = await open(s.source);
    const a = await acted(() => one().propose(REQUEST));
    const b = await acted(() => two().propose(REQUEST));
    const results = await acted(() =>
      Promise.all([
        one().applyProposal({ ops: OPS, base: a.base }),
        two().applyProposal({ ops: OPS, base: b.base }),
      ]),
    );
    expect(results).toEqual(['applied', 'stale']);
    expect(s.writes()).toBe(1);
    expect(two().state?.rev).toBe(1);
  });

  it('reaches builder.draftApply once through the client the app really has', async () => {
    const app = createRequire(join(import.meta.dirname, '../../../../apps/client/package.json'));
    const { createORPCClient } = app('@orpc/client') as {
      createORPCClient(link: {
        call(path: readonly string[], input: unknown): Promise<unknown>;
      }): unknown;
    };
    const doc = { schemaVersion: 1, objects: [] };
    const sent: [string, unknown][] = [];
    const link = {
      call: async (path: readonly string[], input: unknown) => {
        const name = path.join('.');
        sent.push([name, input]);
        const draft = { open: true, baseVersion: 1, rev: 4, doc, issues: [] };
        if (name === 'builder.draftGet') return { draft, layers: [] };
        if (name === 'aiBuilder.propose') return { ops: OPS, summary: '', issues: [], doc };
        if (name === 'builder.draftApply') return { ...draft, rev: 5 };
        throw new Error(`unexpected call ${name}`);
      },
    };
    const api = createORPCClient(link) as BuilderApi;
    const store = await open(tenantSource(api, { grants: noGrants(), features: ['ai.builder'] }));
    const { proposal, base } = await acted(() => store().propose(REQUEST));
    const ops = proposal.ops as DraftOp[];
    const press = () => store().applyProposal({ ops, base });
    expect(await acted(() => Promise.all([press(), press()]))).toEqual(['applied', 'stale']);
    expect(sent).toEqual([
      ['builder.draftGet', undefined],
      ['aiBuilder.propose', { ...REQUEST, draftRev: 4 }],
      ['builder.draftApply', { expectedRev: 4, ops: OPS }],
    ]);
    expect(store().state?.rev).toBe(5);
  });
});

describe('QU05.88 a proposal belongs to the draft it was made on', () => {
  it('is stale after an edit of this window, saved or on its way', async () => {
    const s = server();
    const store = await open(s.source);
    const { base } = await acted(() => store().propose(REQUEST));
    s.log.length = 0;
    const result = await acted(async () => {
      store().editPage(PAGE_ID, setTitle('Typed'));
      const saving = store().flush();
      const applied = store().applyProposal({ ops: OPS, base });
      await saving;
      return applied;
    });
    expect(result).toBe('stale');
    expect(s.log).toEqual(['apply 0']);
    expect(s.title()).toBe('Typed');
  });

  it('is stale while an edit waits, does not send it, and the edit is still saved', async () => {
    const s = server();
    const store = await open(s.source);
    const { base } = await acted(() => store().propose(REQUEST));
    act(() => store().editPage(PAGE_ID, setTitle('Typed'), { delayMs: 60_000 }));
    s.log.length = 0;
    expect(await acted(() => store().applyProposal({ ops: OPS, base }))).toBe('stale');
    expect(s.log).toEqual([]);
    expect(shown(store())).toBe('Typed');
    await acted(() => store().flush());
    expect(s.title()).toBe('Typed');
  });

  it('is stale while an edit is held back as invalid', async () => {
    const s = server();
    const store = await open(s.source);
    const { base } = await acted(() => store().propose(REQUEST));
    act(() => store().setInvalid('name', true));
    s.log.length = 0;
    expect(await acted(() => store().applyProposal({ ops: OPS, base }))).toBe('stale');
    expect(s.log).toEqual([]);
  });

  it('is stale after a CONFLICT: the draft is loaded, and no later press writes', async () => {
    const s = server();
    const store = await open(s.source);
    const { base } = await acted(() => store().propose(REQUEST));
    await s.elsewhere();
    s.log.length = 0;
    const press = () => store().applyProposal({ ops: OPS, base });
    expect(await acted(() => Promise.all([press(), press()]))).toEqual(['stale', 'stale']);
    expect(await acted(press)).toBe('stale');
    expect(s.log).toEqual(['apply 0', 'load']);
    expect(s.title()).toBe('Elsewhere');
    expect(shown(store())).toBe('Elsewhere');
    expect(store().error).toBeNull();
    expect(store().saving).toBe(false);
  });

  it('keeps an edit typed during a refused apply from overwriting the other change', async () => {
    const s = server();
    const store = await open(s.source);
    const { base } = await acted(() => store().propose(REQUEST));
    await s.elsewhere();
    s.before.apply = async () => {
      store().editPage(PAGE_ID, setTitle('Typed'), { delayMs: 60_000 });
    };
    expect(await acted(() => store().applyProposal({ ops: OPS, base }))).toBe('stale');
    await acted(() => store().flush());
    expect(s.title()).toBe('Elsewhere');
    expect(shown(store())).toBe('Elsewhere');
    expect(store().error).toContain('draft_rev');
  });

  it('is stale when the draft was loaded again before the answer came', async () => {
    const s = server();
    const store = await open(s.source);
    const answer = gate();
    s.thinks(() => answer.opened);
    const asked = store().propose(REQUEST);
    await acted(() => vi.waitFor(() => expect(s.log).toContain('propose 0')));
    await s.elsewhere();
    await acted(() => store().reload());
    answer.open();
    const { base } = await acted(() => asked);
    s.log.length = 0;
    expect(await acted(() => store().applyProposal({ ops: OPS, base }))).toBe('stale');
    expect(s.log).toEqual([]);
    expect(s.title()).toBe('Elsewhere');
  });

  /** A source without a revision, as a template's: every state says 0, the last write wins. */
  function withoutRevision() {
    let stored = titled('Hello');
    const doc = () =>
      ({
        schemaVersion: 1,
        objects: [{ id: PAGE_ID, kind: 'page', key: 'sample', rev: 1, body: stored }],
      }) as ConfigDoc;
    const state = (): DraftState => ({
      open: true,
      baseVersion: 0,
      rev: 0,
      doc: doc(),
      layers: [],
      issues: [],
      grants: {} as DraftState['grants'],
    });
    const apply = vi.fn(async (_state: DraftState, ops: DraftOp[]) => {
      for (const op of ops) if (op.op === 'update') stored = op.body as PageBody;
      return state();
    });
    const propose = vi.fn(async (now: DraftState) => ({
      ops: OPS as Proposal['ops'],
      summary: '',
      issues: [],
      doc: now.doc,
    }));
    const isCurrent = vi.fn(async (now: DraftState) => sameDocument(now.doc, doc()));
    const source: DraftSource = {
      load: async () => state(),
      apply,
      discard: async () => state(),
      publish: async () => {},
      propose,
      isCurrent,
    };
    return {
      source,
      apply,
      propose,
      isCurrent,
      title: () => stored.title.en,
      elsewhere() {
        stored = titled('Elsewhere');
      },
    };
  }

  it('asks isCurrent before the question and loads the draft when it says no', async () => {
    const t = withoutRevision();
    const store = await open(t.source);
    t.elsewhere();
    const { base } = await acted(() => store().propose(REQUEST));
    expect(t.propose).toHaveBeenCalledTimes(1);
    expect(t.propose.mock.calls[0]?.[0]).toBe(base);
    expect(base).toBe(store().state);
    expect(shown(store())).toBe('Elsewhere');
    expect(await acted(() => store().applyProposal({ ops: OPS, base }))).toBe('applied');
    expect(t.title()).toBe('Proposed');
  });

  it('is stale when isCurrent is false: apply is not called and the draft is loaded', async () => {
    const t = withoutRevision();
    const store = await open(t.source);
    const { base } = await acted(() => store().propose(REQUEST));
    t.elsewhere();
    expect(await acted(() => store().applyProposal({ ops: OPS, base }))).toBe('stale');
    expect(t.apply).not.toHaveBeenCalled();
    expect(shown(store())).toBe('Elsewhere');
    expect(store().saving).toBe(false);
  });

  it('is stale when an edit comes in while isCurrent is asked', async () => {
    const t = withoutRevision();
    const store = await open(t.source);
    const { base } = await acted(() => store().propose(REQUEST));
    t.isCurrent.mockImplementationOnce(async () => {
      store().editPage(PAGE_ID, setTitle('Typed'), { delayMs: 60_000 });
      return true;
    });
    expect(await acted(() => store().applyProposal({ ops: OPS, base }))).toBe('stale');
    expect(t.apply).not.toHaveBeenCalled();
    expect(shown(store())).toBe('Typed');
  });

  it('writes nothing of the proposal when isCurrent is false and an edit came in, and keeps the edit', async () => {
    const t = withoutRevision();
    const store = await open(t.source);
    const { base } = await acted(() => store().propose(REQUEST));
    t.elsewhere();
    t.isCurrent.mockImplementationOnce(async () => {
      store().editPage(PAGE_ID, setTitle('Typed'), { delayMs: 60_000 });
      return false;
    });
    const press = () => store().applyProposal({ ops: OPS, base });
    expect(await acted(press)).toBe('stale');
    expect(t.apply).not.toHaveBeenCalled();
    expect(shown(store())).toBe('Typed');
    // Without a revision nothing refuses the edit's own save; the proposal stays out all the same.
    await acted(() => store().flush());
    expect(await acted(press)).toBe('stale');
    expect(t.apply).toHaveBeenCalledTimes(1);
    expect(t.title()).toBe('Typed');
  });

  it('writes nothing when isCurrent cannot answer', async () => {
    const t = withoutRevision();
    const store = await open(t.source);
    const { base } = await acted(() => store().propose(REQUEST));
    t.isCurrent.mockRejectedValueOnce(new Error('no network'));
    expect(await acted(() => store().applyProposal({ ops: OPS, base }))).toBe('refused');
    expect(t.apply).not.toHaveBeenCalled();
    expect(store().error).toBe('no network');
  });
});

describe('QU05.91 a refused apply', () => {
  it('names the reason and keeps the draft, so the same proposal can be tried again', async () => {
    const s = server();
    const store = await open(s.source);
    const { base } = await acted(() => store().propose(REQUEST));
    s.before.apply = async () => {
      throw refusal('FORBIDDEN', 'not allowed');
    };
    s.log.length = 0;
    const press = () => store().applyProposal({ ops: OPS, base });
    expect(await acted(press)).toBe('refused');
    expect(s.log).toEqual(['apply 0', 'load']);
    expect(s.writes()).toBe(0);
    expect(s.title()).toBe('Hello');
    expect(shown(store())).toBe('Hello');
    expect(store().state).toBe(base);
    expect(store().error).toBe('not allowed');
    expect(await acted(press)).toBe('applied');
    expect(s.writes()).toBe(1);
    expect(store().error).toBeNull();
  });

  it('shows what the load after it brought, such as rights that were taken away', async () => {
    const s = server();
    let grants = held(await open(s.source).then((f) => f())).grants;
    const store = await open({
      ...s.source,
      load: async () => ({ ...(await s.source.load()), grants }),
    });
    const { base } = await acted(() => store().propose(REQUEST));
    grants = {} as DraftState['grants'];
    s.before.apply = async () => {
      throw refusal('FORBIDDEN', 'not allowed');
    };
    expect(await acted(() => store().applyProposal({ ops: OPS, base }))).toBe('refused');
    expect(held(store()).grants).toEqual({});
  });

  it('takes newer template layers from that load, though the revision is the same', async () => {
    const s = server();
    let version = 1;
    const store = await open({
      ...s.source,
      load: async () => {
        const loaded = await s.source.load();
        return { ...loaded, layers: loaded.layers.map((l) => ({ ...l, version })) };
      },
    });
    const { base } = await acted(() => store().propose(REQUEST));
    version = 2;
    s.before.apply = async () => {
      throw refusal('FORBIDDEN', 'not allowed');
    };
    const press = () => store().applyProposal({ ops: OPS, base });
    expect(await acted(press)).toBe('refused');
    expect(held(store()).layers.map((l) => l.version)).toEqual([2]);
    expect(await acted(press)).toBe('stale');
    expect(s.writes()).toBe(0);
  });

  it('does not write twice when the answer of a write was lost', async () => {
    const s = server();
    let lose = true;
    const store = await open({
      ...s.source,
      async apply(state, ops) {
        const next = await s.source.apply(state, ops);
        if (lose) throw new Error('Failed to fetch');
        return next;
      },
    });
    const { base } = await acted(() => store().propose(REQUEST));
    const press = () => store().applyProposal({ ops: OPS, base });
    expect(await acted(press)).toBe('refused');
    lose = false;
    expect(await acted(press)).toBe('stale');
    expect(s.writes()).toBe(1);
    expect(shown(store())).toBe('Proposed');
  });
});

describe('sameDocument', () => {
  it('ignores the order of members, not the order of lists or a changed value', () => {
    const a = { schemaVersion: 1, objects: [{ id: 'a', key: 'x' }, { id: 'b' }] };
    const turned = { objects: [{ key: 'x', id: 'a' }, { id: 'b' }], schemaVersion: 1 };
    const swapped = { schemaVersion: 1, objects: [{ id: 'b' }, { id: 'a', key: 'x' }] };
    const changed = { schemaVersion: 1, objects: [{ id: 'a', key: 'y' }, { id: 'b' }] };
    const same = (x: unknown, y: unknown) => sameDocument(x as ConfigDoc, y as ConfigDoc);
    expect(same(a, turned)).toBe(true);
    expect(same(a, swapped)).toBe(false);
    expect(same(a, changed)).toBe(false);
  });
});
