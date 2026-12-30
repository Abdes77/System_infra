// The template editor's source proposes (design part 13, 2.32): `propose` sends the template id
// and the request to `templates.aiPropose` and returns the proposal as it came; it applies nothing
// (no `templates.draftApply`, no publish) and leaves the source's revision where it was.
// `isCurrent` compares with the stored draft, and the preview's config lets the staff draw what a
// proposal adds. The staff API is a fake standing in for `../src/api`.
import { resolveProposed } from '@erp/config';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { templateEditor } from '../src/routes/templates/source';

const fake = vi.hoisted(() => ({
  calls: [] as { name: string; input: unknown }[],
  answers: {} as Record<string, unknown>,
}));

vi.mock('../src/api', () => {
  const call =
    (name: string) =>
    async (input?: unknown): Promise<unknown> => {
      fake.calls.push({ name, input });
      return fake.answers[name];
    };
  return {
    api: {
      staff: { me: call('staff.me') },
      templates: {
        draftGet: call('templates.draftGet'),
        draftApply: call('templates.draftApply'),
        publish: call('templates.publish'),
        aiPropose: call('templates.aiPropose'),
      },
    },
  };
});

const TEMPLATE = '0190f200-0000-7000-8000-0000000013e5';
const PAGE = '0190f200-0000-7000-8000-0000000013e6';
const texts = {
  discardRefused: () => 'no discard',
  recordsRefused: () => 'no records',
  themeUploadRefused: () => 'no upload',
};
const DRAFT = {
  templateId: TEMPLATE,
  version: 2,
  baseVersion: 1,
  open: true,
  doc: { schemaVersion: 2, objects: [] },
  issues: [],
};
const PROPOSAL = {
  ops: [
    {
      op: 'add',
      object: {
        id: 'new:page',
        kind: 'page',
        key: 'ai_page',
        body: { title: { en: 'Page' }, params: [], vars: [] },
      },
    },
  ],
  summary: 'A page',
  issues: [{ path: 'ops.1', code: 'kind_not_allowed' }],
  doc: { schemaVersion: 2, objects: [] },
};

beforeEach(() => {
  fake.calls.length = 0;
  fake.answers = {
    'templates.draftGet': DRAFT,
    'templates.aiPropose': PROPOSAL,
  };
});

describe('the template source proposes', () => {
  it('sends the template id and the request to templates.aiPropose and returns the proposal', async () => {
    const { source } = templateEditor(TEMPLATE, texts);
    expect(source.propose).toBeTypeOf('function');
    const state = await source.load();
    const proposal = await source.propose?.(state, {
      description: 'A page that lists the deals',
      focus: 'page',
      pageId: PAGE,
    });
    expect(proposal).toEqual(PROPOSAL);
    expect(fake.calls.filter((c) => c.name === 'templates.aiPropose')).toEqual([
      {
        name: 'templates.aiPropose',
        input: {
          templateId: TEMPLATE,
          description: 'A page that lists the deals',
          focus: 'page',
          pageId: PAGE,
        },
      },
    ]);
  });

  it('applies nothing: no draftApply, no publish, and the revision is unchanged', async () => {
    const { source } = templateEditor(TEMPLATE, texts);
    const before = await source.load();
    await source.propose?.(before, { description: 'Fields for a ticket', focus: 'data' });
    const names = fake.calls.map((c) => c.name);
    expect(names).not.toContain('templates.draftApply');
    expect(names).not.toContain('templates.publish');
    // Without a page the call names none.
    expect(fake.calls.find((c) => c.name === 'templates.aiPropose')?.input).toEqual({
      templateId: TEMPLATE,
      description: 'Fields for a ticket',
      focus: 'data',
    });
    const after = await source.load();
    expect(after.rev).toBe(before.rev);
  });
});

const TYPE = '0190f200-0000-7000-8000-0000000013e7';
const NAME = '0190f200-0000-7000-8000-0000000013e8';
const ADDED = '0190f200-0000-7000-8000-0000000013e9';
const ROLE = '0190f200-0000-7000-8000-0000000013ea';
const field = (id: string, key: string) => ({
  id,
  kind: 'field',
  key,
  rev: 1,
  body: { typeId: TYPE, name: { en: key }, type: 'text', order: 10 },
});
// A role that may not publish: the template has no other.
const STORED = {
  schemaVersion: 2,
  objects: [
    {
      id: TYPE,
      kind: 'record_type',
      key: 'thing',
      rev: 1,
      body: { name: { en: 'Thing' }, pluralName: { en: 'Things' }, storage: 'json' },
    },
    field(NAME, 'name'),
    {
      id: ROLE,
      kind: 'role',
      key: 'worker',
      rev: 1,
      body: {
        name: { en: 'Worker' },
        grants: {},
        rules: {
          [TYPE]: {
            read: { allow: true },
            create: { allow: true },
            update: { allow: true },
            delete: { allow: true },
          },
        },
      },
    },
  ],
};

describe('the template source says whether the state is still the stored draft', () => {
  it('QU05.88: the same document with its members in another order is current', async () => {
    fake.answers['templates.draftGet'] = { ...DRAFT, doc: STORED };
    const { source } = templateEditor(TEMPLATE, texts);
    const state = await source.load();
    fake.answers['templates.draftGet'] = {
      ...DRAFT,
      doc: {
        objects: STORED.objects.map(({ id, kind, key, rev, body }) => ({
          body,
          rev,
          key,
          kind,
          id,
        })),
        schemaVersion: 2,
      },
    };
    expect(await source.isCurrent?.(state)).toBe(true);
  });

  it('QU05.88: a change of a colleague makes it not current, though the revision is the same', async () => {
    fake.answers['templates.draftGet'] = { ...DRAFT, doc: STORED };
    const { source } = templateEditor(TEMPLATE, texts);
    const state = await source.load();
    fake.answers['templates.draftGet'] = {
      ...DRAFT,
      doc: { ...STORED, objects: [...STORED.objects, field(ADDED, 'theirs')] },
    };
    expect(await source.isCurrent?.(state)).toBe(false);
    expect((await source.load()).rev).toBe(state.rev);
    expect(fake.calls.filter((c) => c.name === 'templates.draftApply')).toEqual([]);
  });
});

describe('the preview of a template', () => {
  it('QU05.93: draws the field a proposal adds, though no role of the template may publish', async () => {
    fake.answers['templates.draftGet'] = { ...DRAFT, doc: STORED };
    fake.answers['staff.me'] = { staffId: 'staff-1', roleKey: 'owner' };
    const { previewApi } = templateEditor(TEMPLATE, texts);
    const { config: drawn } = await previewApi.config.resolved();
    expect(drawn.grants['config.publish']).toBe(true);
    const doc = STORED as unknown as Parameters<typeof resolveProposed>[0]['doc'];
    const config = resolveProposed({
      drawn,
      layers: [],
      doc,
      proposed: {
        ...doc,
        objects: [...doc.objects, field(ADDED, 'priority')],
      } as typeof doc,
      features: [],
      user: { id: 'staff-1' },
    });
    expect(config.recordTypes[0]?.fields.map((f) => f.id)).toEqual([NAME, ADDED]);
  });
});
